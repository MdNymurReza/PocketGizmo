-- POS: staff accounts, walk-in sales, loyalty points at the counter, cash count,
-- customer history, receipt links customers can open, low-stock info on scan.

------------------------------------------------------------------ who can use the counter
create or replace function is_pos_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role::text in ('admin', 'staff'));
$$;

------------------------------------------------------------------ settings
alter table settings add column if not exists pos_walkin_max numeric(10,2) default 3000 check (pos_walkin_max is null or pos_walkin_max >= 0);

------------------------------------------------------------------ sales: new columns
alter table pos_sales alter column customer_phone drop not null;
alter table pos_sales
  add column if not exists walk_in boolean not null default false,
  add column if not exists points_used integer not null default 0 check (points_used >= 0),
  add column if not exists points_earned integer not null default 0 check (points_earned >= 0),
  add column if not exists receipt_token uuid not null default gen_random_uuid();
alter table pos_sales drop constraint if exists pos_sales_customer_check;
alter table pos_sales add constraint pos_sales_customer_check check (walk_in or customer_phone is not null);
create index if not exists pos_sales_created_by_idx on pos_sales (created_by, created_at desc);

-- Staff see the sales they made; admins see everything.
drop policy if exists "pos sales staff read" on pos_sales;
create policy "pos sales staff read" on pos_sales for select using (created_by = auth.uid() and is_pos_user());
drop policy if exists "pos sale items staff read" on pos_sale_items;
create policy "pos sale items staff read" on pos_sale_items for select
  using (exists (select 1 from pos_sales s where s.id = sale_id and s.created_by = auth.uid()) and is_pos_user());

------------------------------------------------------------------ points at the counter
-- A counter customer may have no website account, so points can also be held on a phone number.
alter table points_ledger alter column user_id drop not null;
alter table points_ledger
  add column if not exists phone text,
  add column if not exists pos_sale_id uuid references pos_sales(id) on delete set null;
alter table points_ledger drop constraint if exists points_ledger_owner_check;
alter table points_ledger add constraint points_ledger_owner_check check (user_id is not null or phone is not null);
create unique index if not exists points_pos_reason_uniq on points_ledger (pos_sale_id, reason) where pos_sale_id is not null;
create index if not exists points_phone_idx on points_ledger (phone_key(phone)) where user_id is null;

/** The website account that uses this phone, if any (oldest first). */
create or replace function account_for_phone(p_phone text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where phone is not null and phone_key(phone) = phone_key(p_phone) and length(phone_key(p_phone)) = 10
  order by created_at limit 1;
$$;

/** Points a counter customer can spend: their account's points plus any held on the phone. */
create or replace function pos_points_balance(p_phone text) returns integer
language plpgsql stable security definer set search_path = public as $$
declare v_acc uuid := account_for_phone(p_phone);
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  if length(phone_key(p_phone)) <> 10 then return 0; end if;
  return (select coalesce(sum(delta), 0)::int from points_ledger
    where (user_id is null and phone_key(phone) = phone_key(p_phone)) or (v_acc is not null and user_id = v_acc));
end $$;

------------------------------------------------------------------ lookup (adds the low-stock level)
drop function if exists pos_lookup(text);
create function pos_lookup(p_code text)
returns table (variant_id uuid, product_id uuid, product_name text, options jsonb, price numeric, stock integer,
               image text, barcode text, available boolean, low_stock integer)
language plpgsql stable security definer set search_path = public as $$
declare v_code text := upper(trim(coalesce(p_code, '')));
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  return query
    select pv.id, p.id, p.name, pv.options, pv.price, pv.stock, p.images[1], pv.barcode, (pv.is_active and p.is_active), pv.low_stock_threshold
    from product_variants pv join products p on p.id = pv.product_id
    where upper(pv.barcode) = v_code or upper(pv.sku) = v_code
    order by (upper(pv.barcode) = v_code) desc
    limit 1;
end $$;

------------------------------------------------------------------ complete a sale
drop function if exists pos_create_sale(jsonb);
create function pos_create_sale(p jsonb)
returns table (sale_id uuid, sale_number text, receipt_token uuid, points_earned integer, points_balance integer)
language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v record; v_sub numeric := 0; v_qty int; v_disc numeric; v_sale pos_sales; s settings;
  v_walk boolean := coalesce((p->>'walk_in')::boolean, false);
  v_phone text := right(regexp_replace(coalesce(p->>'customer_phone', ''), '\D', '', 'g'), 11);
  v_name text := left(trim(coalesce(p->>'customer_name', '')), 100);
  v_method text := coalesce(p->>'payment_method', 'cash');
  v_points int := greatest(coalesce(nullif(p->>'points', '')::int, 0), 0);
  v_balance int := 0; v_max int; v_earn int := 0; v_acc uuid;
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  select * into s from settings where id = 1;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Scan at least one item'; end if;
  if v_walk then
    -- A walk-in may still leave a number (for points or a receipt), but it must be a real one.
    if v_phone = '' then v_phone := null;
    elsif v_phone !~ '^01[3-9][0-9]{8}$' then raise exception 'Enter a valid mobile number (01XXXXXXXXX) or leave it empty';
    end if;
    if v_name = '' then v_name := 'Walk-in customer'; end if;
  else
    if v_name = '' then raise exception 'Enter the customer''s name'; end if;
    if v_phone !~ '^01[3-9][0-9]{8}$' then raise exception 'Enter a valid mobile number (01XXXXXXXXX)'; end if;
  end if;
  if v_method not in ('cash', 'bkash', 'nagad', 'rocket') then raise exception 'Pick a payment method'; end if;
  if (select count(*) <> count(distinct x->>'variant_id') from jsonb_array_elements(p->'items') x) then
    raise exception 'Each item can only be in the bill once';
  end if;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := (it->>'quantity')::int;
    if v_qty is null or v_qty < 1 or v_qty > 999 then raise exception 'Invalid quantity'; end if;
    select pv.price, pv.stock, pv.is_active, p2.is_active as p_active, p2.name
      into v from product_variants pv join products p2 on p2.id = pv.product_id
      where pv.id = (it->>'variant_id')::uuid for update of pv;
    if not found or not v.is_active or not v.p_active then raise exception 'An item in the bill is no longer for sale'; end if;
    if v.stock < v_qty then raise exception 'Only % left of %', greatest(v.stock, 0), v.name; end if;
    v_sub := v_sub + v.price * v_qty;
  end loop;

  v_disc := round(coalesce(nullif(p->>'discount', '')::numeric, 0), 2);
  if v_disc < 0 or v_disc > v_sub then raise exception 'Discount must be between 0 and the subtotal'; end if;

  -- Points: 1 point = Tk 1, capped by the balance and by the store's max % of the bill.
  if v_points > 0 then
    if v_phone is null then raise exception 'Enter the customer''s number to use points'; end if;
    if not s.points_enabled then raise exception 'Points can''t be used right now'; end if;
    v_balance := pos_points_balance(v_phone);
    v_max := greatest(least(v_balance, floor((v_sub - v_disc) * s.points_max_pct / 100)::int), 0);
    if v_points > v_max then raise exception 'This customer can use up to % points on this bill', v_max; end if;
  end if;

  if v_walk and s.pos_walkin_max is not null and v_sub - v_disc - v_points > s.pos_walkin_max and v_phone is null then
    raise exception 'Bills over Tk % need the customer''s name and phone', to_char(s.pos_walkin_max, 'FM999,999,990');
  end if;

  if v_phone is not null and s.points_enabled then
    v_earn := floor(greatest(v_sub - v_disc - v_points, 0) / s.points_spend_per_point)::int;
  end if;

  insert into pos_sales (customer_name, customer_phone, customer_address, subtotal, discount, total,
    payment_method, trx_id, cash_received, note, created_by, walk_in, points_used, points_earned)
  values (v_name, v_phone, nullif(left(trim(coalesce(p->>'customer_address', '')), 300), ''),
    v_sub, v_disc, v_sub - v_disc - v_points, v_method,
    case when v_method = 'cash' then null else nullif(upper(left(trim(coalesce(p->>'trx_id', '')), 40)), '') end,
    case when v_method = 'cash' then nullif(p->>'cash_received', '')::numeric else null end,
    nullif(left(trim(coalesce(p->>'note', '')), 300), ''), auth.uid(), v_walk, v_points, v_earn)
  returning * into v_sale;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := (it->>'quantity')::int;
    insert into pos_sale_items (sale_id, variant_id, product_id, product_name, variant_options, barcode, unit_price, quantity, line_total)
      select v_sale.id, pv.id, p2.id, p2.name, pv.options, pv.barcode, pv.price, v_qty, pv.price * v_qty
      from product_variants pv join products p2 on p2.id = pv.product_id where pv.id = (it->>'variant_id')::uuid;
    update product_variants set stock = stock - v_qty where id = (it->>'variant_id')::uuid;
    insert into inventory_movements (variant_id, delta, reason, pos_sale_id, note, created_by)
      values ((it->>'variant_id')::uuid, -v_qty, 'pos_sale', v_sale.id, v_sale.sale_number, auth.uid());
  end loop;

  -- Points go to the website account with this phone when there is one, otherwise they stay on the phone.
  if v_phone is not null then
    v_acc := account_for_phone(v_phone);
    if v_points > 0 then
      insert into points_ledger (user_id, phone, delta, reason, pos_sale_id, note)
        values (v_acc, v_phone, -v_points, 'redeem', v_sale.id, 'Used at the counter, ' || v_sale.sale_number);
    end if;
    if v_earn > 0 then
      insert into points_ledger (user_id, phone, delta, reason, pos_sale_id, note)
        values (v_acc, v_phone, v_earn, 'earn', v_sale.id, 'Counter sale ' || v_sale.sale_number);
    end if;
    v_balance := pos_points_balance(v_phone);
  end if;

  return query select v_sale.id, v_sale.sale_number, v_sale.receipt_token, v_earn, v_balance;
end $$;

------------------------------------------------------------------ void (also takes back the points)
create or replace function pos_void_sale(p_sale uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare s pos_sales; r record; v_acc uuid;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  select * into s from pos_sales where id = p_sale for update;
  if not found then raise exception 'Sale not found'; end if;
  if s.status = 'voided' then raise exception 'This sale is already voided'; end if;
  for r in select variant_id, quantity from pos_sale_items where sale_id = p_sale and variant_id is not null loop
    update product_variants set stock = stock + r.quantity where id = r.variant_id;
    insert into inventory_movements (variant_id, delta, reason, pos_sale_id, note, created_by)
      values (r.variant_id, r.quantity, 'pos_void', p_sale, s.sale_number || ' voided', auth.uid());
  end loop;
  if s.customer_phone is not null and (s.points_used > 0 or s.points_earned > 0) then
    v_acc := account_for_phone(s.customer_phone);
    if s.points_earned > 0 then
      insert into points_ledger (user_id, phone, delta, reason, pos_sale_id, note)
        values (v_acc, s.customer_phone, -s.points_earned, 'earn_reversed', p_sale, s.sale_number || ' voided')
        on conflict do nothing;
    end if;
    if s.points_used > 0 then
      insert into points_ledger (user_id, phone, delta, reason, pos_sale_id, note)
        values (v_acc, s.customer_phone, s.points_used, 'redeem_refund', p_sale, s.sale_number || ' voided')
        on conflict do nothing;
    end if;
  end if;
  update pos_sales set status = 'voided', voided_at = now(), void_reason = nullif(left(trim(coalesce(p_reason, '')), 300), '')
    where id = p_sale;
end $$;

------------------------------------------------------------------ customer card: who is this, what did they buy
create or replace function pos_customer(p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare k text := phone_key(p_phone); v_last record; v_web record;
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  if length(k) <> 10 then return null; end if;
  select customer_name, customer_address, created_at into v_last from pos_sales
    where phone_key(customer_phone) = k and not walk_in order by created_at desc limit 1;
  select customer_name, ship_line || ', ' || ship_area || ', ' || ship_district as address, created_at into v_web from orders
    where phone_key(customer_phone) = k order by created_at desc limit 1;
  return jsonb_build_object(
    'name', case when v_last.created_at is not null and (v_web.created_at is null or v_last.created_at > v_web.created_at) then v_last.customer_name else v_web.customer_name end,
    'address', case when v_last.created_at is not null and (v_web.created_at is null or v_last.created_at > v_web.created_at) then v_last.customer_address else v_web.address end,
    'has_account', account_for_phone(p_phone) is not null,
    'points', pos_points_balance(p_phone),
    'counter', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0)) from pos_sales
                where phone_key(customer_phone) = k and status = 'completed'),
    'web', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0)) from orders
            where phone_key(customer_phone) = k and status <> 'cancelled'),
    'recent', (select coalesce(jsonb_agg(x order by x.at desc), '[]') from (
        (select 'counter' as source, s.sale_number as number, s.created_at as at, s.total, s.status,
                (select string_agg(i.product_name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ')
                   from pos_sale_items i where i.sale_id = s.id) as items
           from pos_sales s where phone_key(s.customer_phone) = k order by s.created_at desc limit 5)
        union all
        (select 'web', o.order_number, o.created_at, o.total, o.status::text,
                (select string_agg(i.product_name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ')
                   from order_items i where i.order_id = o.id)
           from orders o where phone_key(o.customer_phone) = k order by o.created_at desc limit 5)
        order by at desc limit 6) x)
  );
end $$;

------------------------------------------------------------------ receipt link the customer can open (WhatsApp)
create or replace function pos_public_receipt(p_id uuid, p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(s) - 'created_by' - 'receipt_token' - 'note'
         || jsonb_build_object('pos_sale_items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from pos_sale_items i where i.sale_id = s.id), '[]'))
  from pos_sales s where s.id = p_id and s.receipt_token = p_token;
$$;

------------------------------------------------------------------ end-of-day cash count
create table if not exists pos_cash_counts (
  id uuid primary key default gen_random_uuid(),
  business_date date not null,
  opening_float numeric(10,2) not null default 0 check (opening_float >= 0),
  cash_sales numeric(10,2) not null,
  cash_bills integer not null,
  expected numeric(10,2) not null,
  counted numeric(10,2) not null check (counted >= 0),
  difference numeric(10,2) not null,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists pos_cash_counts_date_idx on pos_cash_counts (business_date desc, created_at desc);
alter table pos_cash_counts enable row level security;
drop policy if exists "cash counts admin" on pos_cash_counts;
create policy "cash counts admin" on pos_cash_counts for all using (is_admin()) with check (is_admin());
drop policy if exists "cash counts staff read" on pos_cash_counts;
create policy "cash counts staff read" on pos_cash_counts for select using (created_by = auth.uid() and is_pos_user());

/** Cash that should be in the drawer from counter sales on a Dhaka calendar day. */
create or replace function pos_cash_day(p_date date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_from timestamptz := (p_date::timestamp at time zone 'Asia/Dhaka');
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  return (select jsonb_build_object('cash_sales', coalesce(sum(total), 0), 'cash_bills', count(*))
          from pos_sales where payment_method = 'cash' and status = 'completed'
            and created_at >= v_from and created_at < v_from + interval '1 day');
end $$;

create or replace function pos_save_cash_count(p_date date, p_opening numeric, p_counted numeric, p_note text)
returns pos_cash_counts language plpgsql security definer set search_path = public as $$
declare d jsonb; r pos_cash_counts; v_exp numeric;
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Dhaka')::date then raise exception 'Pick today or an earlier day'; end if;
  if coalesce(p_opening, 0) < 0 or p_counted is null or p_counted < 0 then raise exception 'Amounts can''t be negative'; end if;
  d := pos_cash_day(p_date);
  v_exp := coalesce(p_opening, 0) + (d->>'cash_sales')::numeric;
  insert into pos_cash_counts (business_date, opening_float, cash_sales, cash_bills, expected, counted, difference, note, created_by)
    values (p_date, coalesce(p_opening, 0), (d->>'cash_sales')::numeric, (d->>'cash_bills')::int, v_exp, p_counted, p_counted - v_exp,
            nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid())
    returning * into r;
  return r;
end $$;

------------------------------------------------------------------ staff accounts (admin)
create or replace function admin_set_staff(p_email text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_role text;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  select u.id into v_id from auth.users u where lower(u.email) = lower(trim(p_email));
  if v_id is null then raise exception 'No account with that email. Ask them to sign up on the store first.'; end if;
  select role::text into v_role from profiles where id = v_id;
  if v_role = 'admin' then raise exception 'That account is an admin already'; end if;
  if v_role = 'supplier' and p_on then raise exception 'That account is your supplier. Use a different email for counter staff.'; end if;
  if not p_on and v_role <> 'staff' then return; end if;
  update profiles set role = (case when p_on then 'staff' else 'customer' end)::user_role where id = v_id;
end $$;

create or replace function admin_list_staff()
returns table (id uuid, email text, full_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query select p.id, u.email::text, p.full_name from profiles p join auth.users u on u.id = p.id
    where p.role::text = 'staff' order by p.created_at;
end $$;

------------------------------------------------------------------ grants
revoke execute on function is_pos_user() from public, anon;
revoke execute on function account_for_phone(text) from public, anon, authenticated;
revoke execute on function pos_points_balance(text) from public, anon;
revoke execute on function pos_lookup(text) from public, anon;
revoke execute on function pos_create_sale(jsonb) from public, anon;
revoke execute on function pos_customer(text) from public, anon;
revoke execute on function pos_cash_day(date) from public, anon;
revoke execute on function pos_save_cash_count(date, numeric, numeric, text) from public, anon;
revoke execute on function admin_set_staff(text, boolean) from public, anon;
revoke execute on function admin_list_staff() from public, anon;
grant execute on function is_pos_user() to authenticated;
grant execute on function pos_points_balance(text) to authenticated;
grant execute on function pos_lookup(text) to authenticated;
grant execute on function pos_create_sale(jsonb) to authenticated;
grant execute on function pos_customer(text) to authenticated;
grant execute on function pos_cash_day(date) to authenticated;
grant execute on function pos_save_cash_count(date, numeric, numeric, text) to authenticated;
grant execute on function admin_set_staff(text, boolean) to authenticated;
grant execute on function admin_list_staff() to authenticated;
-- The public receipt needs the sale id and its secret token.
grant execute on function pos_public_receipt(uuid, uuid) to anon, authenticated;

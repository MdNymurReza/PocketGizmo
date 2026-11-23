------------------------------------------------------------------ barcodes
-- Every variant gets a short generated barcode (Code 128), e.g. PG100001.
create sequence if not exists barcode_seq start 100001;
alter table product_variants add column if not exists barcode text;
update product_variants set barcode = 'PG' || nextval('barcode_seq') where barcode is null;
alter table product_variants alter column barcode set default ('PG' || nextval('barcode_seq'));
alter table product_variants alter column barcode set not null;
create unique index if not exists product_variants_barcode_uniq on product_variants (barcode);

------------------------------------------------------------------ counter sales
create sequence if not exists pos_sale_seq start 1001;

create table if not exists pos_sales (
  id uuid primary key default gen_random_uuid(),
  sale_number text not null unique default ('POS-' || nextval('pos_sale_seq')),
  customer_name text not null check (length(trim(customer_name)) between 1 and 100),
  customer_phone text not null,
  customer_address text,
  subtotal numeric(10,2) not null check (subtotal >= 0),
  discount numeric(10,2) not null default 0 check (discount >= 0),
  total numeric(10,2) not null check (total >= 0),
  payment_method text not null check (payment_method in ('cash', 'bkash', 'nagad', 'rocket')),
  trx_id text,
  cash_received numeric(10,2),
  note text,
  status text not null default 'completed' check (status in ('completed', 'voided')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text
);
create index if not exists pos_sales_created_idx on pos_sales (created_at desc);
create index if not exists pos_sales_phone_idx on pos_sales (phone_key(customer_phone));

create table if not exists pos_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references pos_sales(id) on delete cascade,
  variant_id uuid references product_variants(id) on delete set null,
  product_id uuid references products(id) on delete set null,
  product_name text not null,
  variant_options jsonb not null default '{}',
  barcode text,
  unit_price numeric(10,2) not null,
  quantity integer not null check (quantity > 0),
  line_total numeric(10,2) not null
);
create index if not exists pos_sale_items_sale_idx on pos_sale_items (sale_id);

alter table pos_sales enable row level security;
alter table pos_sale_items enable row level security;
drop policy if exists "pos sales admin" on pos_sales;
create policy "pos sales admin" on pos_sales for all using (is_admin()) with check (is_admin());
drop policy if exists "pos sale items admin" on pos_sale_items;
create policy "pos sale items admin" on pos_sale_items for all using (is_admin()) with check (is_admin());

alter table inventory_movements add column if not exists pos_sale_id uuid references pos_sales(id) on delete set null;

------------------------------------------------------------------ lookup a scanned code
create or replace function pos_lookup(p_code text)
returns table (variant_id uuid, product_id uuid, product_name text, options jsonb, price numeric, stock integer,
               image text, barcode text, available boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_code text := upper(trim(coalesce(p_code, '')));
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
    select pv.id, p.id, p.name, pv.options, pv.price, pv.stock, p.images[1], pv.barcode, (pv.is_active and p.is_active)
    from product_variants pv join products p on p.id = pv.product_id
    where upper(pv.barcode) = v_code or upper(pv.sku) = v_code
    order by (upper(pv.barcode) = v_code) desc
    limit 1;
end $$;

------------------------------------------------------------------ complete a sale
create or replace function pos_create_sale(p jsonb)
returns table (sale_id uuid, sale_number text)
language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v record; v_sub numeric := 0; v_qty int; v_disc numeric; v_sale pos_sales;
  v_phone text := right(regexp_replace(coalesce(p->>'customer_phone', ''), '\D', '', 'g'), 11);
  v_method text := coalesce(p->>'payment_method', 'cash');
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Scan at least one item'; end if;
  if length(trim(coalesce(p->>'customer_name', ''))) = 0 then raise exception 'Enter the customer''s name'; end if;
  if v_phone !~ '^01[3-9][0-9]{8}$' then raise exception 'Enter a valid mobile number (01XXXXXXXXX)'; end if;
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

  insert into pos_sales (customer_name, customer_phone, customer_address, subtotal, discount, total,
    payment_method, trx_id, cash_received, note, created_by)
  values (left(trim(p->>'customer_name'), 100), v_phone, nullif(left(trim(coalesce(p->>'customer_address', '')), 300), ''),
    v_sub, v_disc, v_sub - v_disc, v_method,
    case when v_method = 'cash' then null else nullif(upper(left(trim(coalesce(p->>'trx_id', '')), 40)), '') end,
    case when v_method = 'cash' then nullif(p->>'cash_received', '')::numeric else null end,
    nullif(left(trim(coalesce(p->>'note', '')), 300), ''), auth.uid())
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

  return query select v_sale.id, v_sale.sale_number;
end $$;

------------------------------------------------------------------ void a sale (puts the stock back)
create or replace function pos_void_sale(p_sale uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare s pos_sales; r record;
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
  update pos_sales set status = 'voided', voided_at = now(), void_reason = nullif(left(trim(coalesce(p_reason, '')), 300), '')
    where id = p_sale;
end $$;

------------------------------------------------------------------ totals for reports
create or replace function pos_summary(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'sales', (select count(*) from pos_sales where created_at between p_from and p_to and status = 'completed'),
    'revenue', (select coalesce(sum(total), 0) from pos_sales where created_at between p_from and p_to and status = 'completed'),
    'discounts', (select coalesce(sum(discount), 0) from pos_sales where created_at between p_from and p_to and status = 'completed'),
    'items', (select coalesce(sum(i.quantity), 0) from pos_sale_items i join pos_sales s on s.id = i.sale_id
              where s.created_at between p_from and p_to and s.status = 'completed'),
    'voided', (select count(*) from pos_sales where created_at between p_from and p_to and status = 'voided'),
    'by_payment', (select coalesce(jsonb_agg(jsonb_build_object('method', payment_method, 'revenue', rev, 'sales', cnt)), '[]') from (
        select payment_method, sum(total) rev, count(*) cnt from pos_sales
        where created_at between p_from and p_to and status = 'completed' group by 1) x),
    'top_items', (select coalesce(jsonb_agg(jsonb_build_object('name', product_name, 'quantity', q, 'revenue', rev) order by rev desc), '[]') from (
        select i.product_name, sum(i.quantity) q, sum(i.line_total) rev from pos_sale_items i join pos_sales s on s.id = i.sale_id
        where s.created_at between p_from and p_to and s.status = 'completed' group by 1 order by 3 desc limit 10) x)
  );
end $$;

revoke execute on function pos_lookup(text) from public, anon;
revoke execute on function pos_create_sale(jsonb) from public, anon;
revoke execute on function pos_void_sale(uuid, text) from public, anon;
revoke execute on function pos_summary(timestamptz, timestamptz) from public, anon;
grant execute on function pos_lookup(text) to authenticated;
grant execute on function pos_create_sale(jsonb) to authenticated;
grant execute on function pos_void_sale(uuid, text) to authenticated;
grant execute on function pos_summary(timestamptz, timestamptz) to authenticated;

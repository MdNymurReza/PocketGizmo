-- Growth & operations pack:
--   1. Customer risk score (returns + counter purchases in admin_phone_stats)
--   2. Carrybee webhook (automatic delivered / returned updates)
--   5. Abandoned checkouts
--   6. Restock forecast
--   4. Facebook Pixel ID setting

-- ---------------------------------------------------------------- orders: courier outcome
alter table orders add column if not exists returned_at timestamptz;
alter table orders add column if not exists delivery_attempts int not null default 0;

create table if not exists courier_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders(id) on delete cascade,
  courier text not null,
  consignment_id text,
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists courier_events_order_idx on courier_events(order_id, created_at desc);
alter table courier_events enable row level security;
drop policy if exists courier_events_admin on courier_events;
create policy courier_events_admin on courier_events for select using (is_admin());

-- ---------------------------------------------------------------- status change without the admin check
-- Same rules as admin_set_order_status; only callable from other security-definer functions.
create or replace function set_order_status_internal(p_order uuid, p_status order_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare o orders; r record;
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status = p_status then return; end if;
  if o.status = 'cancelled' then raise exception 'Cancelled orders cannot be changed'; end if;

  if p_status = 'cancelled' then
    for r in select variant_id, quantity - preorder_qty as q from order_items
             where order_id = p_order and variant_id is not null and quantity - preorder_qty > 0 loop
      update product_variants set stock = stock + r.q where id = r.variant_id;
      insert into inventory_movements (variant_id, delta, reason, order_id, created_by)
        values (r.variant_id, r.q, 'cancel', p_order, auth.uid());
    end loop;
    if o.coupon_id is not null then
      update coupons set used_count = greatest(used_count - 1, 0) where id = o.coupon_id;
    end if;
  end if;

  update orders set status = p_status where id = p_order;
  insert into order_status_history (order_id, status, note) values (p_order, p_status, nullif(trim(p_note),''));
end $$;
revoke execute on function set_order_status_internal(uuid, order_status, text) from public, anon, authenticated;

create or replace function admin_set_order_status(p_order uuid, p_status order_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  perform set_order_status_internal(p_order, p_status, p_note);
end $$;

-- ---------------------------------------------------------------- server secrets (no client can read the table)
create table if not exists app_secrets (
  name text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
alter table app_secrets enable row level security;
revoke all on app_secrets from anon, authenticated;

create or replace function new_secret() returns text language sql volatile set search_path = public as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;
revoke execute on function new_secret() from public, anon, authenticated;

/** The webhook key shown in Settings (made on first use). */
create or replace function admin_webhook_key(p_rotate boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_rotate then
    insert into app_secrets (name, value) values ('carrybee_webhook', new_secret())
      on conflict (name) do update set value = excluded.value, created_at = now();
  else
    insert into app_secrets (name, value) values ('carrybee_webhook', new_secret()) on conflict (name) do nothing;
  end if;
  select value into k from app_secrets where name = 'carrybee_webhook';
  return k;
end $$;

create or replace function webhook_key_ok(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(length(p_key) >= 32 and exists (select 1 from app_secrets where name = 'carrybee_webhook' and value = p_key), false)
$$;
revoke execute on function webhook_key_ok(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- Carrybee webhook
/**
 * Called by /api/webhooks/carrybee with the key Carrybee sends back.
 * Records the event and moves the order on: delivered -> delivered (COD paid), returned -> cancelled (restocked).
 * Returns what the route needs to text the customer.
 */
create or replace function carrybee_webhook(
  p_key text, p_event text, p_consignment text, p_merchant_order text, p_reason text, p_amount numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o orders; s settings; ev text := lower(trim(coalesce(p_event, ''))); changed boolean := false; sms text; already boolean := false;
begin
  if not webhook_key_ok(p_key) then raise exception 'forbidden'; end if;
  if ev = '' then raise exception 'missing event'; end if;

  select * into o from orders
   where (nullif(trim(p_consignment), '') is not null and consignment_id = trim(p_consignment))
      or (nullif(trim(p_merchant_order), '') is not null and order_number = trim(p_merchant_order) and courier = 'Carrybee')
   order by (consignment_id = trim(coalesce(p_consignment, ''))) desc
   limit 1;
  if not found then
    insert into courier_events (courier, consignment_id, event, detail)
      values ('Carrybee', p_consignment, ev, jsonb_build_object('merchant_order_id', p_merchant_order, 'reason', p_reason, 'amount', p_amount, 'matched', false));
    return jsonb_build_object('found', false);
  end if;

  insert into courier_events (order_id, courier, consignment_id, event, detail)
    values (o.id, 'Carrybee', coalesce(p_consignment, o.consignment_id), ev, jsonb_build_object('reason', p_reason, 'amount', p_amount));

  if ev in ('order.delivered', 'delivered') then
    if o.status in ('confirmed', 'printing', 'shipped') then
      perform set_order_status_internal(o.id, 'delivered', 'Carrybee: delivered' || coalesce(' (collected Tk ' || round(p_amount)::text || ')', ''));
      update orders set payment_status = 'paid' where id = o.id and payment_method = 'cod';
      changed := true; sms := 'delivered';
    end if;
  elsif ev in ('order.returned-to-merchant', 'order.returned', 'returned') then
    if o.status in ('pending', 'confirmed', 'printing', 'shipped') then
      update orders set returned_at = now() where id = o.id;
      perform set_order_status_internal(o.id, 'cancelled', 'Returned by Carrybee' || coalesce(': ' || nullif(trim(p_reason), ''), ''));
      changed := true;
    end if;
  elsif ev in ('order.delivery-failed', 'delivery-failed') then
    update orders set delivery_attempts = delivery_attempts + 1 where id = o.id;
  end if;

  if sms is not null then
    select * into s from settings where id = 1;
    select exists (select 1 from sms_log where order_id = o.id and event = sms and ok) into already;
    select * into o from orders where id = o.id;
    return jsonb_build_object(
      'found', true, 'changed', changed, 'sms_event', sms, 'sms_sent', already,
      'order', jsonb_build_object('id', o.id, 'order_number', o.order_number, 'customer_phone', o.customer_phone, 'total', o.total,
        'courier', o.courier, 'tracking_code', o.tracking_code, 'payment_method', o.payment_method, 'payment_status', o.payment_status,
        'advance_amount', o.advance_amount, 'advance_status', o.advance_status),
      'settings', jsonb_build_object('store_name', s.store_name, 'sms_enabled', s.sms_enabled, 'sms_events', to_jsonb(s.sms_events), 'contact_phone', s.contact_phone));
  end if;
  return jsonb_build_object('found', true, 'changed', changed);
end $$;
revoke execute on function carrybee_webhook(text, text, text, text, text, numeric) from public;
grant execute on function carrybee_webhook(text, text, text, text, text, numeric) to anon, authenticated;

create or replace function webhook_log_sms(p_key text, p_order uuid, p_phone text, p_event text, p_message text, p_ok boolean, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not webhook_key_ok(p_key) then raise exception 'forbidden'; end if;
  insert into sms_log (phone, event, order_id, message, ok, error)
    values (left(p_phone, 20), left(p_event, 40), p_order, left(p_message, 500), p_ok, nullif(left(p_error, 300), ''));
end $$;
revoke execute on function webhook_log_sms(text, uuid, text, text, text, boolean, text) from public;
grant execute on function webhook_log_sms(text, uuid, text, text, text, boolean, text) to anon, authenticated;

-- ---------------------------------------------------------------- 1. customer risk: returns + counter purchases
drop function if exists admin_phone_stats(text[]);
create function admin_phone_stats(p_phones text[])
returns table (phone text, total int, delivered int, cancelled int, returned int, pos_count int, blocked boolean, block_reason text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
    select k.key,
           (select count(*)::int from orders o where phone_key(o.customer_phone) = k.key),
           (select count(*)::int from orders o where phone_key(o.customer_phone) = k.key and o.status = 'delivered'),
           (select count(*)::int from orders o where phone_key(o.customer_phone) = k.key and o.status = 'cancelled' and o.returned_at is null),
           (select count(*)::int from orders o where phone_key(o.customer_phone) = k.key and o.returned_at is not null),
           (select count(*)::int from pos_sales p where phone_key(p.customer_phone) = k.key and p.status = 'completed'),
           b.phone is not null,
           b.reason
      from (select distinct phone_key(x) as key from unnest(p_phones) x) k
      left join blocked_phones b on b.phone = k.key;
end $$;
revoke execute on function admin_phone_stats(text[]) from public, anon;
grant execute on function admin_phone_stats(text[]) to authenticated;

-- ---------------------------------------------------------------- 5. abandoned checkouts
create table if not exists checkout_drafts (
  id uuid primary key default gen_random_uuid(),
  key uuid not null unique,
  name text,
  phone text not null,
  district text,
  area text,
  items jsonb not null default '[]'::jsonb,
  item_count int not null default 0,
  value numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  contacted_at timestamptz,
  sms_sent_at timestamptz,
  dismissed_at timestamptz
);
create index if not exists checkout_drafts_updated_idx on checkout_drafts(updated_at desc);
alter table checkout_drafts enable row level security;
drop policy if exists checkout_drafts_admin on checkout_drafts;
create policy checkout_drafts_admin on checkout_drafts for all using (is_admin()) with check (is_admin());

/** Saves what a shopper typed at checkout (once the phone number is valid), priced from the database. */
create or replace function save_checkout_draft(p_key uuid, p_name text, p_phone text, p_district text, p_area text, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare d text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 11); lines jsonb; cnt int; val numeric;
begin
  if p_key is null or d !~ '^01[3-9][0-9]{8}$' then return; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then return; end if;
  if jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then return; end if;

  select coalesce(jsonb_agg(jsonb_build_object('variant_id', v.id, 'name', p.name, 'options', v.options, 'qty', i.q, 'price', v.price, 'slug', p.slug)), '[]'::jsonb),
         coalesce(sum(i.q), 0), coalesce(sum(i.q * v.price), 0)
    into lines, cnt, val
    from (select (x->>'variant_id')::uuid as vid, least(greatest(coalesce((x->>'quantity')::int, 1), 1), 99) as q
            from jsonb_array_elements(p_items) x
           where x->>'variant_id' ~ '^[0-9a-fA-F-]{36}$') i
    join product_variants v on v.id = i.vid
    join products p on p.id = v.product_id;
  if cnt = 0 then return; end if;

  insert into checkout_drafts (key, name, phone, district, area, items, item_count, value)
  values (p_key, left(nullif(trim(p_name), ''), 80), d, left(nullif(trim(p_district), ''), 60), left(nullif(trim(p_area), ''), 80), lines, cnt, val)
  on conflict (key) do update set
    name = excluded.name, phone = excluded.phone, district = excluded.district, area = excluded.area,
    items = excluded.items, item_count = excluded.item_count, value = excluded.value, updated_at = now(),
    dismissed_at = null;

  -- Keep the table small.
  delete from checkout_drafts where updated_at < now() - interval '60 days';
end $$;
revoke execute on function save_checkout_draft(uuid, text, text, text, text, jsonb) from public;
grant execute on function save_checkout_draft(uuid, text, text, text, text, jsonb) to anon, authenticated;

/** The shopper placed the order: forget the draft. */
create or replace function clear_checkout_draft(p_key uuid)
returns void language sql security definer set search_path = public as $$
  delete from checkout_drafts where key = p_key
$$;
revoke execute on function clear_checkout_draft(uuid) from public;
grant execute on function clear_checkout_draft(uuid) to anon, authenticated;

/** Drafts with whether the same number has ordered since (a recovered sale). */
create or replace function admin_abandoned_checkouts(p_days int default 14)
returns table (id uuid, name text, phone text, district text, area text, items jsonb, item_count int, value numeric,
               created_at timestamptz, updated_at timestamptz, contacted_at timestamptz, sms_sent_at timestamptz,
               dismissed_at timestamptz, recovered_order text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
    select d.id, d.name, d.phone, d.district, d.area, d.items, d.item_count, d.value, d.created_at, d.updated_at,
           d.contacted_at, d.sms_sent_at, d.dismissed_at,
           (select o.order_number from orders o
             where phone_key(o.customer_phone) = phone_key(d.phone) and o.created_at >= d.created_at - interval '10 minutes'
             order by o.created_at limit 1)
      from checkout_drafts d
     where d.updated_at >= now() - make_interval(days => greatest(1, least(p_days, 60)))
     order by d.updated_at desc;
end $$;
revoke execute on function admin_abandoned_checkouts(int) from public, anon;
grant execute on function admin_abandoned_checkouts(int) to authenticated;

-- ---------------------------------------------------------------- 6. restock forecast
/** Sales speed per variant (website + counter) and how many days the stock lasts. */
create or replace function admin_restock_forecast(p_days int default 30)
returns table (variant_id uuid, product_id uuid, product_name text, options jsonb, sku text, stock int, low_stock_threshold int,
               sold int, per_day numeric, days_left numeric)
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(7, least(p_days, 180)));
        span numeric := greatest(7, least(p_days, 180));
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
    with sales as (
      select oi.variant_id as vid, sum(oi.quantity)::int as q
        from order_items oi join orders o on o.id = oi.order_id
       where o.created_at >= since and o.status <> 'cancelled' and oi.variant_id is not null
       group by oi.variant_id
      union all
      select si.variant_id, sum(si.quantity)::int
        from pos_sale_items si join pos_sales ps on ps.id = si.sale_id
       where ps.created_at >= since and ps.status = 'completed' and si.variant_id is not null
       group by si.variant_id
    ), totals as (select vid, sum(q)::int as q from sales group by vid)
    select v.id, p.id, p.name, v.options, v.sku, v.stock, v.low_stock_threshold,
           coalesce(t.q, 0),
           round(coalesce(t.q, 0) / span, 2),
           case when coalesce(t.q, 0) = 0 then null else round(v.stock / (t.q / span), 1) end
      from product_variants v
      join products p on p.id = v.product_id
      left join totals t on t.vid = v.id
     where v.is_active and p.is_active and (coalesce(t.q, 0) > 0 or v.stock <= v.low_stock_threshold);
end $$;
revoke execute on function admin_restock_forecast(int) from public, anon;
grant execute on function admin_restock_forecast(int) to authenticated;

-- ---------------------------------------------------------------- 4. Facebook Pixel
alter table settings add column if not exists fb_pixel_id text;
alter table settings drop constraint if exists settings_fb_pixel_id_check;
alter table settings add constraint settings_fb_pixel_id_check check (fb_pixel_id is null or fb_pixel_id ~ '^[0-9]{5,20}$');

revoke execute on function admin_webhook_key(boolean) from public, anon;
grant execute on function admin_webhook_key(boolean) to authenticated;

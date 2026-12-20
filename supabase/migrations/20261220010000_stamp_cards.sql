-- QR stamp cards.
-- Each product carries a QR sticker with a unique code. Scanning it (phone number only) adds one stamp.
-- A full card unlocks a spin: a random reward from the admin's list, with a claim code the customer
-- sends on WhatsApp or (for discounts) uses as a coupon at checkout. Once claimed, a new card starts.

alter table settings add column if not exists stamps_enabled boolean not null default false;
alter table settings add column if not exists stamps_needed int not null default 5;
alter table settings drop constraint if exists settings_stamps_needed_check;
alter table settings add constraint settings_stamps_needed_check check (stamps_needed between 1 and 50);

create table if not exists stamp_rewards (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(trim(label)) between 1 and 60),
  kind text not null check (kind in ('gift', 'percent', 'fixed', 'none')),
  value numeric(12,2) not null default 0 check (value >= 0),
  weight int not null default 1 check (weight between 0 and 1000),
  color text,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists stamp_batches (
  id uuid primary key default gen_random_uuid(),
  label text,
  product_id uuid references products(id) on delete set null,
  count int not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists stamp_cards (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  phone text not null,
  name text,
  needed int not null,
  stamps int not null default 0,
  status text not null default 'collecting' check (status in ('collecting', 'ready', 'won', 'claimed')),
  reward_id uuid references stamp_rewards(id) on delete set null,
  reward_label text,
  reward_kind text,
  reward_value numeric(12,2),
  claim_code text unique,
  coupon_id uuid references coupons(id) on delete set null,
  won_at timestamptz,
  claimed_at timestamptz,
  claimed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One open card per phone number.
create unique index if not exists stamp_cards_open_phone on stamp_cards(phone) where status in ('collecting', 'ready', 'won');
create index if not exists stamp_cards_phone_idx on stamp_cards(phone, created_at desc);

create table if not exists stamp_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  batch_id uuid references stamp_batches(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  card_id uuid references stamp_cards(id) on delete set null,
  used_phone text,
  used_via text check (used_via in ('scan', 'staff')),
  used_by uuid
);
create index if not exists stamp_codes_batch_idx on stamp_codes(batch_id);

-- Every scan or staff action, including failed ones.
create table if not exists stamp_scans (
  id uuid primary key default gen_random_uuid(),
  code text,
  code_id uuid references stamp_codes(id) on delete set null,
  phone text,
  card_id uuid references stamp_cards(id) on delete set null,
  result text not null,
  via text not null default 'scan',
  staff uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists stamp_scans_created_idx on stamp_scans(created_at desc);
create index if not exists stamp_scans_phone_idx on stamp_scans(phone, created_at desc);

alter table stamp_rewards enable row level security;
alter table stamp_batches enable row level security;
alter table stamp_cards enable row level security;
alter table stamp_codes enable row level security;
alter table stamp_scans enable row level security;
drop policy if exists stamp_rewards_read on stamp_rewards;
create policy stamp_rewards_read on stamp_rewards for select using (active or is_admin());
drop policy if exists stamp_rewards_admin on stamp_rewards;
create policy stamp_rewards_admin on stamp_rewards for all using (is_admin()) with check (is_admin());
drop policy if exists stamp_batches_admin on stamp_batches;
create policy stamp_batches_admin on stamp_batches for all using (is_admin()) with check (is_admin());
drop policy if exists stamp_cards_admin on stamp_cards;
create policy stamp_cards_admin on stamp_cards for select using (is_pos_user());
drop policy if exists stamp_codes_admin on stamp_codes;
create policy stamp_codes_admin on stamp_codes for select using (is_admin());
drop policy if exists stamp_scans_admin on stamp_scans;
create policy stamp_scans_admin on stamp_scans for select using (is_admin());

-- ---------------------------------------------------------------- helpers
/** Random code from an alphabet without look-alike characters (no 0/O, 1/I/L). */
create or replace function random_code(p_len int) returns text language plpgsql volatile set search_path = public as $$
declare a text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; b bytea; res text := ''; i int;
begin
  b := decode(md5(gen_random_uuid()::text || clock_timestamp()::text), 'hex') || decode(md5(gen_random_uuid()::text), 'hex');
  for i in 0 .. p_len - 1 loop
    res := res || substr(a, 1 + (get_byte(b, i) % length(a)), 1);
  end loop;
  return res;
end $$;
revoke execute on function random_code(int) from public, anon, authenticated;

create or replace function bd_phone(p text) returns text language sql immutable set search_path = '' as $$
  select case when right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 11) ~ '^01[3-9][0-9]{8}$'
              then right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 11) end
$$;

/** Adds one stamp for a phone (with or without a QR code). Returns the card state or an error key. */
create or replace function stamp_add_internal(p_code text, p_phone text, p_name text, p_via text, p_staff uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s settings; ph text := bd_phone(p_phone); c stamp_codes; card stamp_cards; v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  res text;
begin
  select * into s from settings where id = 1;
  if not s.stamps_enabled then
    insert into stamp_scans (code, phone, result, via, staff, note) values (nullif(v_code, ''), ph, 'disabled', p_via, p_staff, p_note);
    return jsonb_build_object('ok', false, 'error', 'disabled');
  end if;
  if ph is null then return jsonb_build_object('ok', false, 'error', 'phone'); end if;

  if v_code <> '' then
    select * into c from stamp_codes where stamp_codes.code = v_code for update;
    if not found then
      insert into stamp_scans (code, phone, result, via, staff, note) values (v_code, ph, 'invalid', p_via, p_staff, p_note);
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
    if c.used_at is not null then
      insert into stamp_scans (code, code_id, phone, card_id, result, via, staff, note) values (v_code, c.id, ph, c.card_id, 'used', p_via, p_staff, p_note);
      -- Scanning your own code again just shows your card.
      return jsonb_build_object('ok', false, 'error', 'used', 'used_at', c.used_at, 'same_phone', c.used_phone = ph,
        'token', case when c.used_phone = ph then (select token from stamp_cards where id = c.card_id) end);
    end if;
  elsif p_via <> 'staff' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into card from stamp_cards where phone = ph and status in ('collecting', 'ready', 'won') for update;
  if found and card.status <> 'collecting' then
    res := case card.status when 'ready' then 'card_full' else 'claim_first' end;
    insert into stamp_scans (code, code_id, phone, card_id, result, via, staff, note) values (nullif(v_code, ''), c.id, ph, card.id, res, p_via, p_staff, p_note);
    -- Holding an unused code proves enough to see your own card again (e.g. on a new phone).
    return jsonb_build_object('ok', false, 'error', res, 'token', card.token, 'stamps', card.stamps, 'needed', card.needed, 'status', card.status);
  end if;
  if not found then
    insert into stamp_cards (phone, name, needed) values (ph, left(nullif(trim(p_name), ''), 60), s.stamps_needed) returning * into card;
  end if;

  update stamp_cards
     set stamps = stamps + 1,
         status = case when stamps + 1 >= needed then 'ready' else 'collecting' end,
         name = coalesce(left(nullif(trim(p_name), ''), 60), name),
         updated_at = now()
   where id = card.id
   returning * into card;
  if c.id is not null then
    update stamp_codes set used_at = now(), card_id = card.id, used_phone = ph, used_via = p_via, used_by = p_staff where id = c.id;
  end if;
  insert into stamp_scans (code, code_id, phone, card_id, result, via, staff, note) values (nullif(v_code, ''), c.id, ph, card.id, 'ok', p_via, p_staff, p_note);
  return jsonb_build_object('ok', true, 'token', card.token, 'stamps', card.stamps, 'needed', card.needed, 'status', card.status);
end $$;
revoke execute on function stamp_add_internal(text, text, text, text, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- customer side
/** A customer scanned a QR code and typed their number. */
create or replace function stamp_collect(p_code text, p_phone text, p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_code), '') = '' then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  return stamp_add_internal(p_code, p_phone, p_name, 'scan', null, null);
end $$;
revoke execute on function stamp_collect(text, text, text) from public;
grant execute on function stamp_collect(text, text, text) to anon, authenticated;

/** Is this QR code still unused? (Shown before asking for the phone number.) */
create or replace function stamp_code_status(p_code text)
returns text language sql stable security definer set search_path = public as $$
  select case when not (select stamps_enabled from settings where id = 1) then 'disabled'
              when c.id is null then 'invalid' when c.used_at is not null then 'used' else 'unused' end
    from (select 1) x left join stamp_codes c on c.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
$$;
revoke execute on function stamp_code_status(text) from public;
grant execute on function stamp_code_status(text) to anon, authenticated;

/** The card behind a private link: progress, the reward wheel, and any reward won. */
create or replace function stamp_card(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare card stamp_cards; s settings;
begin
  select * into card from stamp_cards where token = p_token;
  if not found then return null; end if;
  select * into s from settings where id = 1;
  return jsonb_build_object(
    'name', card.name, 'phone_tail', right(card.phone, 3), 'stamps', card.stamps, 'needed', card.needed, 'status', card.status,
    'reward_label', card.reward_label, 'reward_kind', card.reward_kind, 'reward_value', card.reward_value,
    'claim_code', card.claim_code, 'won_at', card.won_at, 'claimed_at', card.claimed_at, 'created_at', card.created_at,
    'store_name', s.store_name, 'whatsapp', coalesce(nullif(s.whatsapp_number, ''), s.contact_phone),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'color', r.color) order by r.sort_order, r.created_at)
                          from stamp_rewards r where r.active and r.weight > 0), '[]'::jsonb),
    'past', coalesce((select jsonb_agg(jsonb_build_object('reward_label', p.reward_label, 'won_at', p.won_at, 'status', p.status) order by p.created_at desc)
                       from stamp_cards p where p.phone = card.phone and p.id <> card.id and p.won_at is not null), '[]'::jsonb));
end $$;
revoke execute on function stamp_card(uuid) from public;
grant execute on function stamp_card(uuid) to anon, authenticated;

/** Spins the wheel for a full card: picks a reward by weight, makes the claim code (and a coupon for discounts). */
create or replace function stamp_spin(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare card stamp_cards; r stamp_rewards; total int; pick numeric; acc int := 0; v_code text; cid uuid;
begin
  select * into card from stamp_cards where token = p_token for update;
  if not found then raise exception 'Card not found'; end if;
  if card.status <> 'ready' then
    if card.status in ('won', 'claimed') and card.reward_id is not null then
      return jsonb_build_object('reward_id', card.reward_id, 'label', card.reward_label, 'kind', card.reward_kind, 'value', card.reward_value, 'claim_code', card.claim_code, 'again', true);
    end if;
    raise exception 'Collect all your stamps first';
  end if;

  select coalesce(sum(weight), 0) into total from stamp_rewards where active and weight > 0;
  if total = 0 then raise exception 'Rewards are not set up yet. Please contact the shop.'; end if;
  pick := random() * total;
  for r in select * from stamp_rewards where active and weight > 0 order by sort_order, created_at loop
    acc := acc + r.weight;
    exit when pick < acc;
  end loop;

  if r.kind = 'none' then
    update stamp_cards set status = 'claimed', reward_id = r.id, reward_label = r.label, reward_kind = r.kind, reward_value = r.value,
                           won_at = now(), claimed_at = now(), updated_at = now() where id = card.id;
    return jsonb_build_object('reward_id', r.id, 'label', r.label, 'kind', r.kind, 'value', r.value, 'claim_code', null);
  end if;

  loop
    v_code := 'WIN' || random_code(6);
    exit when not exists (select 1 from stamp_cards where claim_code = v_code) and not exists (select 1 from coupons where upper(coupons.code) = v_code);
  end loop;
  if r.kind in ('percent', 'fixed') then
    insert into coupons (code, type, value, usage_limit, active, ends_at)
      values (v_code, r.kind::coupon_type, r.value, 1, true, now() + interval '60 days') returning id into cid;
  end if;
  update stamp_cards set status = 'won', reward_id = r.id, reward_label = r.label, reward_kind = r.kind, reward_value = r.value,
                         claim_code = v_code, coupon_id = cid, won_at = now(), updated_at = now() where id = card.id;
  return jsonb_build_object('reward_id', r.id, 'label', r.label, 'kind', r.kind, 'value', r.value, 'claim_code', v_code);
end $$;
revoke execute on function stamp_spin(uuid) from public;
grant execute on function stamp_spin(uuid) to anon, authenticated;

-- A reward coupon used at checkout counts as claimed, so the customer can start a new card.
create or replace function stamp_coupon_claimed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.coupon_code is not null then
    update stamp_cards set status = 'claimed', claimed_at = now(), updated_at = now()
     where status = 'won' and claim_code = upper(trim(new.coupon_code));
  end if;
  return new;
end $$;
drop trigger if exists orders_stamp_claim on orders;
create trigger orders_stamp_claim after insert on orders for each row execute function stamp_coupon_claimed();

-- ---------------------------------------------------------------- shop side (admin + counter staff)
/** Give a stamp at the stall / counter, with the product's QR code or without one. */
create or replace function stamp_give(p_phone text, p_name text, p_code text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  return stamp_add_internal(p_code, p_phone, p_name, 'staff', auth.uid(), left(nullif(trim(p_note), ''), 200));
end $$;
revoke execute on function stamp_give(text, text, text, text) from public, anon;
grant execute on function stamp_give(text, text, text, text) to authenticated;

/** Check a QR code or a reward claim code. */
create or replace function stamp_verify(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); c stamp_codes; card stamp_cards; b stamp_batches;
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  -- A pasted QR link works too.
  if v_code ~ 'S[23456789A-Z]{10}$' and length(v_code) > 10 then v_code := right(v_code, 10); end if;
  select * into c from stamp_codes where stamp_codes.code = v_code;
  if found then
    select * into b from stamp_batches where id = c.batch_id;
    select * into card from stamp_cards where id = c.card_id;
    return jsonb_build_object('type', 'qr', 'code', c.code, 'used', c.used_at is not null, 'used_at', c.used_at, 'used_via', c.used_via,
      'phone', c.used_phone, 'batch', b.label, 'created_at', c.created_at,
      'card', case when card.id is null then null else jsonb_build_object('stamps', card.stamps, 'needed', card.needed, 'status', card.status, 'name', card.name) end);
  end if;
  select * into card from stamp_cards where claim_code = v_code;
  if found then
    return jsonb_build_object('type', 'claim', 'code', card.claim_code, 'status', card.status, 'reward', card.reward_label, 'kind', card.reward_kind,
      'value', card.reward_value, 'phone', card.phone, 'name', card.name, 'won_at', card.won_at, 'claimed_at', card.claimed_at);
  end if;
  return jsonb_build_object('type', 'none', 'code', v_code);
end $$;
revoke execute on function stamp_verify(text) from public, anon;
grant execute on function stamp_verify(text) to authenticated;

/** The shop handed over the reward: close the card so a new one can start. */
create or replace function stamp_mark_claimed(p_claim_code text)
returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_pos_user() then raise exception 'forbidden'; end if;
  update stamp_cards set status = 'claimed', claimed_at = now(), claimed_by = auth.uid(), updated_at = now()
   where claim_code = upper(trim(p_claim_code)) and status = 'won';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No unclaimed reward with that code'; end if;
end $$;
revoke execute on function stamp_mark_claimed(text) from public, anon;
grant execute on function stamp_mark_claimed(text) to authenticated;

/** Makes a batch of unique QR codes. */
create or replace function admin_stamp_batch(p_label text, p_count int, p_product uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare bid uuid; i int := 0; v_code text;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_count < 1 or p_count > 1000 then raise exception 'Make between 1 and 1000 codes at a time'; end if;
  insert into stamp_batches (label, product_id, count) values (left(nullif(trim(p_label), ''), 80), p_product, p_count) returning id into bid;
  while i < p_count loop
    v_code := random_code(10);
    insert into stamp_codes (code, batch_id) values (v_code, bid) on conflict (code) do nothing;
    if found then i := i + 1; end if;
  end loop;
  return bid;
end $$;
revoke execute on function admin_stamp_batch(text, int, uuid) from public, anon;
grant execute on function admin_stamp_batch(text, int, uuid) to authenticated;

/** Numbers for the admin page. */
create or replace function admin_stamp_summary()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'codes', (select count(*) from stamp_codes),
    'codes_used', (select count(*) from stamp_codes where used_at is not null),
    'customers', (select count(distinct phone) from stamp_cards),
    'collecting', (select count(*) from stamp_cards where status = 'collecting'),
    'ready', (select count(*) from stamp_cards where status = 'ready'),
    'won', (select count(*) from stamp_cards where status = 'won'),
    'claimed', (select count(*) from stamp_cards where status = 'claimed'),
    'scans_7d', (select count(*) from stamp_scans where created_at > now() - interval '7 days'));
end $$;
revoke execute on function admin_stamp_summary() from public, anon;
grant execute on function admin_stamp_summary() to authenticated;

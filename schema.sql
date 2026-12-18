create extension if not exists pgcrypto;

create table if not exists public.store_products (
  id text primary key,
  name text not null,
  description text not null default '',
  price integer not null check (price > 0),
  image_url text not null default '',
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,
  product_id text not null references public.store_products(id),
  product_name text not null,
  amount integer not null check (amount > 0),
  buyer_name text not null,
  roblox_username text not null,
  roblox_user_id bigint,
  payment_reference text,
  status text not null default 'PENDING_PAYMENT'
    check (status in ('PENDING_PAYMENT','WAITING_REVIEW','APPROVED','REJECTED','REDEEMED')),
  redeem_code_hash text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  redeemed_at timestamptz
);

create index if not exists store_orders_created_at_idx on public.store_orders(created_at desc);
create index if not exists store_orders_username_idx on public.store_orders(lower(roblox_username));

alter table public.store_products enable row level security;
alter table public.store_orders enable row level security;

-- No public write/read policies. All access is performed by the server using service-role key.

insert into public.store_products(id,name,description,price,sort_order)
values
 ('VIP','VIP','สิทธิพิเศษ VIP ภายใน DUCK CITY',99,1),
 ('PREMIUM','PREMIUM','แพ็กเกจ PREMIUM ภายใน DUCK CITY',199,2),
 ('CAR_PACK','CAR PACK','แพ็กเกจรถยนต์ภายใน DUCK CITY',149,3),
 ('SUPPORTER','SUPPORTER','สนับสนุนการพัฒนาเซิร์ฟเวอร์',299,4)
on conflict (id) do nothing;

create or replace function public.redeem_store_code(p_code_hash text, p_roblox_user_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order store_orders%rowtype;
begin
  select * into v_order
  from store_orders
  where redeem_code_hash = p_code_hash
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'INVALID_CODE');
  end if;

  if v_order.status = 'REDEEMED' then
    return jsonb_build_object('ok', false, 'message', 'ALREADY_REDEEMED');
  end if;

  if v_order.status <> 'APPROVED' then
    return jsonb_build_object('ok', false, 'message', 'NOT_APPROVED');
  end if;

  if v_order.roblox_user_id is not null and v_order.roblox_user_id <> p_roblox_user_id then
    return jsonb_build_object('ok', false, 'message', 'USER_MISMATCH');
  end if;

  update store_orders
  set status = 'REDEEMED',
      roblox_user_id = p_roblox_user_id,
      redeemed_at = now(),
      updated_at = now()
  where id = v_order.id;

  return jsonb_build_object('ok', true, 'product_id', v_order.product_id, 'product_name', v_order.product_name);
end;
$$;

revoke all on function public.redeem_store_code(text,bigint) from public, anon, authenticated;
grant execute on function public.redeem_store_code(text,bigint) to service_role;

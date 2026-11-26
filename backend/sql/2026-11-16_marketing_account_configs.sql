-- Marketing Accounts: enum change, constraints, updated_at trigger, RLS, token-write RPC.
-- Run in the Supabase SQL editor (idempotent). Check the enum first:
--   select enum_range(null::<your_platform_enum>);

-- 1. Make sure the platform enum has 'google' (works whatever the enum is named).
do $$
declare
  v_enum text;
begin
  select format('%I.%I', n.nspname, t.typname) into v_enum
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace cn on cn.oid = c.relnamespace
  join pg_type t on t.oid = a.atttypid and t.typtype = 'e'
  join pg_namespace n on n.oid = t.typnamespace
  where cn.nspname = 'public' and c.relname = 'marketing_account_configs'
    and a.attname = 'platform' and not a.attisdropped;

  if v_enum is null then
    raise notice 'platform is not an enum column (or table missing); skipping enum change';
  elsif not exists (
    select 1 from pg_enum e where e.enumtypid = v_enum::regtype and e.enumlabel = 'google'
  ) then
    execute format('alter type %s add value %L', v_enum, 'google');
  end if;
end $$;

-- 2. Duplicate protection.
create unique index if not exists marketing_account_configs_trust_platform_ad_uniq
  on public.marketing_account_configs (trust_id, platform, ad_account_id);
create index if not exists marketing_account_configs_trust_idx
  on public.marketing_account_configs (trust_id);

-- 3. Keep updated_at fresh.
create or replace function public.set_marketing_account_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_marketing_account_configs_updated_at on public.marketing_account_configs;
create trigger trg_marketing_account_configs_updated_at
  before update on public.marketing_account_configs
  for each row execute function public.set_marketing_account_updated_at();

-- 4. RLS. The User Panel talks to Supabase only through its Express backend
-- (service role + own JWT), so browsers have no Supabase identity. Deny all direct
-- access; the backend checks the user's trust membership (ensureTrustAccess).
alter table public.marketing_account_configs enable row level security;
alter table public.marketing_account_configs force row level security;
revoke all on public.marketing_account_configs from anon, authenticated;
drop policy if exists marketing_account_configs_no_direct_access on public.marketing_account_configs;
create policy marketing_account_configs_no_direct_access
  on public.marketing_account_configs for all to anon, authenticated
  using (false) with check (false);

-- 5. Token-writing RPC. Tokens go into Supabase Vault; the token columns hold only
-- the vault secret id (never the raw token). status is never writable here:
-- new rows are 'pending', and changing the ad account or a token resets it to
-- 'pending' so the backend/admin process re-verifies it.
-- p_platform uses %TYPE so no enum name needs to be hard-coded.
-- On edit, a null/blank token means "keep the existing one".
create or replace function public.save_marketing_account(
  p_trust_id uuid,
  p_id uuid,
  p_platform public.marketing_account_configs.platform%type,
  p_page_id text,
  p_ad_account_id text,
  p_page_access_token text,
  p_ads_access_token text,
  p_is_active boolean
) returns uuid
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $$
declare
  v_row public.marketing_account_configs%rowtype;
  v_id uuid;
  v_page_tok text := nullif(btrim(coalesce(p_page_access_token, '')), '');
  v_ads_tok  text := nullif(btrim(coalesce(p_ads_access_token, '')), '');
  v_page_id  text := nullif(btrim(coalesce(p_page_id, '')), '');
  v_ad_id    text := nullif(btrim(coalesce(p_ad_account_id, '')), '');
  v_is_fb    boolean := p_platform::text = 'facebook';
  v_page_ref text;
  v_ads_ref  text;
  v_reset    boolean := false;
begin
  if p_trust_id is null then raise exception 'trust_id is required'; end if;
  if p_platform::text not in ('facebook', 'google') then raise exception 'invalid platform'; end if;
  if v_ad_id is null then raise exception 'ad_account_id is required'; end if;
  if not v_is_fb then v_page_id := null; v_page_tok := null; end if;

  if p_id is null then
    if v_ads_tok is null then raise exception 'ads access token is required'; end if;
    if v_is_fb and (v_page_id is null or v_page_tok is null) then
      raise exception 'page id and page access token are required for facebook';
    end if;

    if v_page_tok is not null then v_page_ref := vault.create_secret(v_page_tok)::text; end if;
    v_ads_ref := vault.create_secret(v_ads_tok)::text;

    insert into public.marketing_account_configs
      (trust_id, platform, page_id, ad_account_id, page_access_token, ads_access_token, status, is_active)
    values
      (p_trust_id, p_platform, v_page_id, v_ad_id, v_page_ref, v_ads_ref, 'pending', coalesce(p_is_active, true))
    returning id into v_id;
    return v_id;
  end if;

  select * into v_row from public.marketing_account_configs
   where id = p_id and trust_id = p_trust_id for update;
  if not found then raise exception 'account not found'; end if;
  if v_row.platform::text <> p_platform::text then raise exception 'platform cannot be changed'; end if;
  if v_is_fb and v_page_id is null then raise exception 'page id is required for facebook'; end if;

  v_page_ref := v_row.page_access_token;
  v_ads_ref  := v_row.ads_access_token;
  if v_page_tok is not null then
    v_page_ref := vault.create_secret(v_page_tok)::text;
    v_reset := true;
  end if;
  if v_ads_tok is not null then
    v_ads_ref := vault.create_secret(v_ads_tok)::text;
    v_reset := true;
  end if;
  if v_ad_id is distinct from v_row.ad_account_id then v_reset := true; end if;

  update public.marketing_account_configs set
    page_id = v_page_id,
    ad_account_id = v_ad_id,
    page_access_token = v_page_ref,
    ads_access_token = v_ads_ref,
    is_active = coalesce(p_is_active, is_active),
    status = case when v_reset then 'pending' else status end
  where id = p_id and trust_id = p_trust_id;
  return p_id;
end $$;

-- Only the backend (service role) may call it. GRANT/REVOKE can't take %TYPE, so resolve the signature.
do $$
declare v_sig regprocedure;
begin
  for v_sig in select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'save_marketing_account'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_sig);
    execute format('grant execute on function %s to service_role', v_sig);
  end loop;
end $$;

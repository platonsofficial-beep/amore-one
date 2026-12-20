-- =============================================================================
-- Billing owner-only lockdown — NOT APPLIED
-- Platon approves applying this live separately, after seeing the report.
-- Decision 2026-12-20: «Μόνο ο ιδιοκτήτης προς το παρόν» — billing and
-- payments are ONLY the owner. No general_manager role exists live;
-- managers lose billing UI, portal and checkout.
-- =============================================================================
-- LIVE SCHEMA VERIFIED READ-ONLY 2026-12-20 (do not trust repo schema —
-- supabase/subscriptions_schema.sql is NOT what is live):
--   billing_accounts(id, owner_auth_user_id, stripe_customer_id,
--                    created_at, updated_at)                  count 2
--   billing_account_venues(id, billing_account_id, workspace_id, status,
--                    stripe_subscription_id, stripe_price_id,
--                    current_period_end, trial_end, cancel_at_period_end,
--                    created_at, updated_at, quantity, grace_until)
--                                                               count 2
--   subscription_config(id, grace_days)
--   RLS on, FORCE off on all three. Authenticated has SELECT grant only.
--   Current SELECT policies: billing_accounts = owner OR any active
--   member of a linked venue; venues = any active member. So staff can
--   read stripe_customer_id / stripe_subscription_id / stripe_price_id
--   directly through the API today. That is the hole this closes.
--   There are NO plan / billing_interval / trial_ends_at /
--   grace_started_at / grace_reason / free_forever columns live; the
--   previous draft of this file (and the old client fallback) referenced
--   them and would have failed at runtime. This rewrite uses only the
--   verified live columns. The RPC still returns plan/billing_interval/
--   trial_ends_at/grace_started_at/grace_reason/free_forever as
--   null/false so already-deployed clients keep working.
--
-- What this does, in one transaction, idempotently:
--   1. Pre-checks ABORT the whole file if live schema differs from the
--      verified shape above (missing table/column/helper = rollback,
--      nothing half-applied).
--   2. get_workspace_billing_summary(p_workspace_id): SECURITY DEFINER.
--      Any active member (is_workspace_member) gets safe status fields
--      for lock/grace behaviour. has_stripe_customer is true only when
--      the caller owns the billing account; false for everyone else.
--      Stripe ids never leave the database.
--   3. Direct table SELECT becomes owner-only:
--        billing_accounts        owner_auth_user_id = auth.uid()
--        billing_account_venues  owner of the linked billing account
--      All pre-existing policies on both tables are dropped first (a
--      leftover member-wide policy would OR with the new one).
--   4. Stripe columns are grant-blocked for authenticated entirely
--      (table SELECT revoked, column SELECT re-granted on every column
--      EXCEPT stripe_*). Even the owner cannot read Stripe ids through
--      the API; checkout/portal edge functions use service_role and are
--      unaffected. Side effect: `select *` as authenticated fails, and
--      a column added later needs an explicit grant for direct selects
--      (the RPC is unaffected).
--   5. Writes: insert/update/delete/truncate revoked from authenticated
--      and anon/public everywhere; subscription_config keeps
--      authenticated SELECT (grace_days is not sensitive).
--
-- DEPLOY ORDER:
--   1. Client (branch fix/billing-owner-only) deployed FIRST. It reads
--      status via RPC, falls back to a stripe-free direct select while
--      the RPC is missing, hides billing from non-owners, and throws on
--      real status errors instead of silently unlocking. Between client
--      deploy and this SQL: status/lock works via fallback,
--      has_stripe_customer is false so the owner's portal button is
--      hidden briefly; checkout still works. Old cached clients in that
--      window keep today's behaviour (member-wide reads) until refreshed.
--   2. Apply THIS SQL.
--   3. Post-checks below as owner and as staff/manager.
--   SQL-first would also work for the status RPC (return shape is
--   backward compatible), but old clients' direct nested
--   stripe_customer_id select would be denied and they would treat the
--   venue as unenrolled/open. Client-first is the safe order.
--
-- PRE-APPLY VERIFICATION (read-only, eyeball before applying):
--   select table_name, column_name from information_schema.columns
--   where table_schema='public' and table_name in
--     ('billing_accounts','billing_account_venues','subscription_config')
--   order by 1,2;
--   select tablename, policyname, cmd, roles, qual from pg_policies
--   where schemaname='public' and tablename like 'billing%';
--   select workspace_id, count(*) from public.billing_account_venues
--   group by 1 having count(*) > 1;   -- expect no rows
--   select count(*) accounts, count(owner_auth_user_id) with_owner,
--          count(stripe_customer_id) with_stripe
--   from public.billing_accounts;    -- counts only, no id values
--
-- POST-APPLY VERIFICATION:
--   select has_column_privilege('authenticated','public.billing_accounts',
--            'stripe_customer_id','select'),
--          has_column_privilege('authenticated',
--            'public.billing_account_venues','stripe_subscription_id','select'),
--          has_column_privilege('authenticated',
--            'public.billing_account_venues','stripe_price_id','select');
--   -- expect false, false, false
--   -- As staff/manager: RPC returns status row with
--   -- has_stripe_customer=false; direct selects on both billing tables
--   -- return zero rows; selecting a stripe_* column is denied.
--   -- As owner: RPC has_stripe_customer correct; direct non-stripe
--   -- selects return own rows.
--   select * from public.get_workspace_billing_summary('<workspace-uuid>');
--
-- ROLLBACK (emergency only; restores member-wide reads incl. Stripe ids):
--   begin;
--   drop function if exists public.get_workspace_billing_summary(uuid);
--   grant select on public.billing_accounts to authenticated;
--   grant select on public.billing_account_venues to authenticated;
--   drop policy if exists billing_accounts_select_owner
--     on public.billing_accounts;
--   create policy billing_accounts_select on public.billing_accounts
--     for select to authenticated using (
--       owner_auth_user_id = auth.uid() or exists (
--         select 1 from public.billing_account_venues v
--         join public.workspace_members m on m.workspace_id = v.workspace_id
--         where v.billing_account_id = billing_accounts.id
--           and m.user_id = auth.uid()
--           and m.deleted_at is null and m.disabled_at is null));
--   drop policy if exists billing_account_venues_select_owner
--     on public.billing_account_venues;
--   create policy billing_account_venues_select
--     on public.billing_account_venues
--     for select to authenticated using (exists (
--       select 1 from public.workspace_members m
--       where m.workspace_id = billing_account_venues.workspace_id
--         and m.user_id = auth.uid()
--         and m.deleted_at is null and m.disabled_at is null));
--   commit;
-- =============================================================================

begin;

-- 1. Pre-checks: abort everything if live schema is not the verified shape.
do $precheck$
declare
  v_missing text;
begin
  select string_agg(req.tbl || '.' || req.col, ', ')
    into v_missing
  from (values
    ('billing_accounts','id'),
    ('billing_accounts','owner_auth_user_id'),
    ('billing_accounts','stripe_customer_id'),
    ('billing_account_venues','id'),
    ('billing_account_venues','billing_account_id'),
    ('billing_account_venues','workspace_id'),
    ('billing_account_venues','status'),
    ('billing_account_venues','stripe_subscription_id'),
    ('billing_account_venues','stripe_price_id'),
    ('billing_account_venues','current_period_end'),
    ('billing_account_venues','trial_end'),
    ('billing_account_venues','cancel_at_period_end'),
    ('billing_account_venues','quantity'),
    ('billing_account_venues','grace_until'),
    ('subscription_config','grace_days')
  ) as req(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = req.tbl
      and c.column_name = req.col
  );
  if v_missing is not null then
    raise exception 'billing_access pre-check failed, missing: %', v_missing;
  end if;
  if to_regprocedure('public.is_workspace_member(uuid)') is null then
    raise exception 'billing_access pre-check failed: is_workspace_member(uuid) missing';
  end if;
end
$precheck$;

-- 2. Safe status RPC. Return shape is a superset of the old client
-- contract; plan/interval/grace_started_at/grace_reason/free_forever do
-- not exist live and return null/false.
drop function if exists public.get_workspace_billing_summary(uuid);
create function public.get_workspace_billing_summary(p_workspace_id uuid)
returns table (
  plan text,
  billing_interval text,
  status text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  grace_started_at timestamptz,
  grace_reason text,
  free_forever boolean,
  has_stripe_customer boolean,
  grace_until timestamptz,
  cancel_at_period_end boolean,
  quantity integer
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_workspace_member(p_workspace_id) then
    return;
  end if;
  return query
    select null::text, null::text, v.status::text,
           v.trial_end, v.current_period_end,
           null::timestamptz, null::text, false,
           case when a.owner_auth_user_id = auth.uid()
             then coalesce(a.stripe_customer_id, '') <> ''
             else false end,
           v.grace_until, coalesce(v.cancel_at_period_end, false),
           v.quantity
    from public.billing_account_venues v
    left join public.billing_accounts a on a.id = v.billing_account_id
    where v.workspace_id = p_workspace_id;
end;
$$;
revoke all on function public.get_workspace_billing_summary(uuid) from public, anon;
grant execute on function public.get_workspace_billing_summary(uuid) to authenticated;

-- 3+4+5. Owner-only direct reads; Stripe columns grant-blocked.
do $lockdown$
declare
  r record;
  v_cols text;
begin
  -- billing_accounts
  execute 'alter table public.billing_accounts enable row level security';
  for r in select polname from pg_policy
           where polrelid = 'public.billing_accounts'::regclass
  loop
    execute format('drop policy %I on public.billing_accounts', r.polname);
  end loop;
  execute 'revoke all on public.billing_accounts from public, anon';
  execute 'revoke insert, update, delete, truncate, references, trigger
             on public.billing_accounts from authenticated';
  execute 'revoke select on public.billing_accounts from authenticated';
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols
    from pg_attribute
    where attrelid = 'public.billing_accounts'::regclass
      and attnum > 0 and not attisdropped
      and attname <> 'stripe_customer_id';
  execute format('grant select (%s) on public.billing_accounts to authenticated', v_cols);
  execute 'create policy billing_accounts_select_owner
             on public.billing_accounts
             for select to authenticated
             using (owner_auth_user_id = auth.uid())';

  -- billing_account_venues
  execute 'alter table public.billing_account_venues enable row level security';
  for r in select polname from pg_policy
           where polrelid = 'public.billing_account_venues'::regclass
  loop
    execute format('drop policy %I on public.billing_account_venues', r.polname);
  end loop;
  execute 'revoke all on public.billing_account_venues from public, anon';
  execute 'revoke insert, update, delete, truncate, references, trigger
             on public.billing_account_venues from authenticated';
  execute 'revoke select on public.billing_account_venues from authenticated';
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols
    from pg_attribute
    where attrelid = 'public.billing_account_venues'::regclass
      and attnum > 0 and not attisdropped
      and attname not in ('stripe_subscription_id', 'stripe_price_id');
  execute format('grant select (%s) on public.billing_account_venues to authenticated', v_cols);
  execute 'create policy billing_account_venues_select_owner
             on public.billing_account_venues
             for select to authenticated
             using (exists (
               select 1 from public.billing_accounts a
               where a.id = billing_account_venues.billing_account_id
                 and a.owner_auth_user_id = auth.uid()))';

  -- subscription_config: grace_days only, keep member reads.
  execute 'alter table public.subscription_config enable row level security';
  execute 'revoke all on public.subscription_config from public, anon';
  execute 'revoke insert, update, delete, truncate, references, trigger
             on public.subscription_config from authenticated';
  execute 'grant select on public.subscription_config to authenticated';
  if not exists (select 1 from pg_policy
                 where polrelid = 'public.subscription_config'::regclass) then
    execute 'create policy subscription_config_select
               on public.subscription_config
               for select to authenticated using (true)';
  end if;
end
$lockdown$;

notify pgrst, 'reload schema';

commit;

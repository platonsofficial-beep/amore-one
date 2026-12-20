-- =============================================================================
-- Billing owner-only lockdown — NOT APPLIED (corrected 2026-12-20)
-- Platon approves applying this live separately, after seeing the report.
-- Decision 2026-12-20: «Μόνο ο ιδιοκτήτης προς το παρόν» — billing and
-- payments are ONLY the owner. No general_manager role exists live;
-- managers lose billing UI, portal and checkout.
-- =============================================================================
-- REAL LIVE SCHEMA verified 2026-12-20 via information_schema (21 rows).
-- An earlier draft was written against a WRONG schema
-- (stripe_price_id/trial_end/cancel_at_period_end/quantity/grace_until/
-- updated_at); its pre-check aborted safely and nothing was applied.
-- The real columns match supabase/subscriptions_schema.sql:
--   billing_account_venues(id, billing_account_id, workspace_id, plan,
--     billing_interval, status, trial_ends_at, current_period_end,
--     grace_started_at, grace_reason, free_forever,
--     stripe_subscription_id, created_at)
--   billing_accounts(id, owner_auth_user_id, stripe_customer_id,
--     extra_venue_qty, name, created_at)
--   subscription_config(id, grace_days)
-- Policies today: venues SELECT any member
-- (workspace_members.auth_user_id = auth.uid()); accounts SELECT owner
-- OR any member of a linked venue. Authenticated has SELECT on every
-- column including stripe ids; anon none. That is the hole this closes.
--
-- What this does, in one transaction, idempotently:
--   1. Pre-checks ABORT the whole file if live schema differs from the
--      verified shape above (missing table/column/helper = rollback,
--      nothing half-applied).
--   2. get_workspace_billing_summary(p_workspace_id): SECURITY DEFINER.
--      Any active member (is_workspace_member) gets the real safe
--      status fields (plan, billing_interval, status, trial_ends_at,
--      current_period_end, grace_started_at, grace_reason,
--      free_forever) for lock/grace behaviour. has_stripe_customer is
--      true only when the caller owns the billing account; false for
--      everyone else. Stripe ids never leave the database.
--   3. Direct table SELECT becomes owner-only:
--        billing_accounts        owner_auth_user_id = auth.uid()
--        billing_account_venues  owner of the linked billing account
--      All pre-existing policies on both tables are dropped first (a
--      leftover member-wide policy would OR with the new one).
--   4. Stripe columns are grant-blocked for authenticated entirely
--      (table SELECT revoked, column SELECT re-granted on every column
--      EXCEPT stripe_*). Even the owner cannot read Stripe ids through
--      the API; checkout/portal/webhook edge functions use
--      service_role and are unaffected. Side effect: `select *` as
--      authenticated fails, and a column added later needs an explicit
--      grant for direct selects (the RPC is unaffected).
--   5. Writes revoked from authenticated and anon/public everywhere;
--      subscription_config keeps authenticated SELECT (grace_days is
--      not sensitive).
--
-- DEPLOY ORDER:
--   1. Corrected client (branch fix/billing-real-schema) deployed
--      FIRST. It reads status via RPC, falls back to a stripe-free
--      direct select of the real columns while the RPC is missing,
--      hides billing from non-owners, and throws on real status
--      errors instead of silently unlocking. Between client deploy and
--      this SQL: status/lock works via fallback, has_stripe_customer
--      is false so the owner's portal button is hidden briefly;
--      checkout still works. Old cached clients in that window keep
--      member-wide reads until refreshed.
--   2. Apply THIS SQL.
--   3. Post-checks below as owner and as staff/manager.
--   SQL-first would also work for the status RPC, but older clients'
--   direct selects would return zero rows for staff (treated as
--   unenrolled/open) and the deployed 50ae7f2 client's fallback
--   selects non-existent columns and errors. Client-first is safe.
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
--            'public.billing_account_venues','stripe_subscription_id','select');
--   -- expect false, false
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
--           and m.auth_user_id = auth.uid()));
--   drop policy if exists billing_account_venues_select_owner
--     on public.billing_account_venues;
--   create policy billing_account_venues_select
--     on public.billing_account_venues
--     for select to authenticated using (exists (
--       select 1 from public.workspace_members m
--       where m.workspace_id = billing_account_venues.workspace_id
--         and m.auth_user_id = auth.uid()));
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
    ('billing_account_venues','id'),
    ('billing_account_venues','billing_account_id'),
    ('billing_account_venues','workspace_id'),
    ('billing_account_venues','plan'),
    ('billing_account_venues','billing_interval'),
    ('billing_account_venues','status'),
    ('billing_account_venues','trial_ends_at'),
    ('billing_account_venues','current_period_end'),
    ('billing_account_venues','grace_started_at'),
    ('billing_account_venues','grace_reason'),
    ('billing_account_venues','free_forever'),
    ('billing_account_venues','stripe_subscription_id'),
    ('billing_account_venues','created_at'),
    ('billing_accounts','id'),
    ('billing_accounts','owner_auth_user_id'),
    ('billing_accounts','stripe_customer_id'),
    ('billing_accounts','extra_venue_qty'),
    ('billing_accounts','name'),
    ('billing_accounts','created_at'),
    ('subscription_config','id'),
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

-- 2. Safe status RPC with the real columns. Stripe ids never returned;
-- has_stripe_customer is owner-only.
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
  has_stripe_customer boolean
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_workspace_member(p_workspace_id) then
    return;
  end if;
  return query
    select v.plan::text, v.billing_interval::text, v.status::text,
           v.trial_ends_at, v.current_period_end,
           v.grace_started_at, v.grace_reason::text,
           coalesce(v.free_forever, false),
           case when a.owner_auth_user_id = auth.uid()
             then coalesce(a.stripe_customer_id, '') <> ''
             else false end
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
      and attname <> 'stripe_subscription_id';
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

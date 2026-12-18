-- =============================================================================
-- Package D — Billing/Stripe identifiers are owner/GM-only
-- (PREPARATION ONLY, Platon approves before applying; run the pre-apply
-- verification queries below first and eyeball the results)
-- =============================================================================
-- LIVE SCHEMA VERIFIED 2026-12-18: live billing tables are
-- billing_accounts + billing_account_venues + subscription_config.
-- There is NO workspace_subscriptions table. Do not add one here.
--
-- Client contract (src/services/billingService.js, already deployed):
--   1. rpc get_workspace_billing_summary(p_workspace_id) FIRST. It reads
--      row.plan / billing_interval / status / trial_ends_at /
--      current_period_end / grace_started_at / grace_reason /
--      free_forever / has_stripe_customer. The RPC below returns exactly
--      those names/types; do not rename or retype them.
--   2. Only if the RPC is MISSING (PGRST202/42883/"does not exist") does
--      it fall back to a direct billing_account_venues select including
--      nested billing_accounts(stripe_customer_id). After this SQL that
--      nested select is permission-denied for everyone — which is fine,
--      because the RPC then exists and the fallback is never reached.
--      Any other RPC error -> null -> venue treated unenrolled/open.
--   Edge functions (create-checkout-session, customer-portal,
--   stripe-webhook) read/write billing with SUPABASE_SERVICE_ROLE_KEY,
--   which bypasses RLS and these grants. Nothing in src/ writes billing
--   as `authenticated`. Removing authenticated write access is safe.
--
-- Problem: billing SELECT policies (subscriptions_schema.sql) allow ANY
-- workspace member, so every staffer can read stripe_customer_id /
-- stripe_subscription_id through the API.
--
-- Fix:
--   * get_workspace_billing_summary(): plan/status fields to any member
--     (the app needs them for lock/grace behaviour); has_stripe_customer
--     BOOLEAN only to owner/general_manager; Stripe ids never leave DB.
--   * Table SELECT policies tightened to owner/GM (billing_accounts also
--     readable by its owner_auth_user_id). ALL pre-existing policies on
--     both billing tables are dropped first — a leftover member-wide
--     policy under a different name would OR with the new one and keep
--     the hole open.
--   * Stripe columns made unreadable at the GRANT level. NOTE: a bare
--     `revoke select (stripe_customer_id) ...` does NOTHING while
--     `authenticated` holds table-level SELECT (column privileges are
--     additive in Postgres). So this file revokes table-level SELECT
--     from authenticated and re-grants SELECT on every column EXCEPT
--     the Stripe id. Side effects to know: `select *` on these tables
--     as authenticated now fails (it names the Stripe column); a column
--     added to a billing table later is NOT auto-granted to
--     authenticated (the SECURITY DEFINER RPC is unaffected; add a
--     column grant if a direct client select ever needs it).
--   * RLS enabled (guarded), all access revoked from public/anon,
--     insert/update/delete/truncate revoked from authenticated.
--   * subscription_config (grace_days only, not sensitive): anon/public
--     revoked, authenticated SELECT kept, RLS enabled; a permissive
--     select policy is created ONLY if the table has no policy at all.
--
-- Every statement is existence-guarded: missing table/column = that
-- piece is skipped with a NOTICE, never an error, never a half-open
-- policy. If owner_auth_user_id or billing_account_venues is missing,
-- billing_accounts still gets the tightest policy that can be built
-- (owner/GM-of-linked-venue branch and/or owner branch; `using(false)`
-- if neither can be built — service_role/RPC still work).
-- The RPC body references only columns the deployed client's fallback
-- already selects live (plan..free_forever, workspace_id,
-- billing_account_id, billing_accounts.id/stripe_customer_id), with
-- explicit casts so varchar/date-ish live types still return cleanly.
--
-- DEPLOY ORDER — IMPORTANT:
--   1. Package D CLIENT deployed first. (Done 2026-12-18.)
--   2. Run pre-apply verification below; confirm column names/types,
--      current policies/grants, no duplicate venue rows.
--   3. Apply THIS SQL (single transaction).
--   4. Run post-apply verification below as staff and as owner.
-- Out-of-order: SQL before client breaks the old client's nested
-- stripe_customer_id select (permission denied -> null -> unenrolled/
-- open; no data leak, but lock/grace behaviour lost).
-- Re-running: idempotent. The RPC is dropped+recreated inside the
-- transaction so a stale return-type can never block CREATE OR REPLACE;
-- if something unexpectedly depends on the RPC the drop fails and the
-- whole file rolls back untouched (fail-closed, investigate then).
--
-- PRE-APPLY VERIFICATION (parent runs live, read-only):
--   -- 1. Columns + types (expect owner_auth_user_id, stripe_customer_id
--   --    on billing_accounts; stripe_subscription_id, workspace_id,
--   --    billing_account_id, plan, billing_interval, status,
--   --    trial_ends_at, current_period_end, grace_started_at,
--   --    grace_reason, free_forever on billing_account_venues):
--   select table_name, column_name, data_type
--   from information_schema.columns
--   where table_schema='public'
--     and table_name in ('billing_accounts','billing_account_venues',
--                        'subscription_config','workspace_members')
--   order by table_name, ordinal_position;
--   -- 2. Current policies (this file drops ALL of them on the two
--   --    billing tables; confirm none is a write path the app needs):
--   select tablename, policyname, cmd, roles, qual, with_check
--   from pg_policies
--   where schemaname='public'
--     and tablename in ('billing_accounts','billing_account_venues',
--                       'subscription_config');
--   -- 3. Grants, table- and column-level (expect table SELECT for
--   --    authenticated today — that is why column revoke alone fails):
--   select table_name, grantee, privilege_type
--   from information_schema.table_privileges
--   where table_schema='public'
--     and table_name in ('billing_accounts','billing_account_venues',
--                        'subscription_config')
--   order by 1,2,3;
--   select table_name, column_name, grantee, privilege_type
--   from information_schema.column_privileges
--   where table_schema='public'
--     and column_name in ('stripe_customer_id','stripe_subscription_id');
--   -- 4. RLS state + raw ACLs:
--   select relname, relrowsecurity, relforcerowsecurity, relacl
--   from pg_class
--   where relnamespace='public'::regnamespace
--     and relname in ('billing_accounts','billing_account_venues',
--                     'subscription_config');
--   -- 5. Helpers + any existing RPC definition:
--   select to_regprocedure('public.is_workspace_member(uuid)'),
--          to_regprocedure('public.get_workspace_billing_summary(uuid)');
--   select pg_get_functiondef(oid) from pg_proc
--   where proname='get_workspace_billing_summary'
--     and pronamespace='public'::regnamespace;
--   -- 6. One billing row per workspace? (client takes row [0]; >1 row
--   --    per workspace must be cleaned up before relying on this):
--   select workspace_id, count(*) from public.billing_account_venues
--   group by 1 having count(*) > 1;
--   -- 7. Policy subqueries read workspace_members as the caller;
--   --    authenticated needs SELECT on it (expect true; every existing
--   --    member policy already relies on this):
--   select has_table_privilege('authenticated',
--            'public.workspace_members','select');
--   -- 8. Sanity counts (no id values printed):
--   select count(*) as accounts,
--          count(owner_auth_user_id) as with_owner,
--          count(stripe_customer_id) as with_stripe_customer
--   from public.billing_accounts;
--
-- POST-APPLY VERIFICATION:
--   select has_column_privilege('authenticated',
--            'public.billing_accounts','stripe_customer_id','select'),
--          has_column_privilege('authenticated',
--            'public.billing_account_venues','stripe_subscription_id',
--            'select');  -- expect false, false
--   -- As staff: plan/status row, has_stripe_customer=false; direct
--   --   select stripe_customer_id from public.billing_accounts;
--   -- must be permission denied, and
--   --   select * from public.billing_account_venues;
--   -- must return zero rows. As owner/GM: has_stripe_customer correct,
--   -- direct non-Stripe selects return the venue/account rows.
--   select * from public.get_workspace_billing_summary('<workspace-uuid>');
--
-- ROLLBACK (emergency; restores member-wide reads incl. Stripe ids —
-- only to unbreak the app, then re-apply):
--   begin;
--   drop function if exists public.get_workspace_billing_summary(uuid);
--   grant select on public.billing_accounts to authenticated;
--   grant select on public.billing_account_venues to authenticated;
--   drop policy if exists billing_accounts_select on public.billing_accounts;
--   create policy billing_accounts_select on public.billing_accounts
--     for select to authenticated using (
--       owner_auth_user_id = auth.uid() or exists (
--         select 1 from public.billing_account_venues v
--         join public.workspace_members m on m.workspace_id = v.workspace_id
--         where v.billing_account_id = billing_accounts.id
--           and m.auth_user_id = auth.uid()));
--   drop policy if exists billing_account_venues_select
--     on public.billing_account_venues;
--   create policy billing_account_venues_select
--     on public.billing_account_venues
--     for select to authenticated using (exists (
--       select 1 from public.workspace_members m
--       where m.workspace_id = billing_account_venues.workspace_id
--         and m.auth_user_id = auth.uid()));
--   commit;
--   (Column-level grants left behind are harmless once table SELECT
--   is re-granted. subscription_config anon revoke is not rolled back.)
-- =============================================================================

begin;

-- RPC first: if anything later in this file were to fail, the whole
-- transaction (including this) rolls back, so order inside the txn is
-- about readability, not partial-apply risk.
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
declare
  v_can_see_billing boolean;
begin
  if auth.uid() is null or not public.is_workspace_member(p_workspace_id) then
    return;
  end if;
  -- is_workspace_member above already excludes disabled/deleted members;
  -- the null checks are repeated so this stays correct even if that
  -- helper is ever loosened.
  v_can_see_billing := exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.auth_user_id = auth.uid()
      and wm.role in ('owner', 'general_manager')
      and wm.disabled_at is null
      and wm.account_deleted_at is null
  );
  return query
    select v.plan::text, v.billing_interval::text, v.status::text,
           v.trial_ends_at::timestamptz, v.current_period_end::timestamptz,
           v.grace_started_at::timestamptz, v.grace_reason::text,
           coalesce(v.free_forever::boolean, false),
           case when v_can_see_billing
             then coalesce(a.stripe_customer_id::text, '') <> ''
             else false end
    from public.billing_account_venues v
    left join public.billing_accounts a on a.id = v.billing_account_id
    where v.workspace_id = p_workspace_id;
end;
$$;
revoke all on function public.get_workspace_billing_summary(uuid) from public, anon;
grant execute on function public.get_workspace_billing_summary(uuid) to authenticated;

-- Grants + policies, existence-guarded per table/column.
do $guard$
declare
  r record;
  v_cols text;
  v_branches text[];
  v_member_checks text;
  v_has_owner_col boolean;
  v_venues_linkable boolean;
begin
  -- disabled_at/account_deleted_at are verified live on
  -- workspace_members; include the checks only if present so a rebuild
  -- without them still applies instead of erroring.
  v_member_checks := '';
  if exists (select 1 from pg_attribute
             where attrelid = to_regclass('public.workspace_members')
               and attname = 'disabled_at' and attnum > 0
               and not attisdropped) then
    v_member_checks := v_member_checks || ' and m.disabled_at is null';
  end if;
  if exists (select 1 from pg_attribute
             where attrelid = to_regclass('public.workspace_members')
               and attname = 'account_deleted_at' and attnum > 0
               and not attisdropped) then
    v_member_checks := v_member_checks || ' and m.account_deleted_at is null';
  end if;

  ------------------------------------------------------------------
  -- billing_accounts
  ------------------------------------------------------------------
  if to_regclass('public.billing_accounts') is null then
    raise notice 'billing_accounts missing, skipping.';
  else
    execute 'alter table public.billing_accounts enable row level security';

    -- Drop every existing policy: an unknown member-wide policy would
    -- OR with the tightened one and defeat it.
    for r in
      select polname from pg_policy
      where polrelid = 'public.billing_accounts'::regclass
    loop
      execute format('drop policy %I on public.billing_accounts', r.polname);
    end loop;

    execute 'revoke all on public.billing_accounts from public, anon';
    execute 'revoke insert, update, delete, truncate, references, trigger
               on public.billing_accounts from authenticated';
    -- Table SELECT off, then column SELECT back on everything except
    -- the Stripe id (see header: column revoke alone is a no-op under
    -- a table-level grant).
    execute 'revoke select on public.billing_accounts from authenticated';
    select string_agg(quote_ident(attname), ', ' order by attnum)
      into v_cols
      from pg_attribute
      where attrelid = 'public.billing_accounts'::regclass
        and attnum > 0 and not attisdropped
        and attname <> 'stripe_customer_id';
    if v_cols is not null then
      execute format('grant select (%s) on public.billing_accounts
                        to authenticated', v_cols);
    end if;
    if exists (select 1 from pg_attribute
               where attrelid = 'public.billing_accounts'::regclass
                 and attname = 'stripe_customer_id' and attnum > 0
                 and not attisdropped) then
      execute 'revoke select (stripe_customer_id)
                 on public.billing_accounts from public, anon, authenticated';
    else
      raise notice 'billing_accounts.stripe_customer_id missing; '
                   'nothing to revoke (verify live column name).';
    end if;

    v_has_owner_col := exists (
      select 1 from pg_attribute
      where attrelid = 'public.billing_accounts'::regclass
        and attname = 'owner_auth_user_id' and attnum > 0
        and not attisdropped);
    v_venues_linkable :=
      to_regclass('public.billing_account_venues') is not null
      and exists (select 1 from pg_attribute
                  where attrelid = to_regclass('public.billing_account_venues')
                    and attname = 'billing_account_id' and attnum > 0
                    and not attisdropped)
      and exists (select 1 from pg_attribute
                  where attrelid = to_regclass('public.billing_account_venues')
                    and attname = 'workspace_id' and attnum > 0
                    and not attisdropped)
      and exists (select 1 from pg_attribute
                  where attrelid = 'public.billing_accounts'::regclass
                    and attname = 'id' and attnum > 0
                    and not attisdropped);

    v_branches := array[]::text[];
    if v_has_owner_col then
      -- The account owner keeps reading their own billing row even if
      -- they later leave the workspace (they are the payer). Stripe id
      -- is still grant-blocked for them too.
      v_branches := array_append(v_branches,
                                   'owner_auth_user_id = auth.uid()');
    else
      raise notice 'billing_accounts.owner_auth_user_id missing; '
                   'policy uses linked-venue owner/GM branch only '
                   '(verify live column name).';
    end if;
    if v_venues_linkable then
      v_branches := array_append(v_branches, format(
        'exists (select 1 from public.billing_account_venues v '
        'join public.workspace_members m on m.workspace_id = v.workspace_id '
        'where v.billing_account_id = billing_accounts.id '
        'and m.auth_user_id = auth.uid() '
        'and m.role in (''owner'', ''general_manager'')%s)',
        v_member_checks));
    end if;

    execute format(
      'create policy billing_accounts_select on public.billing_accounts '
      'for select to authenticated using (%s)',
      case when cardinality(v_branches) > 0
           then array_to_string(v_branches, ' or ')
           else 'false' end);
  end if;

  ------------------------------------------------------------------
  -- billing_account_venues
  ------------------------------------------------------------------
  if to_regclass('public.billing_account_venues') is null then
    raise notice 'billing_account_venues missing, skipping.';
  else
    execute 'alter table public.billing_account_venues
               enable row level security';

    for r in
      select polname from pg_policy
      where polrelid = 'public.billing_account_venues'::regclass
    loop
      execute format('drop policy %I on public.billing_account_venues',
                     r.polname);
    end loop;

    execute 'revoke all on public.billing_account_venues from public, anon';
    execute 'revoke insert, update, delete, truncate, references, trigger
               on public.billing_account_venues from authenticated';
    execute 'revoke select on public.billing_account_venues
               from authenticated';
    select string_agg(quote_ident(attname), ', ' order by attnum)
      into v_cols
      from pg_attribute
      where attrelid = 'public.billing_account_venues'::regclass
        and attnum > 0 and not attisdropped
        and attname <> 'stripe_subscription_id';
    if v_cols is not null then
      execute format('grant select (%s) on public.billing_account_venues
                        to authenticated', v_cols);
    end if;
    if exists (select 1 from pg_attribute
               where attrelid = 'public.billing_account_venues'::regclass
                 and attname = 'stripe_subscription_id' and attnum > 0
                 and not attisdropped) then
      execute 'revoke select (stripe_subscription_id)
                 on public.billing_account_venues
                 from public, anon, authenticated';
    else
      raise notice 'billing_account_venues.stripe_subscription_id '
                   'missing; nothing to revoke (verify live column name).';
    end if;

    if exists (select 1 from pg_attribute
               where attrelid = 'public.billing_account_venues'::regclass
                 and attname = 'workspace_id' and attnum > 0
                 and not attisdropped) then
      execute format(
        'create policy billing_account_venues_select '
        'on public.billing_account_venues '
        'for select to authenticated using (exists ('
        'select 1 from public.workspace_members m '
        'where m.workspace_id = billing_account_venues.workspace_id '
        'and m.auth_user_id = auth.uid() '
        'and m.role in (''owner'', ''general_manager'')%s))',
        v_member_checks);
    else
      raise notice 'billing_account_venues.workspace_id missing; '
                   'creating deny-all select policy (verify schema).';
      execute 'create policy billing_account_venues_select
                 on public.billing_account_venues
                 for select to authenticated using (false)';
    end if;
  end if;

  ------------------------------------------------------------------
  -- subscription_config: grace_days only. Keep authenticated reads,
  -- cut anon/public, never loosen an existing policy set.
  ------------------------------------------------------------------
  if to_regclass('public.subscription_config') is null then
    raise notice 'subscription_config missing, skipping.';
  else
    execute 'revoke all on public.subscription_config from public, anon';
    execute 'grant select on public.subscription_config to authenticated';
    if not exists (select 1 from pg_policy
                   where polrelid = 'public.subscription_config'::regclass) then
      execute 'create policy subscription_config_select
                 on public.subscription_config
                 for select to authenticated using (true)';
    end if;
    execute 'alter table public.subscription_config
               enable row level security';
  end if;
end
$guard$;

notify pgrst, 'reload schema';

commit;

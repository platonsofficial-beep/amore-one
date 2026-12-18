-- =============================================================================
-- Package D — Billing/Stripe identifiers are owner/GM-only
-- (PREPARATION ONLY, Platon approves before applying)
-- =============================================================================
-- Problem: billing_accounts / billing_account_venues SELECT policies allow
-- ANY workspace member, so every staffer can read stripe_customer_id and
-- stripe_subscription_id through the API, even though the billing UI is
-- owner-facing. (subscriptions_schema.sql is marked NOT APPLIED in the
-- repo; live state must be verified before running this — if the tables
-- do not exist live yet, apply this together with that file instead.)
--
-- Fix:
--   * get_workspace_billing_summary() returns plan/status fields to any
--     member (the app needs them for lock/grace behaviour) and the
--     has_stripe_customer BOOLEAN only to owner/general_manager.
--     Stripe ids themselves never leave the database.
--   * Column-level SELECT on stripe_customer_id / stripe_subscription_id
--     revoked from public/anon/authenticated.
--   * Table SELECT policies tightened: billing_accounts readable only by
--     its owner or an owner/GM of a linked venue; billing_account_venues
--     readable by owner/GM of that venue. (The client reads plan/status
--     through the RPC above, so staff lock/grace behaviour is unchanged.)
--
-- DEPLOY ORDER — IMPORTANT:
--   1. Deploy the Package D CLIENT first (RPC with direct-select fallback).
--   2. Verify live: tables exist, current policies, whether
--      VITE_SUBSCRIPTIONS_ENABLED is on anywhere.
--   3. Apply THIS SQL.
--
-- Out-of-order: SQL before client breaks the old client's nested
-- billing_accounts(stripe_customer_id) select (permission denied ->
-- subscription reads as null -> app treats venue as unenrolled/open).
-- Client without SQL: works as today, ids still member-readable via API.
-- Re-running: idempotent.
--
-- Rollback (emergency):
--   grant select (stripe_customer_id) on public.billing_accounts to authenticated;
--   grant select (stripe_subscription_id) on public.billing_account_venues to authenticated;
--   drop function if exists public.get_workspace_billing_summary(uuid);
--   -- and restore the member-wide policies from subscriptions_schema.sql.
-- =============================================================================

begin;

create or replace function public.get_workspace_billing_summary(p_workspace_id uuid)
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
  v_can_see_billing := exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.auth_user_id = auth.uid()
      and wm.role in ('owner', 'general_manager')
  );
  return query
    select v.plan, v.billing_interval, v.status, v.trial_ends_at,
           v.current_period_end, v.grace_started_at, v.grace_reason,
           v.free_forever,
           case when v_can_see_billing
             then (a.stripe_customer_id is not null and a.stripe_customer_id <> '')
             else false end
    from public.billing_account_venues v
    left join public.billing_accounts a on a.id = v.billing_account_id
    where v.workspace_id = p_workspace_id;
end;
$$;
revoke all on function public.get_workspace_billing_summary(uuid) from public, anon;
grant execute on function public.get_workspace_billing_summary(uuid) to authenticated;

revoke select (stripe_customer_id) on public.billing_accounts
  from public, anon, authenticated;
revoke select (stripe_subscription_id) on public.billing_account_venues
  from public, anon, authenticated;

drop policy if exists billing_accounts_select on public.billing_accounts;
create policy billing_accounts_select on public.billing_accounts
  for select to authenticated
  using (
    owner_auth_user_id = auth.uid()
    or exists (
      select 1
      from public.billing_account_venues v
      join public.workspace_members m on m.workspace_id = v.workspace_id
      where v.billing_account_id = billing_accounts.id
        and m.auth_user_id = auth.uid()
        and m.role in ('owner', 'general_manager')
    )
  );

drop policy if exists billing_account_venues_select on public.billing_account_venues;
create policy billing_account_venues_select on public.billing_account_venues
  for select to authenticated
  using (
    exists (
      select 1 from public.workspace_members m
      where m.workspace_id = billing_account_venues.workspace_id
        and m.auth_user_id = auth.uid()
        and m.role in ('owner', 'general_manager')
    )
  );

commit;

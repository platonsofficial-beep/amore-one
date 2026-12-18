-- =============================================================================
-- Package D — Guest contact details are reservation-manager-only
-- (PREPARATION ONLY, Platon approves before applying)
-- =============================================================================
-- Problem: every workspace member (including staff who only view their
-- schedule) can read every guest's phone, email AND confirm_token through
-- the API (reservations SELECT = is_workspace_member, client used
-- select('*')). A harvested confirm_token lets someone confirm/cancel a
-- guest's online booking.
--
-- Fix, mirroring the stock cost pattern (stock_cost_access.sql):
--   * Column-level SELECT on confirm_token, confirm_token_expires_at,
--     phone and guest_email is revoked from public/anon/authenticated.
--     The token is server-only from then on: no client ever receives it.
--   * Phone/email are returned only by get_reservation_contacts(), and
--     only to owner / general_manager / manager / host
--     (can_manage_workspace_reservations). Other staff get zero rows.
--   * Writes are unchanged: hosts/managers still write phone via
--     insert/update (column SELECT revoke does not block writes).
--     Returning clauses in the client no longer request these columns.
--
-- DEPLOY ORDER — IMPORTANT:
--   1. Deploy the Package D CLIENT first. It reads explicit non-contact
--      columns and merges contacts via this RPC, falling back to a direct
--      contact select while the RPC does not exist. Fully functional
--      either way; the token already stops reaching clients at this step.
--   2. Apply THIS SQL immediately after. From that moment staff can no
--      longer read guest contacts/token through the API; hosts/managers
--      keep full contact views through the RPC.
--
-- Out-of-order consequences:
--   * SQL before client: the OLD client selects '*' on reservations, which
--     FAILS with permission denied once column SELECT is revoked —
--     reservation screens would break for everyone. Do not do this.
--   * Client without SQL: everything works as today, but staff can still
--     read contacts via the API (the fallback direct select). The token
--     is already protected by the client change alone. Full protection
--     starts when this SQL is applied.
--   * Re-running this file: idempotent (create or replace + revoke).
--
-- Note on Realtime: the client subscribes to reservations INSERTs and
-- ignores the payload (it refetches). Verify after applying that realtime
-- still delivers events (it should; RLS is unchanged).
--
-- Rollback (emergency): re-grant column selects and drop the RPC:
--   grant select (phone, guest_email) on public.reservations to authenticated;
--   grant select (confirm_token, confirm_token_expires_at)
--     on public.reservations to authenticated;
--   drop function if exists public.get_reservation_contacts(uuid);
-- =============================================================================

begin;

create or replace function public.get_reservation_contacts(p_workspace_id uuid)
returns table (id uuid, phone text, guest_email text)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null
     or not public.can_manage_workspace_reservations(p_workspace_id) then
    return;
  end if;
  return query
    select r.id, r.phone, r.guest_email
    from public.reservations r
    where r.workspace_id = p_workspace_id;
end;
$$;
revoke all on function public.get_reservation_contacts(uuid) from public, anon;
grant execute on function public.get_reservation_contacts(uuid) to authenticated;

-- Column-level lockdown (same as salary / stock cost_price).
revoke select (confirm_token, confirm_token_expires_at, phone, guest_email)
  on public.reservations from public, anon, authenticated;

commit;

-- =============================================================================
-- Verification (run after applying, as different roles)
-- =============================================================================
-- As host/manager/owner: expect rows.
--   select * from public.get_reservation_contacts('<workspace-uuid>') limit 5;
-- As staff: expect zero rows, and permission denied on:
--   select phone from public.reservations limit 1;
--   select confirm_token from public.reservations limit 1;
-- As anyone: general reads still work:
--   select id, guest_name, reservation_date from public.reservations limit 5;

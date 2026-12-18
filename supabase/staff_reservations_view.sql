-- =============================================================================
-- Package D — Staff see bookings read-only (PREPARATION ONLY, do not auto-run)
-- =============================================================================
-- Platon 2026-12-18: every employee can open Reservations and SEE the day's
-- bookings (prepare the dining room when host/manager is away), but staff
-- must NOT create/edit bookings. Guest phone/email stay reservation-
-- manager-only (reservation_guest_pii_access.sql, already applied live).
--
-- Helper check (corrected 2026-12-18): live authorisation is per-member
-- custom permissions, NOT role lists. can_manage_workspace_reservations
-- = has_workspace_permission(workspace,'reservations',2) (owner/GM
-- always true; manager preset 2; host preset 2 for reservations; staff
-- preset 1 = view; custom workspace_member_permissions rows override).
-- Never replace these helpers with role checks — that breaks custom
-- permissions (see member_access_sync.sql warning).
--
-- What already enforces read-only staff in the live DB:
--   * reservations SELECT = is_workspace_member(workspace_id)
--       -> every member, staff included, can read booking rows (minus
--          the column-revoked guest phone/email/confirm_token).
--   * reservations INSERT/UPDATE/DELETE
--       = can_manage_workspace_reservations(workspace_id), i.e.
--         reservations permission level >= 2. Staff preset is 1, so
--         staff cannot create/edit/delete or change status through the
--         API — unless an owner deliberately raises a staffer's custom
--         reservations level to 2 in Member Access, which is then
--         intended. No policy change is needed or made here.
--
-- The only possible server-side piece is the role-preset function that
-- seeds/defaults per-member permission levels: staff reservations
-- 0 -> 1 (view). The client preset (src/lib/memberAccess.js
-- workspaceRolePresetLevel) already returns 1 for staff/reservations.
-- Whether the LIVE preset function already matches is unverified, and
-- this file deliberately does NOT replace it blind: the body below is
-- a notice-only probe. Stored custom rows
-- (workspace_member_permissions, module='reservations', level=0) for
-- staff override any preset either way.
--
-- PRE-APPLY VERIFICATION (parent runs live, read-only):
--   -- 1. Live preset definition + signature (repo evidence:
--   --    workspace_role_preset_level(text,text)); diff the staff branch
--   --    against memberAccess.js — staff: stock=1, reservations=1,
--   --    chat=1, everything else 0. If live staff/reservations is
--   --    already 1, there is nothing to apply at all:
--   select pg_get_function_identity_arguments(oid) as args, prosecdef
--   from pg_proc
--   where proname='workspace_role_preset_level'
--     and pronamespace='public'::regnamespace;
--   select pg_get_functiondef(oid) from pg_proc
--   where proname='workspace_role_preset_level'
--     and pronamespace='public'::regnamespace;
--   -- 2. Helpers this relies on (dump, do not redefine):
--   select pg_get_functiondef(oid) from pg_proc
--   where pronamespace='public'::regnamespace
--     and proname in ('has_workspace_permission',
--                     'can_manage_workspace_reservations');
--   -- 3. Live reservations policies (expect SELECT member, writes
--   --    can_manage_workspace_reservations):
--   select policyname, cmd, roles, qual, with_check from pg_policies
--   where schemaname='public' and tablename='reservations';
--   -- 4. Staff members whose stored custom row still says level 0
--   --    (these override the preset; count before touching anything):
--   select count(*) from public.workspace_member_permissions wmp
--   join public.workspace_members wm on wm.id = wmp.member_id
--   where wm.role='staff' and wmp.module='reservations'
--     and wmp.level=0;
-- If the live preset function has a different signature/body, adapt
-- the staff branch only, in a new reviewed file; do not replace blind.
-- =============================================================================

begin;

-- Probe only: reports whether the expected preset function exists.
-- Changes nothing, safe to re-run.
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'workspace_role_preset_level'
      and pg_get_function_identity_arguments(p.oid) = 'p_role text, p_module text'
  ) then
    raise notice 'workspace_role_preset_level(p_role text, p_module text) found: '
      'verify its body matches memberAccess.js, with staff reservations = 1. '
      'Not replaced automatically — see header.';
  else
    raise notice 'workspace_role_preset_level with expected signature not found: '
      'check live signature (header query 1) before any preset change. '
      'Argument names may differ; that alone is not a problem.';
  end if;
end
$$;

commit;

-- Optional, ONLY after owner review of header query 4: raise existing
-- staff rows seeded at level 0 so current staff see bookings without
-- manual Member Access edits. WARNING: this also overrides level 0
-- rows an owner set deliberately for a specific staffer. Prefer fixing
-- individuals in Member Access; run this only if query 4 shows these
-- are stale seeds. Column names (member_id/module/level) match
-- src/services/memberPermissionService.js; re-verify live first.
-- update public.workspace_member_permissions wmp
-- set level = 1
-- from public.workspace_members wm
-- where wm.id = wmp.member_id
--   and wm.role = 'staff'
--   and wmp.module = 'reservations'
--   and wmp.level = 0;

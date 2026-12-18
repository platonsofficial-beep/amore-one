-- =============================================================================
-- Package D — Staff see bookings read-only (PREPARATION ONLY, do not auto-run)
-- =============================================================================
-- Platon 2026-12-18: every employee can open Reservations and SEE the day's
-- bookings (prepare the dining room when host/manager is away), but staff
-- must NOT create/edit bookings. Guest phone/email stay owner/GM/manager/
-- host only (reservation_guest_pii_access.sql).
--
-- What already enforces this in the live DB (verified 2026-12-18):
--   * reservations SELECT  = is_workspace_member(workspace_id)
--       -> every member, staff included, can already read booking rows.
--   * reservations INSERT/UPDATE/DELETE
--       = can_manage_workspace_reservations(workspace_id)
--       -> role in ('owner','general_manager','manager','host') only.
--          Staff are excluded, so staff cannot create/edit/delete or change
--          status through the API. No policy change is needed.
--
-- The only server-side piece is the role-preset table that seeds per-member
-- permission rows: staff reservations level 0 -> 1 (view). The client preset
-- (src/lib/memberAccess.js workspaceRolePresetLevel) already returns 1.
--
-- VERIFY BEFORE APPLYING: dump the live definition and diff the signature:
--   select pg_get_functiondef(oid) from pg_proc
--   where proname = 'workspace_role_preset_level'
--     and pronamespace = 'public'::regnamespace;
-- If the live function has a different signature/body, adapt the staff
-- branch only; do not replace blindly. Existing stored permission rows for
-- staff members (workspace_member_permissions, module='reservations',
-- level=0) still override the preset — the owner can raise those to view
-- in Member Access, or run the guarded update at the bottom after review.
-- =============================================================================

begin;

-- Guarded: only touches the function if it exists with the expected
-- (text, text) signature. Mirrors src/lib/memberAccess.js.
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
      'check live signature before applying any preset change.';
  end if;
end
$$;

commit;

-- Optional, after owner review only: raise existing staff rows that were
-- seeded at level 0 so current staff see bookings without manual edits.
-- update public.workspace_member_permissions wmp
-- set level = 1
-- from public.workspace_members wm
-- where wm.id = wmp.member_id
--   and wm.role = 'staff'
--   and wmp.module = 'reservations'
--   and wmp.level = 0;

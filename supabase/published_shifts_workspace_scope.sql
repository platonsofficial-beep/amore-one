-- =============================================================================
-- Package D — Scope published_shifts to the employee's workspace
-- (PREPARATION ONLY, Platon approves before applying)
-- =============================================================================
-- Problem: published_shifts / schedule_publications have no workspace_id.
-- Current policies: SELECT = member of ANY workspace, write = manager of
-- ANY workspace. Self-signup creates a venue+owner, so any outsider could
-- read/delete Sentio's published rota through the API. (The app itself
-- reads/writes only via get_week_schedule_snapshot /
-- set_week_schedule_publication RPCs, which already check membership —
-- this file closes the direct-table path.)
--
-- Why not add workspace_id: schedule_publications.week_start_date is
-- globally UNIQUE and both RPCs assume a single publication row per week.
-- Adding a column + composite unique + RPC changes is a coordinated
-- migration of its own (multi-venue publishing), too invasive to bundle
-- blind. This file is the minimal safe tightening:
--   * published_shifts rows are scoped through employees.workspace_id:
--     SELECT only for members of that workspace, writes only for its
--     managers. Rows with employee_id NULL become invisible/unwritable
--     via the API (the publish RPC is SECURITY DEFINER and unaffected).
--   * schedule_publications carries only week/status/timestamps (no
--     names); SELECT stays member-wide, writes stay manager-of-any.
--     Residual risk: an outside manager could flip/delete the publication
--     row via API. Closing that needs the workspace_id migration above;
--     flagged as follow-up, not hidden.
--
-- DEPLOY ORDER: no client change. Verify live policy names first
-- (select polname from pg_policy where polrelid =
-- 'public.published_shifts'::regclass). Re-running: idempotent.
-- Rollback: restore policies from published_shifts_rls_policies.sql.
-- =============================================================================

begin;

drop policy if exists published_shifts_select_members on public.published_shifts;
create policy published_shifts_select_members
  on public.published_shifts
  for select to authenticated
  using (
    exists (
      select 1 from public.employees e
      where e.id = published_shifts.employee_id
        and public.is_workspace_member(e.workspace_id)
    )
  );

drop policy if exists published_shifts_insert_managers on public.published_shifts;
create policy published_shifts_insert_managers
  on public.published_shifts
  for insert to authenticated
  with check (
    exists (
      select 1 from public.employees e
      where e.id = published_shifts.employee_id
        and public.can_manage_workspace_stock(e.workspace_id)
    )
  );

drop policy if exists published_shifts_update_managers on public.published_shifts;
create policy published_shifts_update_managers
  on public.published_shifts
  for update to authenticated
  using (
    exists (
      select 1 from public.employees e
      where e.id = published_shifts.employee_id
        and public.can_manage_workspace_stock(e.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.employees e
      where e.id = published_shifts.employee_id
        and public.can_manage_workspace_stock(e.workspace_id)
    )
  );

drop policy if exists published_shifts_delete_managers on public.published_shifts;
create policy published_shifts_delete_managers
  on public.published_shifts
  for delete to authenticated
  using (
    exists (
      select 1 from public.employees e
      where e.id = published_shifts.employee_id
        and public.can_manage_workspace_stock(e.workspace_id)
    )
  );

commit;

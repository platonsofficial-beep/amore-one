-- =============================================================================
-- Package D — Scope published_shifts to the employee's workspace
-- (PREPARATION ONLY, Platon approves before applying; run the pre-apply
-- verification queries below first)
-- =============================================================================
-- Problem: published_shifts / schedule_publications have no workspace_id.
-- Live policies (verified 2026-12-18, names published_shifts_select_
-- members / _insert_managers / _update_managers / _delete_managers):
-- SELECT = member of ANY workspace, write = manager of ANY workspace.
-- Self-signup creates a venue+owner, so any outsider could read/delete
-- Sentio's published rota through the API.
--
-- Permission helper — READ THIS: writes use
--   public.has_workspace_permission(e.workspace_id, 'schedule', 2)
-- the live custom-permission helper (owner/GM always true; manager
-- preset level 2; custom per-member row overrides). An earlier draft
-- used can_manage_workspace_stock here — WRONG module, and that
-- helper's live definition is unverified. Do not reintroduce it, and
-- do not substitute a role list: custom permissions must keep working.
-- SELECT uses is_workspace_member(e.workspace_id) (not schedule>=1):
-- staff preset for schedule is 0, but every member must see the rota.
--
-- Why not add workspace_id: schedule_publications.week_start_date is
-- globally UNIQUE and both RPCs assume one publication row per week.
-- Adding a column + composite unique + RPC changes is the multi-venue
-- migration, too invasive to bundle blind. Minimal safe tightening:
--   * published_shifts scoped through employees.workspace_id. ALL
--     existing policies on the table are dropped first (an unknown
--     permissive policy under another name would OR and keep the hole).
--   * Direct insert/update/delete/truncate grants revoked from
--     public/anon/authenticated on BOTH published_shifts and
--     schedule_publications (schedule_publication_rpc.sql already
--     revokes these in the repo; this makes it true regardless of
--     which files were applied live, in which order). The write
--     policies below are then defence-in-depth if grants ever return.
--   * schedule_publications policies are NOT touched (see residual).
--
-- Publish flow verified in repo — this file cannot break it:
--   * Client (schedulePublicationService.js) only calls the RPCs
--     get_week_schedule_snapshot / set_week_schedule_publication.
--     No src/ code writes either table directly; the one direct read
--     (publishedShiftService.getPublishedShifts) has no callers.
--   * Both RPCs are SECURITY DEFINER (schedule_publication_rpc.sql /
--     schedule_custom_shifts_publication.sql /
--     schedule_publication_multi_venue_read.sql), so RLS policies and
--     table grants on these tables do not apply inside them — UNLESS
--     FORCE ROW LEVEL SECURITY is set live (check relforcerowsecurity
--     below; if true, STOP and reassess before applying).
--   * The publish RPC rejects employee_id NULL and employees outside
--     the workspace, so every row it writes is visible under the new
--     SELECT policy to that workspace's members.
--   * Note the publish RPC's own gate is can_manage_workspace_stock
--     (live definition unverified). That is a separate question from
--     this file: direct-table writes are grant-revoked anyway, so the
--     schedule>=2 write policies here can only matter if someone
--     re-grants writes later — at which point schedule is the right
--     module. Flagged for the live-definition dump, not changed here.
--   * Policy subqueries read public.employees as the caller; employees
--     SELECT is is_workspace_member(workspace_id), so members resolve
--     their own workspace's rows and outsiders resolve nothing.
--
-- NULL employee_id rows: only from employee deletion (FK on delete set
-- null) or legacy data. They become invisible/unwritable via direct
-- API — acceptable: the snapshot RPC (definer) still returns them and
-- the client already hides removed-employee shifts. If an employee is
-- moved to another workspace, their published rows follow the new
-- workspace_id. Count NULLs before applying (query 5 below).
--
-- RESIDUAL RISK — schedule_publications: still no workspace_id, SELECT
-- policy still member-of-any-workspace, so an outsider who owns their
-- own venue can read week/status/revision/timestamps (no names, no
-- shifts). Direct writes are closed by the grant revoke above; the
-- definer RPCs remain the only write path and they check membership /
-- manager gate + single-workspace. Closing the SELECT residual needs
-- the workspace_id multi-venue migration. Documented, not hidden.
--
-- DEPLOY ORDER: no client change; apply any time after verification.
-- Re-running: idempotent. Prerequisites missing (table/column/helper)
-- = RAISE EXCEPTION and the whole file rolls back — fail-closed rather
-- than silently leaving the old permissive policies in place.
--
-- PRE-APPLY VERIFICATION (parent runs live, read-only):
--   -- 1. Current policies on both tables (all published_shifts ones
--   --    will be dropped+recreated; schedule_publications untouched):
--   select tablename, policyname, cmd, roles, qual, with_check
--   from pg_policies where schemaname='public'
--     and tablename in ('published_shifts','schedule_publications');
--   -- 2. Grants (expect authenticated select; write grants may or may
--   --    not still exist depending on what was applied live):
--   select table_name, grantee, privilege_type
--   from information_schema.table_privileges
--   where table_schema='public'
--     and table_name in ('published_shifts','schedule_publications')
--   order by 1,2,3;
--   -- 3. RLS + FORCE flag (relforcerowsecurity MUST be false, see
--   --    publish-flow note above) and raw ACLs:
--   select relname, relrowsecurity, relforcerowsecurity, relacl
--   from pg_class where relnamespace='public'::regnamespace
--     and relname in ('published_shifts','schedule_publications',
--                     'employees');
--   -- 4. Helper + RPC signatures and definer flags; dump definitions
--   --    of has_workspace_permission and can_manage_workspace_stock:
--   select to_regprocedure(
--            'public.has_workspace_permission(uuid,text,integer)'),
--          to_regprocedure('public.is_workspace_member(uuid)');
--   select proname, prosecdef,
--          pg_get_function_identity_arguments(oid) as args
--   from pg_proc where pronamespace='public'::regnamespace
--     and proname in ('get_week_schedule_snapshot',
--                     'set_week_schedule_publication',
--                     'has_workspace_permission',
--                     'can_manage_workspace_stock');
--   select pg_get_functiondef(oid) from pg_proc
--   where pronamespace='public'::regnamespace
--     and proname in ('has_workspace_permission',
--                     'can_manage_workspace_stock');
--   -- 5. Rows that will become API-invisible / unresolvable:
--   select count(*) filter (where employee_id is null) as null_employee,
--          count(*) as total
--   from public.published_shifts;
--   select count(*) from public.employees where workspace_id is null;
--   -- 6. Policy subqueries read employees as the caller; authenticated
--   --    needs SELECT on it (expect true):
--   select has_table_privilege('authenticated',
--            'public.employees','select');
--   -- 7. Columns the policies rely on:
--   select table_name, column_name, data_type
--   from information_schema.columns
--   where table_schema='public'
--     and ((table_name='published_shifts' and column_name='employee_id')
--       or (table_name='employees'
--           and column_name in ('id','workspace_id')));
--
-- POST-APPLY VERIFICATION: as staff, published rota still loads in the
-- app (snapshot RPC) and direct select returns own-workspace rows; as
-- a member of only another workspace, direct select returns zero rows
-- and insert/update/delete are permission-denied; publish + unpublish
-- a week as manager and confirm the snapshot round-trips.
--
-- ROLLBACK (restores the any-workspace policies from
-- published_shifts_rls_policies.sql — reopens the hole, emergency only):
--   begin;
--   drop policy if exists published_shifts_select_members
--     on public.published_shifts;
--   drop policy if exists published_shifts_insert_managers
--     on public.published_shifts;
--   drop policy if exists published_shifts_update_managers
--     on public.published_shifts;
--   drop policy if exists published_shifts_delete_managers
--     on public.published_shifts;
--   create policy published_shifts_select_members
--     on public.published_shifts for select to authenticated
--     using (public.has_any_workspace_membership());
--   create policy published_shifts_insert_managers
--     on public.published_shifts for insert to authenticated
--     with check (public.can_manage_any_workspace_schedule());
--   create policy published_shifts_update_managers
--     on public.published_shifts for update to authenticated
--     using (public.can_manage_any_workspace_schedule())
--     with check (public.can_manage_any_workspace_schedule());
--   create policy published_shifts_delete_managers
--     on public.published_shifts for delete to authenticated
--     using (public.can_manage_any_workspace_schedule());
--   grant select, insert, update, delete
--     on public.published_shifts to authenticated;
--   grant insert, update, delete
--     on public.schedule_publications to authenticated;
--   commit;
-- =============================================================================

begin;

do $guard$
declare
  r record;
begin
  -- Fail closed: if a prerequisite is absent, applying a partial
  -- tightening (or none) while believing it applied is worse than
  -- aborting. Nothing in this file has run yet at this point.
  if to_regclass('public.published_shifts') is null
     or to_regclass('public.employees') is null then
    raise exception 'published_shifts_workspace_scope: '
      'published_shifts/employees table missing, aborting.';
  end if;
  if not exists (select 1 from pg_attribute
                 where attrelid = 'public.published_shifts'::regclass
                   and attname = 'employee_id' and attnum > 0
                   and not attisdropped)
     or not exists (select 1 from pg_attribute
                    where attrelid = 'public.employees'::regclass
                      and attname = 'workspace_id' and attnum > 0
                      and not attisdropped) then
    raise exception 'published_shifts_workspace_scope: '
      'employee_id/workspace_id column missing, aborting.';
  end if;
  if to_regprocedure('public.is_workspace_member(uuid)') is null
     or to_regprocedure(
          'public.has_workspace_permission(uuid,text,integer)') is null then
    raise exception 'published_shifts_workspace_scope: '
      'is_workspace_member/has_workspace_permission helper missing, '
      'aborting (dump live helpers first).';
  end if;

  execute 'alter table public.published_shifts enable row level security';

  -- Drop every existing policy, whatever its name: a leftover
  -- permissive policy would OR with the scoped ones below.
  for r in
    select polname from pg_policy
    where polrelid = 'public.published_shifts'::regclass
  loop
    execute format('drop policy %I on public.published_shifts', r.polname);
  end loop;

  execute $pol$
    create policy published_shifts_select_members
      on public.published_shifts
      for select to authenticated
      using (
        exists (
          select 1 from public.employees e
          where e.id = published_shifts.employee_id
            and public.is_workspace_member(e.workspace_id)
        )
      )
  $pol$;

  execute $pol$
    create policy published_shifts_insert_managers
      on public.published_shifts
      for insert to authenticated
      with check (
        exists (
          select 1 from public.employees e
          where e.id = published_shifts.employee_id
            and public.has_workspace_permission(e.workspace_id, 'schedule', 2)
        )
      )
  $pol$;

  execute $pol$
    create policy published_shifts_update_managers
      on public.published_shifts
      for update to authenticated
      using (
        exists (
          select 1 from public.employees e
          where e.id = published_shifts.employee_id
            and public.has_workspace_permission(e.workspace_id, 'schedule', 2)
        )
      )
      with check (
        exists (
          select 1 from public.employees e
          where e.id = published_shifts.employee_id
            and public.has_workspace_permission(e.workspace_id, 'schedule', 2)
        )
      )
  $pol$;

  execute $pol$
    create policy published_shifts_delete_managers
      on public.published_shifts
      for delete to authenticated
      using (
        exists (
          select 1 from public.employees e
          where e.id = published_shifts.employee_id
            and public.has_workspace_permission(e.workspace_id, 'schedule', 2)
        )
      )
  $pol$;

  -- Direct writes are RPC-only (SECURITY DEFINER, unaffected). SELECT
  -- stays for authenticated under the scoped policy above.
  execute 'revoke all on public.published_shifts from public, anon';
  execute 'revoke insert, update, delete, truncate, references, trigger
             on public.published_shifts from authenticated';
  execute 'grant select on public.published_shifts to authenticated';

  -- schedule_publications: close direct writes the same way; SELECT
  -- policy intentionally untouched (residual risk in header).
  if to_regclass('public.schedule_publications') is null then
    raise notice 'schedule_publications missing, skipping grant revoke.';
  else
    execute 'alter table public.schedule_publications
               enable row level security';
    execute 'revoke all on public.schedule_publications from public, anon';
    execute 'revoke insert, update, delete, truncate, references, trigger
               on public.schedule_publications from authenticated';
    execute 'grant select on public.schedule_publications to authenticated';
  end if;
end
$guard$;

notify pgrst, 'reload schema';

commit;

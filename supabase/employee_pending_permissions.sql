-- Access chosen for an employee BEFORE they have a ONE account.
--
-- The owner can set the ten access areas in the employee profile without
-- inviting first. Rows live here, keyed by employee, and a trigger copies
-- them onto workspace_member_permissions the moment a membership is linked
-- to that employee (invite accepted, or linked any other way), then clears
-- the pending rows. Owner-only via RLS: nobody else can read or write them.
--
-- Prerequisite: workspaces, employees, workspace_members,
-- workspace_member_permissions and is_workspace_owner(uuid) exist (live).
-- Idempotent: safe to re-run.

begin;

do $guard$
begin
  if to_regclass('public.workspaces') is null
     or to_regclass('public.employees') is null
     or to_regclass('public.workspace_members') is null
     or to_regclass('public.workspace_member_permissions') is null
     or to_regprocedure('public.is_workspace_owner(uuid)') is null then
    raise exception 'employee_pending_permissions: prerequisite missing, aborting.';
  end if;
end
$guard$;

-- Lets the pending table guarantee the employee belongs to the workspace.
create unique index if not exists employees_workspace_id_id_idx
  on public.employees (workspace_id, id);

create table if not exists public.employee_pending_permissions (
  workspace_id uuid not null,
  employee_id uuid not null,
  module text not null check (module in (
    'reservations', 'schedule', 'leave', 'tasks', 'stock',
    'team', 'insights', 'attendance', 'chat', 'private_data'
  )),
  level integer not null default 0 check (level in (0, 1, 2)),
  updated_by uuid null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, employee_id, module),
  foreign key (workspace_id, employee_id)
    references public.employees (workspace_id, id) on delete cascade
);

alter table public.employee_pending_permissions enable row level security;

drop policy if exists employee_pending_permissions_owner_all
  on public.employee_pending_permissions;
create policy employee_pending_permissions_owner_all
  on public.employee_pending_permissions
  for all to authenticated
  using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

revoke all on public.employee_pending_permissions from public, anon;
grant select, insert, update, delete
  on public.employee_pending_permissions to authenticated;

-- Copy pending access onto the membership as soon as it is linked to the
-- employee, then clear it so the member rows are the single source of truth.
create or replace function public.apply_employee_pending_permissions()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.employee_id is null then
    return new;
  end if;

  insert into public.workspace_member_permissions
    (workspace_id, member_id, module, level, updated_by, updated_at)
  select p.workspace_id, new.id, p.module, p.level, p.updated_by, now()
  from public.employee_pending_permissions p
  where p.workspace_id = new.workspace_id
    and p.employee_id = new.employee_id
  on conflict (workspace_id, member_id, module) do update
    set level = excluded.level,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;

  delete from public.employee_pending_permissions
  where workspace_id = new.workspace_id
    and employee_id = new.employee_id;

  return new;
end;
$$;

revoke all on function public.apply_employee_pending_permissions()
  from public, anon, authenticated;

drop trigger if exists workspace_members_apply_pending_permissions
  on public.workspace_members;
create trigger workspace_members_apply_pending_permissions
  after insert or update of employee_id, workspace_id
  on public.workspace_members
  for each row
  execute function public.apply_employee_pending_permissions();

commit;

notify pgrst, 'reload schema';

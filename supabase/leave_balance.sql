-- Leave balance: annual leave entitlement per employee.
--
-- Apply AFTER employees_schema.sql, employees_rls_policies.sql and
-- member_employee_access_hardening.sql, together with the matching client
-- release (My week week navigation + Leave segment + employee form field).
-- Until this is applied, the client reads entitlement as "unknown" and the
-- owner form field must not be saved with a value.
--
-- Privacy model (mirrors salary):
--   * annual_leave_days is NOT directly selectable by authenticated users
--     (column grant revoked below; roster reads keep working).
--   * It is returned only by get_employee_private_fields(), and only to
--     owner/GM (can_manage_workspace_people_private) or to the employee
--     themself (membership linked to that employee row), so staff can see
--     their own entitlement but not everyone else's.
--   * Writes are guarded by guard_employee_write(): only owner/GM may set
--     or change it, exactly like salary. Staff self-updates stay limited
--     to phone / identity_color / updated_at.
--   * Balance itself is computed client-side from leave_requests
--     (approved vacation days in the calendar year); no balance is stored.
begin;

alter table public.employees
  add column if not exists annual_leave_days numeric null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'employees_annual_leave_days_range'
      and conrelid = 'public.employees'::regclass
  ) then
    alter table public.employees
      add constraint employees_annual_leave_days_range
      check (annual_leave_days is null
        or (annual_leave_days >= 0 and annual_leave_days <= 366));
  end if;
end $$;

-- Same column-level lockdown as salary / emergency_contact / notes.
revoke select (annual_leave_days) on public.employees from public, anon, authenticated;

-- Return type changes (new column), so the old function must be dropped.
drop function if exists public.get_employee_private_fields(uuid, uuid[]);
create function public.get_employee_private_fields(
  p_workspace_id uuid, p_employee_ids uuid[]
)
returns table (
  id uuid,
  salary numeric,
  emergency_contact text,
  notes text,
  annual_leave_days numeric
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_workspace_member(p_workspace_id) then
    raise exception 'employee_details_forbidden' using errcode = '42501';
  end if;
  return query select e.id,
    case when public.can_manage_workspace_people_private(p_workspace_id) then e.salary else null::numeric end,
    case when public.can_manage_workspace_stock(p_workspace_id) then e.emergency_contact else null::text end,
    case when public.can_manage_workspace_stock(p_workspace_id) then e.notes else null::text end,
    case when public.can_manage_workspace_people_private(p_workspace_id)
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = p_workspace_id
          and wm.auth_user_id = auth.uid()
          and wm.employee_id = e.id
      )
      then e.annual_leave_days else null::numeric end
  from public.employees e
  where e.workspace_id = p_workspace_id and e.id = any(p_employee_ids);
end;
$$;
revoke all on function public.get_employee_private_fields(uuid, uuid[]) from public, anon;
grant execute on function public.get_employee_private_fields(uuid, uuid[]) to authenticated;

-- Guard: annual_leave_days writes follow the salary rule (owner/GM only).
create or replace function public.guard_employee_write()
returns trigger language plpgsql security invoker set search_path = public
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then return new; end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.workspace_id is distinct from old.workspace_id then
      raise exception 'employee_identity_immutable' using errcode = '42501';
    end if;
    if not public.can_manage_workspace_stock(old.workspace_id) then
      -- RLS additionally requires this employee to be linked to the caller.
      if (to_jsonb(new) - array['phone', 'identity_color', 'updated_at'])
         is distinct from (to_jsonb(old) - array['phone', 'identity_color', 'updated_at']) then
        raise exception 'employee_self_update_forbidden' using errcode = '42501';
      end if;
    end if;
    if new.salary is distinct from old.salary
      and not public.can_manage_workspace_people_private(old.workspace_id) then
      raise exception 'employee_salary_write_forbidden' using errcode = '42501';
    end if;
    if new.annual_leave_days is distinct from old.annual_leave_days
      and not public.can_manage_workspace_people_private(old.workspace_id) then
      raise exception 'employee_annual_leave_days_write_forbidden' using errcode = '42501';
    end if;
  elsif new.salary is not null and not public.can_manage_workspace_people_private(new.workspace_id) then
    raise exception 'employee_salary_write_forbidden' using errcode = '42501';
  elsif new.annual_leave_days is not null
    and not public.can_manage_workspace_people_private(new.workspace_id) then
    raise exception 'employee_annual_leave_days_write_forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_employee_write() from public, anon, authenticated;
drop trigger if exists guard_employee_write on public.employees;
create trigger guard_employee_write before insert or update on public.employees
  for each row execute function public.guard_employee_write();

notify pgrst, 'reload schema';
commit;

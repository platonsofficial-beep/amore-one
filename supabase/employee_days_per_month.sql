-- Days per month on employee employment (alongside weekly_hours for part-time).
-- Idempotent; safe to run twice.
alter table public.employees
  add column if not exists days_per_month numeric null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'employees_days_per_month_range'
      and conrelid = 'public.employees'::regclass
  ) then
    alter table public.employees
      add constraint employees_days_per_month_range
      check (days_per_month is null or (days_per_month >= 0 and days_per_month <= 31));
  end if;
end $$;

-- member_employee_access_hardening.sql revoked table-wide SELECT and granted
-- it column by column, so a new roster column is unreadable (42501 on every
-- Team/Schedule load) until it is granted explicitly, like weekly_hours.
grant select (days_per_month) on public.employees to authenticated;

notify pgrst, 'reload schema';

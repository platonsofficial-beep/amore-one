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

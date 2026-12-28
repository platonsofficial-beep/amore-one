-- Positions + departments duplicate cleanup and normalized uniqueness.
--
-- STATUS: NOT APPLIED. Review and run manually in the Supabase SQL editor
-- only with the owner's approval, after a backup. The app now prevents new
-- duplicates (trim + collapsed whitespace + case-insensitive name, and for
-- positions the department too); this file cleans rows that already exist
-- in the live database and makes the database enforce the same identity.
--
-- What it does, in one transaction:
--   1. Positions: for each workspace + normalized(name) + normalized(department)
--      group, keeps the first row (sort_order, then id), repoints
--      employee_positions to it, deletes the duplicates, normalizes the
--      surviving name/department whitespace, and replaces the unique index
--      with a normalized one (the old index used lower(name) only, so
--      "Bar Tender", "Bar  Tender" and "Bar Tender " could all exist).
--   2. Departments: same idea per workspace + normalized(name), keeping an
--      active row first. Repoints workspace_storages.department_id,
--      workspace_storage_departments and workspace_member_departments
--      (member access keeps the highest access_level), deletes duplicates,
--      and rebuilds name_normalized to collapse inner whitespace.
--
-- Before running, inspect what will merge:
--   select workspace_id, lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) as n,
--          lower(regexp_replace(btrim(department), '\s+', ' ', 'g')) as d, count(*)
--   from public.positions group by 1, 2, 3 having count(*) > 1;
--   select workspace_id, lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) as n, count(*)
--   from public.workspace_departments group by 1, 2 having count(*) > 1;

begin;

-- ---------------------------------------------------------------------------
-- 1. Positions
-- ---------------------------------------------------------------------------
create temporary table position_keepers on commit drop as
select
  id,
  first_value(id) over (
    partition by workspace_id,
      lower(regexp_replace(btrim(name), '\s+', ' ', 'g')),
      lower(regexp_replace(btrim(department), '\s+', ' ', 'g'))
    order by sort_order, id
  ) as keeper_id
from public.positions;

-- Repoint employee links to the keeper, dropping links that would duplicate.
insert into public.employee_positions (employee_id, position_id)
select ep.employee_id, pk.keeper_id
from public.employee_positions ep
join position_keepers pk on pk.id = ep.position_id
where pk.id <> pk.keeper_id
on conflict (employee_id, position_id) do nothing;

delete from public.employee_positions ep
using position_keepers pk
where pk.id = ep.position_id and pk.id <> pk.keeper_id;

delete from public.positions p
using position_keepers pk
where pk.id = p.id and pk.id <> pk.keeper_id;

update public.positions
set name = regexp_replace(btrim(name), '\s+', ' ', 'g'),
    department = regexp_replace(btrim(department), '\s+', ' ', 'g')
where name <> regexp_replace(btrim(name), '\s+', ' ', 'g')
   or department <> regexp_replace(btrim(department), '\s+', ' ', 'g');

drop index if exists public.positions_workspace_name_department_unique;
drop index if exists public.positions_name_department_unique;
create unique index positions_workspace_name_department_unique
  on public.positions (
    workspace_id,
    lower(regexp_replace(btrim(name), '\s+', ' ', 'g')),
    lower(regexp_replace(btrim(department), '\s+', ' ', 'g'))
  );

-- ---------------------------------------------------------------------------
-- 2. Workspace departments
-- ---------------------------------------------------------------------------
create temporary table department_keepers on commit drop as
select
  id,
  first_value(id) over (
    partition by workspace_id,
      lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))
    order by active desc, sort_order, created_at, id
  ) as keeper_id
from public.workspace_departments;

update public.workspace_storages s
set department_id = dk.keeper_id
from department_keepers dk
where dk.id = s.department_id and dk.id <> dk.keeper_id;

-- Link tables exist only after the stock rules foundation; guard each one.
do $$
begin
  if to_regclass('public.workspace_storage_departments') is not null then
    insert into public.workspace_storage_departments (workspace_id, workspace_storage_id, department_id)
    select sd.workspace_id, sd.workspace_storage_id, dk.keeper_id
    from public.workspace_storage_departments sd
    join department_keepers dk on dk.id = sd.department_id
    where dk.id <> dk.keeper_id
    on conflict (workspace_storage_id, department_id) do nothing;

    delete from public.workspace_storage_departments sd
    using department_keepers dk
    where dk.id = sd.department_id and dk.id <> dk.keeper_id;
  end if;

  if to_regclass('public.workspace_member_departments') is not null then
    insert into public.workspace_member_departments (workspace_id, workspace_member_id, department_id, access_level)
    select md.workspace_id, md.workspace_member_id, dk.keeper_id, max(md.access_level)
    from public.workspace_member_departments md
    join department_keepers dk on dk.id = md.department_id
    where dk.id <> dk.keeper_id
    group by md.workspace_id, md.workspace_member_id, dk.keeper_id
    on conflict (workspace_member_id, department_id)
    do update set access_level = greatest(
      public.workspace_member_departments.access_level,
      excluded.access_level
    );

    delete from public.workspace_member_departments md
    using department_keepers dk
    where dk.id = md.department_id and dk.id <> dk.keeper_id;
  end if;
end $$;

delete from public.workspace_departments d
using department_keepers dk
where dk.id = d.id and dk.id <> dk.keeper_id;

update public.workspace_departments
set name = regexp_replace(btrim(name), '\s+', ' ', 'g')
where name <> regexp_replace(btrim(name), '\s+', ' ', 'g');

-- Rebuild name_normalized so inner whitespace is collapsed, matching the app.
alter table public.workspace_departments
  drop constraint if exists workspace_departments_workspace_name_normalized_uidx;
alter table public.workspace_departments drop column if exists name_normalized;
alter table public.workspace_departments
  add column name_normalized text
    generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored not null;
alter table public.workspace_departments
  add constraint workspace_departments_workspace_name_normalized_uidx
    unique (workspace_id, name_normalized);

commit;

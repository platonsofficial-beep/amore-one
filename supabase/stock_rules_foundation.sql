-- ONE Stock rules foundation. NOT APPLIED.
-- Platon must approve this exact file separately before live use.
-- Additive only: no table/column is dropped and old stock keeps working.
-- Department locks are RESTRICTIVE policies that only bite when
-- workspaces.stock_ui_version='new'. With 'old', behaviour is unchanged;
-- turning the switch back to 'old' is therefore the downgrade.
-- Prerequisites are checked first and the whole transaction aborts if the
-- live shape differs from the 2026-12-23 read-only live check.

begin;

do $guard$
declare
  v_missing text;
begin
  select string_agg(req, ', ' order by req) into v_missing
  from unnest(array[
    'public.workspaces','public.workspace_members','public.workspace_departments',
    'public.workspace_storages','public.stock_items','public.stock_item_storage_pars',
    'public.stock_item_location_balances','public.stock_movements','public.stock_orders',
    'public.stock_order_items','public.stock_order_invoices',
    'public.stock_order_invoice_files','public.stock_order_invoice_lines'
  ]) req
  where to_regclass(req) is null;
  if v_missing is not null then
    raise exception 'stock_rules_foundation: missing tables %, aborting', v_missing;
  end if;

  select string_agg(table_name||'.'||column_name, ', ' order by 1) into v_missing
  from (values
    ('workspaces','stock_ui_version'),('workspace_members','auth_user_id'),
    ('workspace_members','role'),('workspace_members','disabled_at'),
    ('workspace_members','account_deleted_at'),('workspace_storages','department_id'),
    ('stock_item_storage_pars','workspace_storage_id'),
    ('stock_item_location_balances','workspace_storage_id'),
    ('stock_movements','source_workspace_storage_id'),
    ('stock_movements','destination_workspace_storage_id'),
    ('stock_orders','workspace_id'),('stock_order_items','order_id'),
    ('stock_order_invoices','order_id'),('stock_order_invoice_files','invoice_id'),
    ('stock_order_invoice_lines','invoice_id')
  ) req(table_name,column_name)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema='public' and c.table_name=req.table_name
      and c.column_name=req.column_name);
  if v_missing is not null then
    raise exception 'stock_rules_foundation: missing columns %, aborting', v_missing;
  end if;

  if to_regprocedure('public.has_workspace_permission(uuid,text,integer)') is null
     or to_regprocedure('public.can_manage_workspace_stock(uuid)') is null
     or to_regprocedure('public.is_workspace_member(uuid)') is null then
    raise exception 'stock_rules_foundation: permission helper missing, aborting';
  end if;
end
$guard$;

-- Storage position and targets. Existing pars stay; target_kind only names
-- what the par means: fill target in front, order target at the back.
alter table public.workspace_storages
  add column if not exists stock_position text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='workspace_storages_stock_position_chk'
    and conrelid='public.workspace_storages'::regclass) then
    alter table public.workspace_storages add constraint workspace_storages_stock_position_chk
      check (stock_position is null or stock_position in ('service','back'));
  end if;
end $$;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public'
    and table_name='workspace_storages' and column_name='is_supply') then
    update public.workspace_storages set stock_position='back'
      where stock_position is null and is_supply;
  end if;
end $$;

alter table public.stock_item_storage_pars
  add column if not exists target_kind text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='stock_item_storage_pars_target_kind_chk'
    and conrelid='public.stock_item_storage_pars'::regclass) then
    alter table public.stock_item_storage_pars add constraint stock_item_storage_pars_target_kind_chk
      check (target_kind is null or target_kind in ('fill','order'));
  end if;
end $$;
update public.stock_item_storage_pars p set target_kind =
  case when s.stock_position='back' then 'order' else 'fill' end
from public.workspace_storages s
where s.id=p.workspace_storage_id and p.target_kind is null;

alter table public.stock_items
  add column if not exists expiry_alert_days integer;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='stock_items_expiry_alert_days_chk'
    and conrelid='public.stock_items'::regclass) then
    alter table public.stock_items add constraint stock_items_expiry_alert_days_chk
      check (expiry_alert_days is null or expiry_alert_days between 0 and 365);
  end if;
end $$;

alter table public.stock_orders
  add column if not exists destination_storage_id uuid
    references public.workspace_storages(id) on delete set null;
create index if not exists stock_orders_destination_storage_idx
  on public.stock_orders(destination_storage_id) where destination_storage_id is not null;

alter table public.stock_order_items
  add column if not exists expiry_date date;
alter table public.stock_order_invoice_lines
  add column if not exists stock_item_id uuid references public.stock_items(id) on delete set null,
  add column if not exists order_item_id uuid references public.stock_order_items(id) on delete set null,
  add column if not exists received_quantity numeric(12,3),
  add column if not exists expiry_date date;

-- Shared storage: one storage can serve many departments.
create table if not exists public.workspace_storage_departments (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workspace_storage_id uuid not null references public.workspace_storages(id) on delete cascade,
  department_id uuid not null references public.workspace_departments(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workspace_storage_id, department_id)
);
create index if not exists workspace_storage_departments_department_idx
  on public.workspace_storage_departments(workspace_id, department_id);
insert into public.workspace_storage_departments(workspace_id, workspace_storage_id, department_id)
select workspace_id, id, department_id from public.workspace_storages
where department_id is not null
on conflict do nothing;

-- One person can be in many departments. Owner grants manager access here.
create table if not exists public.workspace_member_departments (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workspace_member_id uuid not null references public.workspace_members(id) on delete cascade,
  department_id uuid not null references public.workspace_departments(id) on delete cascade,
  access_level integer not null default 1 check (access_level in (1,2)),
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_member_id, department_id)
);
create index if not exists workspace_member_departments_department_idx
  on public.workspace_member_departments(workspace_id, department_id);
-- Preserve today's manager reach on first apply; owner can then close
-- departments. Re-running never reopens a department the owner closed,
-- because existing rows conflict and a deleted row is only re-seeded if the
-- whole file is deliberately re-applied after approval.
insert into public.workspace_member_departments
  (workspace_id, workspace_member_id, department_id, access_level)
select wm.workspace_id, wm.id, d.id, 2
from public.workspace_members wm
join public.workspace_departments d on d.workspace_id=wm.workspace_id and d.active
where wm.role in ('manager','general_manager')
  and wm.disabled_at is null and wm.account_deleted_at is null
on conflict do nothing;

-- Explicit receiving right, e.g. chef / sous-chef, without price access.
create table if not exists public.stock_member_receiving_access (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workspace_member_id uuid not null references public.workspace_members(id) on delete cascade,
  active boolean not null default true,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_member_id)
);

-- Red pending discrepancy: movement passes, this stays until that exact
-- item/storage is counted or an authorised person resolves it.
create table if not exists public.stock_discrepancies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  stock_item_id uuid not null references public.stock_items(id) on delete cascade,
  workspace_storage_id uuid not null references public.workspace_storages(id) on delete cascade,
  kind text not null check (kind in ('transfer','breakage','count','receiving','other')),
  recorded_quantity numeric(12,3),
  physical_quantity numeric(12,3),
  difference_quantity numeric(12,3) not null,
  note text not null default '',
  status text not null default 'open' check (status in ('open','resolved')),
  movement_id uuid references public.stock_movements(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text not null default ''
);
create index if not exists stock_discrepancies_open_idx
  on public.stock_discrepancies(workspace_id, status, created_at desc);

-- Expiry batches: same item can expire on different dates. Receiver enters
-- the date; optional for every product, soft drinks included.
create table if not exists public.stock_expiry_batches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  stock_item_id uuid not null references public.stock_items(id) on delete cascade,
  workspace_storage_id uuid not null references public.workspace_storages(id) on delete restrict,
  quantity_received numeric(12,3) not null check (quantity_received > 0),
  quantity_remaining numeric(12,3) not null check (quantity_remaining >= 0),
  expiry_date date not null,
  order_id uuid references public.stock_orders(id) on delete set null,
  order_item_id uuid references public.stock_order_items(id) on delete set null,
  invoice_line_id uuid references public.stock_order_invoice_lines(id) on delete set null,
  received_by uuid references auth.users(id) on delete set null,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (quantity_remaining <= quantity_received)
);
create index if not exists stock_expiry_batches_due_idx
  on public.stock_expiry_batches(workspace_id, expiry_date)
  where quantity_remaining > 0;

create or replace function public.stock_ui_is_new(p_workspace_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (select 1 from public.workspaces w
    where w.id=p_workspace_id and w.stock_ui_version='new');
$$;

create or replace function public.is_workspace_owner(target_workspace_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (select 1 from public.workspace_members wm
    where wm.workspace_id=target_workspace_id and wm.auth_user_id=auth.uid()
      and wm.role='owner' and wm.disabled_at is null
      and wm.account_deleted_at is null);
$$;

create or replace function public.can_access_stock_department(
  p_workspace_id uuid, p_department_id uuid, p_min_level integer default 1)
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_workspace_owner(p_workspace_id) or exists (
    select 1 from public.workspace_member_departments md
    join public.workspace_members wm on wm.id=md.workspace_member_id
    join public.workspace_departments d on d.id=md.department_id
    where md.workspace_id=p_workspace_id and md.department_id=p_department_id
      and md.access_level >= greatest(1, least(2, p_min_level))
      and wm.auth_user_id=auth.uid() and wm.disabled_at is null
      and wm.account_deleted_at is null and d.active);
$$;

create or replace function public.can_access_stock_storage(
  p_workspace_id uuid, p_storage_id uuid, p_min_level integer default 1)
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_workspace_owner(p_workspace_id) or exists (
    select 1 from public.workspace_storage_departments sd
    where sd.workspace_id=p_workspace_id
      and sd.workspace_storage_id=p_storage_id
      and public.can_access_stock_department(p_workspace_id, sd.department_id, p_min_level));
$$;

-- Receiving: owner, manager with department access, stock-manage permission
-- with department access, or explicit receiving access (chef/sous-chef)
-- with department access. Explicit receiving alone never grants prices.
create or replace function public.can_receive_stock(
  p_workspace_id uuid, p_storage_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_workspace_owner(p_workspace_id) or (
    public.can_access_stock_storage(p_workspace_id, p_storage_id, 1)
    and (
      public.has_workspace_permission(p_workspace_id, 'stock', 2)
      or exists (
        select 1 from public.stock_member_receiving_access ra
        join public.workspace_members wm on wm.id=ra.workspace_member_id
        where ra.workspace_id=p_workspace_id and ra.active
          and wm.auth_user_id=auth.uid() and wm.disabled_at is null
          and wm.account_deleted_at is null)
    ));
$$;

create or replace function public.can_view_stock_prices(
  p_workspace_id uuid, p_storage_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_workspace_owner(p_workspace_id) or (
    public.can_access_stock_storage(p_workspace_id, p_storage_id, 2)
    and public.has_workspace_permission(p_workspace_id, 'stock', 2));
$$;

revoke all on function public.stock_ui_is_new(uuid) from public, anon;
revoke all on function public.is_workspace_owner(uuid) from public, anon;
revoke all on function public.can_access_stock_department(uuid,uuid,integer) from public, anon;
revoke all on function public.can_access_stock_storage(uuid,uuid,integer) from public, anon;
revoke all on function public.can_receive_stock(uuid,uuid) from public, anon;
revoke all on function public.can_view_stock_prices(uuid,uuid) from public, anon;
grant execute on function public.stock_ui_is_new(uuid) to authenticated;
grant execute on function public.is_workspace_owner(uuid) to authenticated;
grant execute on function public.can_access_stock_department(uuid,uuid,integer) to authenticated;
grant execute on function public.can_access_stock_storage(uuid,uuid,integer) to authenticated;
grant execute on function public.can_receive_stock(uuid,uuid) to authenticated;
grant execute on function public.can_view_stock_prices(uuid,uuid) to authenticated;

-- RLS for the new tables.
alter table public.workspace_storage_departments enable row level security;
alter table public.workspace_member_departments enable row level security;
alter table public.stock_member_receiving_access enable row level security;
alter table public.stock_discrepancies enable row level security;
alter table public.stock_expiry_batches enable row level security;
revoke all on public.workspace_storage_departments, public.workspace_member_departments,
  public.stock_member_receiving_access, public.stock_discrepancies,
  public.stock_expiry_batches from public, anon;
grant select, insert, update, delete on public.workspace_storage_departments,
  public.workspace_member_departments, public.stock_member_receiving_access,
  public.stock_discrepancies, public.stock_expiry_batches to authenticated;

drop policy if exists storage_departments_select on public.workspace_storage_departments;
create policy storage_departments_select on public.workspace_storage_departments
  for select to authenticated using (
    public.is_workspace_owner(workspace_id)
    or public.can_access_stock_department(workspace_id, department_id, 1));
drop policy if exists storage_departments_write_owner on public.workspace_storage_departments;
create policy storage_departments_write_owner on public.workspace_storage_departments
  for all to authenticated using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

drop policy if exists member_departments_select on public.workspace_member_departments;
create policy member_departments_select on public.workspace_member_departments
  for select to authenticated using (
    public.is_workspace_owner(workspace_id)
    or exists (select 1 from public.workspace_members wm
      where wm.id=workspace_member_id and wm.auth_user_id=auth.uid()));
drop policy if exists member_departments_write_owner on public.workspace_member_departments;
create policy member_departments_write_owner on public.workspace_member_departments
  for all to authenticated using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

drop policy if exists receiving_access_select on public.stock_member_receiving_access;
create policy receiving_access_select on public.stock_member_receiving_access
  for select to authenticated using (
    public.is_workspace_owner(workspace_id)
    or exists (select 1 from public.workspace_members wm
      where wm.id=workspace_member_id and wm.auth_user_id=auth.uid()));
drop policy if exists receiving_access_write_owner on public.stock_member_receiving_access;
create policy receiving_access_write_owner on public.stock_member_receiving_access
  for all to authenticated using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

drop policy if exists stock_discrepancies_select on public.stock_discrepancies;
create policy stock_discrepancies_select on public.stock_discrepancies
  for select to authenticated using (
    public.can_access_stock_storage(workspace_id, workspace_storage_id, 1));
drop policy if exists stock_discrepancies_insert on public.stock_discrepancies;
create policy stock_discrepancies_insert on public.stock_discrepancies
  for insert to authenticated with check (
    public.can_access_stock_storage(workspace_id, workspace_storage_id, 1));
drop policy if exists stock_discrepancies_update on public.stock_discrepancies;
create policy stock_discrepancies_update on public.stock_discrepancies
  for update to authenticated using (
    public.can_access_stock_storage(workspace_id, workspace_storage_id, 2))
  with check (public.can_access_stock_storage(workspace_id, workspace_storage_id, 2));

drop policy if exists stock_expiry_batches_select on public.stock_expiry_batches;
create policy stock_expiry_batches_select on public.stock_expiry_batches
  for select to authenticated using (
    public.can_access_stock_storage(workspace_id, workspace_storage_id, 1));
drop policy if exists stock_expiry_batches_insert on public.stock_expiry_batches;
create policy stock_expiry_batches_insert on public.stock_expiry_batches
  for insert to authenticated with check (
    public.can_receive_stock(workspace_id, workspace_storage_id));
drop policy if exists stock_expiry_batches_update on public.stock_expiry_batches;
create policy stock_expiry_batches_update on public.stock_expiry_batches
  for update to authenticated using (
    public.can_receive_stock(workspace_id, workspace_storage_id))
  with check (public.can_receive_stock(workspace_id, workspace_storage_id));

-- RESTRICTIVE department locks on existing tables, active only in new UI.
-- Permissive old policies still decide the base right; these only subtract.
drop policy if exists stock_new_department_lock on public.workspace_storages;
create policy stock_new_department_lock on public.workspace_storages
  as restrictive for select to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or public.can_access_stock_storage(workspace_id, id, 1));

drop policy if exists stock_new_department_lock on public.stock_item_location_balances;
create policy stock_new_department_lock on public.stock_item_location_balances
  as restrictive for select to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or public.can_access_stock_storage(workspace_id, workspace_storage_id, 1));

drop policy if exists stock_new_department_lock on public.stock_item_storage_pars;
create policy stock_new_department_lock on public.stock_item_storage_pars
  as restrictive for all to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or public.can_access_stock_storage(workspace_id, workspace_storage_id, 1))
  with check (
    not public.stock_ui_is_new(workspace_id)
    or public.can_access_stock_storage(workspace_id, workspace_storage_id, 2));

drop policy if exists stock_new_department_lock on public.stock_movements;
create policy stock_new_department_lock on public.stock_movements
  as restrictive for select to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or public.is_workspace_owner(workspace_id)
    or (source_workspace_storage_id is not null
        and public.can_access_stock_storage(workspace_id, source_workspace_storage_id, 1))
    or (destination_workspace_storage_id is not null
        and public.can_access_stock_storage(workspace_id, destination_workspace_storage_id, 1)));

drop policy if exists stock_new_department_lock on public.stock_orders;
create policy stock_new_department_lock on public.stock_orders
  as restrictive for all to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or public.is_workspace_owner(workspace_id)
    or (destination_storage_id is not null
        and public.can_access_stock_storage(workspace_id, destination_storage_id, 1)))
  with check (
    not public.stock_ui_is_new(workspace_id)
    or public.is_workspace_owner(workspace_id)
    or (destination_storage_id is not null
        and public.can_access_stock_storage(workspace_id, destination_storage_id, 2)));

drop policy if exists stock_new_department_lock on public.stock_order_items;
create policy stock_new_department_lock on public.stock_order_items
  as restrictive for all to authenticated using (
    exists (select 1 from public.stock_orders o where o.id=order_id and (
      not public.stock_ui_is_new(o.workspace_id)
      or public.is_workspace_owner(o.workspace_id)
      or (o.destination_storage_id is not null
          and public.can_access_stock_storage(o.workspace_id, o.destination_storage_id, 1)))))
  with check (
    exists (select 1 from public.stock_orders o where o.id=order_id and (
      not public.stock_ui_is_new(o.workspace_id)
      or public.is_workspace_owner(o.workspace_id)
      or (o.destination_storage_id is not null
          and public.can_access_stock_storage(o.workspace_id, o.destination_storage_id, 2)))));

-- Invoices carry prices: in new UI only price viewers for that destination.
drop policy if exists stock_new_invoice_lock on public.stock_order_invoices;
create policy stock_new_invoice_lock on public.stock_order_invoices
  as restrictive for all to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or exists (select 1 from public.stock_orders o where o.id=order_id
      and o.destination_storage_id is not null
      and public.can_view_stock_prices(o.workspace_id, o.destination_storage_id)))
  with check (
    not public.stock_ui_is_new(workspace_id)
    or public.can_receive_stock((select o.workspace_id from public.stock_orders o where o.id=order_id),
      (select o.destination_storage_id from public.stock_orders o where o.id=order_id)));

drop policy if exists stock_new_invoice_lock on public.stock_order_invoice_files;
create policy stock_new_invoice_lock on public.stock_order_invoice_files
  as restrictive for all to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or exists (select 1 from public.stock_order_invoices i
      join public.stock_orders o on o.id=i.order_id
      where i.id=invoice_id and o.destination_storage_id is not null
        and public.can_view_stock_prices(o.workspace_id, o.destination_storage_id)))
  with check (
    not public.stock_ui_is_new(workspace_id)
    or exists (select 1 from public.stock_order_invoices i
      join public.stock_orders o on o.id=i.order_id
      where i.id=invoice_id
        and public.can_receive_stock(o.workspace_id, o.destination_storage_id)));

drop policy if exists stock_new_invoice_lock on public.stock_order_invoice_lines;
create policy stock_new_invoice_lock on public.stock_order_invoice_lines
  as restrictive for all to authenticated using (
    not public.stock_ui_is_new(workspace_id)
    or exists (select 1 from public.stock_order_invoices i
      join public.stock_orders o on o.id=i.order_id
      where i.id=invoice_id and o.destination_storage_id is not null
        and public.can_view_stock_prices(o.workspace_id, o.destination_storage_id)))
  with check (
    not public.stock_ui_is_new(workspace_id)
    or exists (select 1 from public.stock_order_invoices i
      join public.stock_orders o on o.id=i.order_id
      where i.id=invoice_id
        and public.can_receive_stock(o.workspace_id, o.destination_storage_id)));

-- Explicit receivers (chef/sous-chef) can attach the invoice photo and
-- receiving lines in new UI. Restrictive price lock above still stops them
-- reading prices back; they work from quantities on the order.
drop policy if exists stock_receiving_invoice_insert on public.stock_order_invoices;
create policy stock_receiving_invoice_insert on public.stock_order_invoices
  for insert to authenticated with check (
    public.stock_ui_is_new(workspace_id)
    and exists (select 1 from public.stock_orders o where o.id=order_id
      and public.can_receive_stock(o.workspace_id, o.destination_storage_id)));
drop policy if exists stock_receiving_invoice_files_insert on public.stock_order_invoice_files;
create policy stock_receiving_invoice_files_insert on public.stock_order_invoice_files
  for insert to authenticated with check (
    public.stock_ui_is_new(workspace_id)
    and exists (select 1 from public.stock_order_invoices i
      join public.stock_orders o on o.id=i.order_id where i.id=invoice_id
        and public.can_receive_stock(o.workspace_id, o.destination_storage_id)));
drop policy if exists stock_receiving_invoice_lines_insert on public.stock_order_invoice_lines;
create policy stock_receiving_invoice_lines_insert on public.stock_order_invoice_lines
  for insert to authenticated with check (
    public.stock_ui_is_new(workspace_id)
    and exists (select 1 from public.stock_order_invoices i
      join public.stock_orders o on o.id=i.order_id where i.id=invoice_id
        and public.can_receive_stock(o.workspace_id, o.destination_storage_id)));

commit;

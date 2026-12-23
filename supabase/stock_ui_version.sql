-- Stock old/new switch, per workspace. NOT APPLIED.
-- Additive only: one column defaulting to 'old' plus two functions.
-- The old stock screens keep working on this schema unchanged, so
-- turning the switch back to 'old' is the downgrade. Nothing is deleted.
-- Apply only after Platon approves this file separately.

begin;

do $$
begin
  if to_regclass('public.workspaces') is null then
    raise exception 'stock_ui_version: public.workspaces missing, aborting';
  end if;
  if to_regclass('public.workspace_members') is null then
    raise exception 'stock_ui_version: public.workspace_members missing, aborting';
  end if;
end $$;

alter table public.workspaces
  add column if not exists stock_ui_version text not null default 'old';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workspaces_stock_ui_version_check'
      and conrelid = 'public.workspaces'::regclass
  ) then
    alter table public.workspaces
      add constraint workspaces_stock_ui_version_check
      check (stock_ui_version in ('old', 'new'));
  end if;
end $$;

create or replace function public.get_workspace_stock_ui_version(p_workspace_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (
      select 1
      from public.workspace_members wm
      join public.workspaces w on w.id = wm.workspace_id
      where wm.workspace_id = p_workspace_id
        and wm.auth_user_id = auth.uid()
        and wm.disabled_at is null
        and wm.account_deleted_at is null
        and w.stock_ui_version = 'new'
    ) then 'new'
    else 'old'
  end;
$$;

create or replace function public.set_workspace_stock_ui_version(
  p_workspace_id uuid,
  p_version text
)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_version text := case when p_version = 'new' then 'new' else 'old' end;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.auth_user_id = auth.uid()
      and wm.role = 'owner'
      and wm.disabled_at is null
      and wm.account_deleted_at is null
  ) then
    raise exception 'only the owner can change the stock version'
      using errcode = '42501';
  end if;

  update public.workspaces
     set stock_ui_version = v_version
   where id = p_workspace_id;

  if not found then
    raise exception 'workspace not found' using errcode = 'P0002';
  end if;
  return v_version;
end;
$$;

revoke all on function public.get_workspace_stock_ui_version(uuid) from public, anon;
revoke all on function public.set_workspace_stock_ui_version(uuid, text) from public, anon;
grant execute on function public.get_workspace_stock_ui_version(uuid) to authenticated;
grant execute on function public.set_workspace_stock_ui_version(uuid, text) to authenticated;

commit;

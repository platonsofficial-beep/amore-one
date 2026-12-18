-- =============================================================================
-- Package D — Sync repo SQL with live member-access behaviour
-- (PREPARATION ONLY, Platon approves before applying)
-- =============================================================================
-- Live DB verified 2026-12-18: set_employee_access EXISTS and sets
-- workspace_members.disabled_at; remove_employee_from_venue EXISTS;
-- accept_workspace_invite EXISTS with an email-match check (newer than the
-- repo version in member_display_name.sql, which is bearer-token-only).
-- None of these definitions were in the repo, so the DB could not be
-- rebuilt from source. This file captures them.
--
-- IMPORTANT — VERIFY BEFORE APPLYING: dump the LIVE definitions first
-- (select pg_get_functiondef(oid) from pg_proc where proname in
-- ('is_workspace_member','can_manage_workspace_stock',
--  'can_manage_workspace_reservations','set_employee_access',
--  'remove_employee_from_venue','accept_workspace_invite')) and diff.
-- If live already matches, applying this file is a no-op-equivalent.
-- LIVE VERIFIED 2026-12-18: live is_workspace_member ALREADY checks
-- disabled_at IS NULL AND account_deleted_at IS NULL, using column
-- auth_user_id. The helpers below now match live exactly (auth_user_id +
-- both null checks), so that section is a no-op-equivalent sync.
--
-- !!! DISCREPANCY TO RESOLVE BEFORE APPLYING !!!
-- Live workspace_members columns (verified): id, workspace_id,
-- auth_user_id, employee_id, display_name, email, role, created_at,
-- last_seen_at, avatar_path, avatar_updated_at, account_deleted_at,
-- disabled_at. There is NO user_id column in that list. Yet an earlier
-- dump of live accept_workspace_invite showed an insert into
-- (workspace_id, user_id, employee_id, role). If user_id does not exist
-- (and is not a generated/alias column), the live function FAILS at
-- runtime on every new-member invite accept — PL/pgSQL does not validate
-- column names at creation. Verify with:
--   select column_name, is_generated from information_schema.columns
--   where table_schema='public' and table_name='workspace_members';
--   select pg_get_functiondef(oid) from pg_proc
--   where proname='accept_workspace_invite';
-- This repo version deliberately uses auth_user_id (the verified live
-- column). Do not apply until the discrepancy is confirmed either way.
--
-- DEPLOY ORDER: no client change needed (client already calls these RPCs
-- and handles missing-RPC fallbacks). Apply any time after verification.
-- Re-running: idempotent. Rollback: restore dumped live definitions.
-- =============================================================================

begin;

alter table public.workspace_members
  add column if not exists disabled_at timestamptz;
alter table public.workspace_members
  add column if not exists account_deleted_at timestamptz;

-- Membership helpers: match LIVE exactly — disabled or deleted-account
-- member is not a member (verified 2026-12-18).
create or replace function public.is_workspace_member(target_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace_id
      and wm.auth_user_id = auth.uid()
      and wm.disabled_at is null
      and wm.account_deleted_at is null
  );
$$;

create or replace function public.can_manage_workspace_stock(target_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace_id
      and wm.auth_user_id = auth.uid()
      and wm.disabled_at is null
      and wm.account_deleted_at is null
      and wm.role in ('owner', 'general_manager', 'manager')
  );
$$;

create or replace function public.can_manage_workspace_reservations(target_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace_id
      and wm.auth_user_id = auth.uid()
      and wm.disabled_at is null
      and wm.account_deleted_at is null
      and wm.role in ('owner', 'general_manager', 'manager', 'host')
  );
$$;

revoke all on function public.is_workspace_member(uuid) from public, anon;
revoke all on function public.can_manage_workspace_stock(uuid) from public, anon;
revoke all on function public.can_manage_workspace_reservations(uuid) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.can_manage_workspace_stock(uuid) to authenticated;
grant execute on function public.can_manage_workspace_reservations(uuid) to authenticated;

-- Disable/enable an employee: flips the employee row AND the linked
-- membership's disabled_at, so API access really stops/starts.
create or replace function public.set_employee_access(p_employee_id uuid, p_enabled boolean)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_employee public.employees%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  select * into v_employee from public.employees where id = p_employee_id for update;
  if v_employee.id is null then
    raise exception 'Employee not found.';
  end if;
  if not public.can_manage_workspace_stock(v_employee.workspace_id) then
    raise exception 'You do not have permission to manage this person.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = v_employee.workspace_id
      and wm.employee_id = p_employee_id
      and wm.role = 'owner'
  ) and not p_enabled then
    raise exception 'The venue owner cannot be disabled.';
  end if;

  update public.employees
  set active = p_enabled,
      status = case when p_enabled then 'Working' else 'Disabled' end
  where id = p_employee_id;

  update public.workspace_members
  set disabled_at = case when p_enabled then null else now() end
  where workspace_id = v_employee.workspace_id
    and employee_id = p_employee_id;

  return json_build_object('enabled', p_enabled, 'serverEnforced', true);
end;
$$;
revoke all on function public.set_employee_access(uuid, boolean) from public, anon;
grant execute on function public.set_employee_access(uuid, boolean) to authenticated;

-- Remove an employee: delete the employee row, disable + unlink the
-- membership (keeps the auth account and history, revokes venue access).
create or replace function public.remove_employee_from_venue(p_employee_id uuid)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_employee public.employees%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  select * into v_employee from public.employees where id = p_employee_id for update;
  if v_employee.id is null then
    raise exception 'Employee not found.';
  end if;
  if not public.can_manage_workspace_stock(v_employee.workspace_id) then
    raise exception 'You do not have permission to delete team members.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = v_employee.workspace_id
      and wm.employee_id = p_employee_id
      and wm.role = 'owner'
  ) then
    raise exception 'The venue owner cannot be deleted.';
  end if;

  update public.workspace_members
  set disabled_at = now(), employee_id = null
  where workspace_id = v_employee.workspace_id
    and employee_id = p_employee_id;

  update public.workspace_invites
  set revoked_at = now()
  where workspace_id = v_employee.workspace_id
    and employee_id = p_employee_id
    and accepted_at is null and revoked_at is null;

  delete from public.employees where id = p_employee_id;

  return json_build_object('removed', true);
end;
$$;
revoke all on function public.remove_employee_from_venue(uuid) from public, anon;
grant execute on function public.remove_employee_from_venue(uuid) to authenticated;

-- Accept invite: token AND email must match the signed-in account
-- (live behaviour; supersedes the bearer-only repo version).
create or replace function public.accept_workspace_invite(p_token text)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.workspace_invites%rowtype;
  v_member public.workspace_members%rowtype;
  v_email text;
  v_display_name text;
  v_role text;
begin
  if v_uid is null then
    raise exception 'Authentication required to accept an invite.';
  end if;

  select * into v_invite
  from public.workspace_invites
  where token = trim(p_token)
  for update;

  if v_invite.id is null then raise exception 'Invite not found.'; end if;
  if v_invite.revoked_at is not null then raise exception 'Invite has been revoked.'; end if;
  if v_invite.expires_at < now() then raise exception 'Invite has expired.'; end if;

  select coalesce(u.email::text, ''),
         coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
                  nullif(trim(u.raw_user_meta_data->>'name'), ''), '')
  into v_email, v_display_name
  from auth.users u where u.id = v_uid;

  -- Email binding: an invite addressed to someone else cannot be claimed,
  -- even with the token. (Invites with no email keep token-only behaviour
  -- for the copy-link flow; managers should always set an email.)
  if coalesce(trim(v_invite.email), '') <> ''
     and lower(trim(v_invite.email)) <> lower(trim(v_email)) then
    raise exception 'This invite was sent to a different email address.'
      using errcode = '42501';
  end if;

  if v_invite.accepted_at is not null then
    select * into v_member from public.workspace_members wm
    where wm.workspace_id = v_invite.workspace_id and wm.auth_user_id = v_uid
    limit 1;
    if v_member.id is not null then return row_to_json(v_member); end if;
    raise exception 'Invite has already been accepted.';
  end if;

  v_role := case
    when v_invite.role in ('owner', 'general_manager', 'manager', 'host', 'staff')
      then v_invite.role else 'staff' end;

  select * into v_member from public.workspace_members wm
  where wm.workspace_id = v_invite.workspace_id and wm.auth_user_id = v_uid
  limit 1 for update;

  if v_member.id is not null then
    update public.workspace_members
    set employee_id = v_invite.employee_id,
        email = coalesce(nullif(trim(v_email), ''), email),
        display_name = coalesce(nullif(trim(v_display_name), ''), display_name),
        role = case when role in ('owner', 'general_manager') then role else v_role end,
        disabled_at = null,
        last_seen_at = now()
    where id = v_member.id
    returning * into v_member;
  else
    insert into public.workspace_members
      (workspace_id, auth_user_id, employee_id, display_name, email, role, last_seen_at)
    values
      (v_invite.workspace_id, v_uid, v_invite.employee_id,
       v_display_name, v_email, v_role, now())
    returning * into v_member;
  end if;

  update public.workspace_invites
  set accepted_at = now(), accepted_by = v_uid
  where id = v_invite.id;

  return row_to_json(v_member);
end;
$$;
revoke all on function public.accept_workspace_invite(text) from public, anon;
grant execute on function public.accept_workspace_invite(text) to authenticated;

commit;

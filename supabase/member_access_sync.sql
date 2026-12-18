-- =============================================================================
-- Package D — Sync repo SQL with live member-access behaviour
-- (REPO SYNC ONLY — do not apply blind; Platon approves, live diff first)
-- =============================================================================
-- !!! WARNING — CUSTOM PERMISSIONS !!!
-- Live authorisation is per-member: has_workspace_permission(workspace,
-- module, min_level) with custom rows in workspace_member_permissions
-- overriding role presets (owner/GM always true; manager preset 2;
-- host/staff preset 1; e.g. can_manage_workspace_reservations =
-- has_workspace_permission(ws,'reservations',2), verified 2026-12-18).
-- An earlier draft of this file REDEFINED can_manage_workspace_stock /
-- can_manage_workspace_reservations as plain role lists. Applying that
-- would have silently broken every custom permission in the app. Those
-- redefinitions have been REMOVED. Never re-add role-based versions of
-- can_manage_* / has_workspace_permission to this (or any) file; the
-- live definitions are the source of truth and must be dumped, not
-- reinvented. can_manage_workspace_stock's live definition is still
-- UNVERIFIED (likely has_workspace_permission(ws,'stock',2) by
-- analogy — do not assume); it is only CALLED below, never defined.
--
-- What this file is: a repo record of live behaviour that was missing
-- from source, so the DB can be rebuilt/audited:
--   * workspace_members.disabled_at / account_deleted_at columns
--   * is_workspace_member — matches live exactly (auth_user_id +
--     disabled_at/account_deleted_at null checks, verified 2026-12-18)
--   * set_employee_access / remove_employee_from_venue — exist live
--   * accept_workspace_invite — email-bound version ALREADY LIVE
--     (applied 2026-12-18); body below matches it, using auth_user_id.
-- Applying it after a clean live diff is a no-op-equivalent. Applying
-- it WITHOUT the diff could overwrite newer live logic in any of these
-- functions. That is the whole risk of this file; the diff is not
-- optional.
--
-- PRE-APPLY VERIFICATION (parent runs live, read-only) — dump and diff
-- every definition this file touches, plus the helpers it must not:
--   select proname, pg_get_function_identity_arguments(oid) as args,
--          prosecdef
--   from pg_proc where pronamespace='public'::regnamespace
--     and proname in ('is_workspace_member',
--                     'has_workspace_permission',
--                     'can_manage_workspace_stock',
--                     'can_manage_workspace_reservations',
--                     'set_employee_access',
--                     'remove_employee_from_venue',
--                     'accept_workspace_invite');
--   select pg_get_functiondef(oid) from pg_proc
--   where pronamespace='public'::regnamespace
--     and proname in ('is_workspace_member',
--                     'has_workspace_permission',
--                     'can_manage_workspace_stock',
--                     'can_manage_workspace_reservations',
--                     'set_employee_access',
--                     'remove_employee_from_venue',
--                     'accept_workspace_invite');
--   -- Columns (expect auth_user_id, disabled_at, account_deleted_at;
--   -- an earlier live accept_workspace_invite dump reportedly inserted
--   -- into a user_id column that is not in the verified column list —
--   -- confirm the live insert target before trusting either version;
--   -- PL/pgSQL does not validate column names at creation, so a wrong
--   -- column only fails at invite-accept time):
--   select column_name, data_type, is_generated
--   from information_schema.columns
--   where table_schema='public'
--     and table_name in ('workspace_members','workspace_invites',
--                        'employees')
--   order by table_name, ordinal_position;
-- If any live body differs from below, LIVE WINS: update this file to
-- match live, do not apply this file over live.
--
-- Known residuals in the synced bodies (match live; fix separately,
-- with Platon's approval, not by editing this sync silently):
--   * set_employee_access / remove_employee_from_venue gate on
--     can_manage_workspace_stock. If that helper is stock-permission
--     based, team management is effectively gated by the stock module.
--     Confirm from the dump above; a 'team'-module gate would be a
--     deliberate behaviour change, not a sync.
--   * accept_workspace_invite: invites with NO email set remain
--     token-only (copy-link flow). Managers should always set email.
--   * Re-accepting an already-accepted invite returns the member row
--     without clearing disabled_at (update branch does clear it).
--
-- DEPLOY ORDER: no client change. Apply only after the diff above.
-- Re-running: idempotent. Missing prerequisite tables abort the whole
-- file (fail-closed) instead of half-applying.
-- Rollback: restore the dumped live definitions.
-- =============================================================================

begin;

do $guard$
begin
  if to_regclass('public.workspace_members') is null
     or to_regclass('public.employees') is null
     or to_regclass('public.workspace_invites') is null then
    raise exception 'member_access_sync: prerequisite table missing '
      '(workspace_members/employees/workspace_invites), aborting.';
  end if;
end
$guard$;

alter table public.workspace_members
  add column if not exists disabled_at timestamptz;
alter table public.workspace_members
  add column if not exists account_deleted_at timestamptz;

-- is_workspace_member: matches LIVE exactly — disabled or
-- deleted-account member is not a member (verified 2026-12-18).
-- can_manage_workspace_stock / can_manage_workspace_reservations are
-- deliberately NOT defined here (see header warning).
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

revoke all on function public.is_workspace_member(uuid) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated;

-- Disable/enable an employee: flips the employee row AND the linked
-- membership's disabled_at, so API access really stops/starts.
-- GATE NOTE: authorised via can_manage_workspace_stock (live helper,
-- definition NOT in this file — see header). If the live dump shows a
-- different gate (e.g. has_workspace_permission(ws,'team',2)), update
-- this body to match live before applying; do not guess.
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
-- Same can_manage_workspace_stock gate note as set_employee_access.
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

-- Accept invite: token AND email must match the signed-in account.
-- This email-bound version is ALREADY LIVE (applied 2026-12-18);
-- re-applying the identical body is a no-op. Supersedes the
-- bearer-only repo version in member_display_name.sql.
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

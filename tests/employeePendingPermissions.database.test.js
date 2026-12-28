// Executes the pending-access SQL against real PostgreSQL (PGlite):
// owner sets access before any account exists, and linking a membership
// (invite accepted) applies it and clears the pending rows.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const sql = readFileSync(
  new URL('../supabase/employee_pending_permissions.sql', import.meta.url),
  'utf8',
)
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const workspace = id(100)
const ownerUser = id(1)
const staffUser = id(2)
const employee = id(11)
let db

async function asUser(userId) {
  await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${userId}';`)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    create table public.workspaces (id uuid primary key);
    create table public.employees (
      id uuid primary key,
      workspace_id uuid not null references public.workspaces(id) on delete cascade
    );
    create table public.workspace_members (
      id uuid primary key default gen_random_uuid(),
      workspace_id uuid not null references public.workspaces(id) on delete cascade,
      auth_user_id uuid not null,
      employee_id uuid null references public.employees(id) on delete set null,
      role text not null default 'staff',
      disabled_at timestamptz null,
      account_deleted_at timestamptz null,
      unique (workspace_id, auth_user_id)
    );
    create table public.workspace_member_permissions (
      workspace_id uuid not null,
      member_id uuid not null references public.workspace_members(id) on delete cascade,
      module text not null,
      level integer not null default 0,
      updated_by uuid null,
      updated_at timestamptz not null default now(),
      primary key (workspace_id, member_id, module)
    );
    create function public.is_workspace_owner(target_workspace_id uuid)
    returns boolean language sql stable security definer set search_path = public as $$
      select exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = target_workspace_id
          and wm.auth_user_id = auth.uid()
          and wm.role = 'owner'
          and wm.disabled_at is null
          and wm.account_deleted_at is null
      );
    $$;
    grant execute on function public.is_workspace_owner(uuid) to authenticated;
    insert into public.workspaces values ('${workspace}');
    insert into public.employees values ('${employee}', '${workspace}');
    insert into public.workspace_members (workspace_id, auth_user_id, role)
      values ('${workspace}', '${ownerUser}', 'owner'),
             ('${workspace}', '${staffUser}', 'staff');
  `)
  await db.exec(sql)
  // Re-running must be safe.
  await db.exec(sql)
}, 30000)

beforeEach(async () => db.exec('begin'))
afterEach(async () => db.exec('rollback; reset role'))
afterAll(async () => db?.close())

describe('employee pending permissions', () => {
  it('lets the owner store access before invite and applies it on link', async () => {
    await asUser(ownerUser)
    await db.query(
      `insert into public.employee_pending_permissions
         (workspace_id, employee_id, module, level, updated_by)
       values ($1, $2, 'stock', 2, $3), ($1, $2, 'reservations', 0, $3)`,
      [workspace, employee, ownerUser],
    )

    // Invite accepted: membership created already linked to the employee.
    await db.exec('reset role')
    const member = (await db.query(
      `insert into public.workspace_members (workspace_id, auth_user_id, employee_id, role)
       values ($1, $2, $3, 'staff') returning id`,
      [workspace, id(3), employee],
    )).rows[0]

    const applied = (await db.query(
      `select module, level from public.workspace_member_permissions
       where member_id = $1 order by module`,
      [member.id],
    )).rows
    expect(applied).toEqual([
      { module: 'reservations', level: 0 },
      { module: 'stock', level: 2 },
    ])
    const pending = (await db.query(
      'select count(*)::int as n from public.employee_pending_permissions',
    )).rows[0]
    expect(pending.n).toBe(0)
  })

  it('applies pending access when an existing membership is linked later', async () => {
    await db.exec(
      `insert into public.employee_pending_permissions
         (workspace_id, employee_id, module, level)
       values ('${workspace}', '${employee}', 'tasks', 1)`,
    )
    const member = (await db.query(
      `insert into public.workspace_members (workspace_id, auth_user_id, role)
       values ($1, $2, 'staff') returning id`,
      [workspace, id(4)],
    )).rows[0]
    await db.query(
      'update public.workspace_members set employee_id = $1 where id = $2',
      [employee, member.id],
    )
    const applied = (await db.query(
      `select module, level from public.workspace_member_permissions where member_id = $1`,
      [member.id],
    )).rows
    expect(applied).toEqual([{ module: 'tasks', level: 1 }])
  })

  it('hides pending access from non-owners and blocks their writes', async () => {
    await db.exec(
      `insert into public.employee_pending_permissions
         (workspace_id, employee_id, module, level)
       values ('${workspace}', '${employee}', 'private_data', 2)`,
    )
    await asUser(staffUser)
    const seen = (await db.query(
      'select * from public.employee_pending_permissions',
    )).rows
    expect(seen).toHaveLength(0)
    await expect(db.query(
      `insert into public.employee_pending_permissions
         (workspace_id, employee_id, module, level)
       values ($1, $2, 'stock', 2)`,
      [workspace, employee],
    )).rejects.toMatchObject({ code: '42501' })
  })
})

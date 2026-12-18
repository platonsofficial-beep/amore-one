-- =============================================================================
-- Package E — Recurring tasks: no duplicates, no resurrection
-- (PREPARATION ONLY, Platon approves before applying)
-- =============================================================================
-- Problems:
--   1. Template generation deduped by title+department only and ran for
--      whoever opened Today/Operations. Two managers opening the board at
--      the same time both generated the same tasks; renaming a template
--      also re-generated it the same day.
--   2. Deleting today's generated task resurrected it on the next board
--      open, because nothing remembered the deletion.
--   3. operations_tasks.repeat_rule was saved but never read: a repeating
--      operations task never produced its next copy.
--
-- Fix (client ships first and works before this SQL; this file makes it
-- hold across devices and concurrent managers):
--   * tasks.template_id links a generated task to its template. A partial
--     unique index on (template_id, due_date) makes concurrent generation
--     insert at most one row; the loser gets a unique-violation the client
--     treats as "already existed".
--   * public.task_template_skips is the deletion tombstone: deleting a
--     generated task records (workspace, template, due_date); generation
--     checks it and never resurrects that day's task. (Before this SQL the
--     client keeps the same tombstone in localStorage, per device.)
--   * operations_tasks.repeat_source_id links a spawned copy to the task
--     it repeats; unique (repeat_source_id, due_date) stops double-spawn
--     when a completion is retried. The client spawns the next copy when
--     a daily/weekly/monthly operations task is completed.
--
-- DEPLOY ORDER:
--   1. Deploy the Package E client (writes template_id / repeat_source_id
--      only when the columns exist, falls back cleanly before that).
--   2. Apply THIS file.
--   Re-running: idempotent.
--
-- Existing duplicates: the unique index is on the NEW template_id column,
-- which starts NULL, so legacy duplicate rows cannot block it. They stay
-- as they are; the optional cleanup query at the bottom lists them for a
-- manual decision. Nothing is deleted by this file.
--
-- Rollback:
--   drop table if exists public.task_template_skips;
--   drop index if exists public.tasks_template_due_unique;
--   alter table public.tasks drop column if exists template_id;
--   drop index if exists public.operations_tasks_repeat_source_unique;
--   alter table public.operations_tasks drop column if exists repeat_source_id;
-- =============================================================================

begin;

-- 1. Generated task -> template link -----------------------------------------
alter table public.tasks
  add column if not exists template_id bigint
  references public.task_templates(id) on delete set null;

create unique index if not exists tasks_template_due_unique
  on public.tasks (template_id, due_date)
  where template_id is not null;

-- 2. Deletion tombstone -------------------------------------------------------
create table if not exists public.task_template_skips (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  template_id bigint not null references public.task_templates(id) on delete cascade,
  due_date date not null,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, template_id, due_date)
);

alter table public.task_template_skips enable row level security;
grant select, insert, delete on table public.task_template_skips to authenticated;
revoke all on table public.task_template_skips from anon, public;

drop policy if exists task_template_skips_select_members on public.task_template_skips;
create policy task_template_skips_select_members
  on public.task_template_skips
  for select to authenticated
  using (public.is_workspace_member(workspace_id));

-- Only managers generate/delete template tasks, so only managers tombstone.
drop policy if exists task_template_skips_insert_managers on public.task_template_skips;
create policy task_template_skips_insert_managers
  on public.task_template_skips
  for insert to authenticated
  with check (public.can_manage_workspace_stock(workspace_id));

drop policy if exists task_template_skips_delete_managers on public.task_template_skips;
create policy task_template_skips_delete_managers
  on public.task_template_skips
  for delete to authenticated
  using (public.can_manage_workspace_stock(workspace_id));

-- 3. Operations repeat spawn link ---------------------------------------------
alter table public.operations_tasks
  add column if not exists repeat_source_id uuid
  references public.operations_tasks(id) on delete set null;

create unique index if not exists operations_tasks_repeat_source_unique
  on public.operations_tasks (repeat_source_id, due_date)
  where repeat_source_id is not null;

commit;

-- =============================================================================
-- Optional, manual: list legacy duplicate generated tasks (same title,
-- department and due date). Review before deleting anything by hand.
-- =============================================================================
-- select workspace_id, lower(btrim(title)) as title, department, due_date,
--        count(*) as copies, array_agg(id order by created_at) as task_ids
--   from public.tasks
--  group by workspace_id, lower(btrim(title)), department, due_date
-- having count(*) > 1
--  order by due_date desc;

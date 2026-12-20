-- =====================================================================
-- MANUAL EXECUTION ONLY — NOT APPLIED (v4, corrected 2026-12-20).
-- Run only after Platon approves. Project: ONE (Supabase
-- mndttehmvkgenylxvjzj). Platon's decision 2026-12-20: unknown
-- language = English until first app open
-- («Αγγλικά μέχρι να ανοίξει την εφαρμογή»).
--
-- Push notifications in the reader's language — REBUILT ON THE REAL
-- LIVE SCHEMA verified read-only 2026-12-20.
--
-- Why v2: v1 was built on the live producer *definitions*, but those
-- definitions reference a schema that does not exist live
-- (workspace_members.active, announcements.status/body,
-- chat_channels/chat_channel_members, tasks.assignee_id/due_at,
-- schedule week_start/week_end/published_by, schedule_shifts,
-- attendance user_id/clock_in/clock_out/unscheduled,
-- exceptions.work_date/status='open'). Its pre-check aborted safely
-- on workspace_members.active; nothing was applied. In other words
-- most notification producers are BROKEN today and have never sent:
-- announcement, chat, task, checklist, schedule,
-- online reservation (error swallowed inside the booking RPC),
-- clock-in reminders, hours digest, attendance exception and
-- unscheduled clock-out (both reference missing columns).
-- This file fixes the producers on the real columns AND localizes
-- them, so those notifications will START working when it runs.
-- English texts are the approved v1 texts; Greek likewise.
--
-- Real-schema facts used (verified live + client code):
--   * Active member = disabled_at/account_deleted_at
--     all null (verified live 2026-12-20; there is no
--     workspace_members.deleted_at or .active column).
--   * workspace_members.id / employee_id link a login to an
--     employees row (client membershipService/chatService select
--     them; attendance member_id FK -> workspace_members.id).
--     Pre-checks abort if id/employee_id are absent.
--   * member_id (chat author/participants, attendance entries and
--     exceptions) = workspace_members.id.
--   * assigned_to (tasks, checklist steps) and
--     published_shifts.employee_id = employees.id; the recipient
--     login is workspace_members.employee_id -> auth_user_id.
--   * Announcement audience: all/bar/service/kitchen/managers
--     (client matchesAnnouncementAudience; managers see all).
--   * Reservation source for public bookings: 'web'/'online';
--     staff-created rows are 'staff' and are not notified.
--
-- What it does, in one transaction:
--   1. Pre-checks on the REAL columns/triggers/functions; aborts
--      everything on any mismatch.
--   2. workspace_members.ui_locale + set_my_ui_locale (client already
--      calls it live and no-ops until this runs) +
--      notify_ui_locale(workspace,user): Greek only when that
--      membership says 'el', else English. Greek month helper.
--   3. notify_enqueue unchanged except reservation_created template
--      translation for Greek readers (safety net if the booking RPC
--      is ever fixed; see 5).
--   4. Producer functions replaced on real columns:
--      announcement (message/audience/active window), chat
--      (conversations/participants, muted/left respected), task
--      (assigned_to employee, due_date/due_time), checklist step
--      (row trigger, assigned_to employee, template name),
--      attendance exception (member_id), unscheduled clock-out
--      (clock_out_at/is_unscheduled/member_id), clock-in reminders
--      (published_shifts + employee->login mapping), hours digest
--      (exceptions joined to entries for yesterday, pending/open).
--   5. Triggers: schedule_publications_notify (exists live; dropped
--      and recreated on the fixed function, week_start_date..+6, all
--      active members; no publisher column exists live, so the
--      publisher is notified too), and a NEW reservations insert
--      trigger -> reservation_created for online sources
--      only, same dedupe key the booking RPC would use, so no
--      duplicates if that RPC is fixed later. The booking RPC itself
--      is NOT touched.
-- v4: notify_clockin_reminders returns integer live (count of
-- notifications enqueued); v3 declared void, which CREATE OR
-- REPLACE cannot apply over the live integer function. This
-- version matches the live return type and returns the count.
-- Idempotent: safe to run twice. Rollback: restore previous
-- definitions / drop the new reservation trigger; column/RPCs are
-- harmless.
-- =====================================================================

begin;

-- 1. Pre-checks on the real live schema -------------------------------
do $precheck$
declare
  v_missing text;
  r record;
begin
  select string_agg(req.tbl || '.' || req.col, ', ')
    into v_missing
  from (values
    ('workspace_members','id'), ('workspace_members','workspace_id'),
    ('workspace_members','auth_user_id'), ('workspace_members','employee_id'),
    ('workspace_members','display_name'), ('workspace_members','role'),
    ('workspace_members','disabled_at'),
    ('workspace_members','account_deleted_at'),
    ('employees','id'), ('employees','workspace_id'),
    ('employees','full_name'), ('employees','position'),
    ('employees','department'), ('employees','active'),
    ('operations_announcements','id'), ('operations_announcements','workspace_id'),
    ('operations_announcements','title'), ('operations_announcements','message'),
    ('operations_announcements','audience'), ('operations_announcements','active'),
    ('operations_announcements','starts_at'), ('operations_announcements','ends_at'),
    ('operations_announcements','created_by'),
    ('chat_messages','id'), ('chat_messages','conversation_id'),
    ('chat_messages','workspace_id'), ('chat_messages','author_member_id'),
    ('chat_messages','body'), ('chat_messages','deleted_at'),
    ('chat_conversations','id'), ('chat_conversations','workspace_id'),
    ('chat_conversations','kind'), ('chat_conversations','name'),
    ('chat_participants','conversation_id'), ('chat_participants','member_id'),
    ('chat_participants','workspace_id'), ('chat_participants','left_at'),
    ('chat_participants','muted_until'),
    ('operations_tasks','id'), ('operations_tasks','workspace_id'),
    ('operations_tasks','title'), ('operations_tasks','assigned_to'),
    ('operations_tasks','due_date'), ('operations_tasks','due_time'),
    ('operations_tasks','created_by'), ('operations_tasks','updated_at'),
    ('operations_checklist_runs','id'), ('operations_checklist_runs','workspace_id'),
    ('operations_checklist_runs','template_id'), ('operations_checklist_runs','title'),
    ('operations_checklist_runs','status'),
    ('operations_checklist_templates','id'), ('operations_checklist_templates','name'),
    ('operations_checklist_run_steps','id'), ('operations_checklist_run_steps','run_id'),
    ('operations_checklist_run_steps','assigned_to'),
    ('schedule_publications','id'), ('schedule_publications','workspace_id'),
    ('schedule_publications','week_start_date'), ('schedule_publications','status'),
    ('published_shifts','id'), ('published_shifts','publication_id'),
    ('published_shifts','workspace_id'), ('published_shifts','employee_id'),
    ('published_shifts','shift_date'), ('published_shifts','start_time'),
    ('published_shifts','employee_name'),
    ('attendance_entries','id'), ('attendance_entries','workspace_id'),
    ('attendance_entries','member_id'), ('attendance_entries','employee_id'),
    ('attendance_entries','work_date'), ('attendance_entries','clock_in_at'),
    ('attendance_entries','clock_out_at'), ('attendance_entries','is_unscheduled'),
    ('attendance_exceptions','id'), ('attendance_exceptions','workspace_id'),
    ('attendance_exceptions','entry_id'), ('attendance_exceptions','member_id'),
    ('attendance_exceptions','kind'), ('attendance_exceptions','status'),
    ('attendance_exceptions','created_at'),
    ('reservations','id'), ('reservations','workspace_id'),
    ('reservations','guest_name'), ('reservations','party_size'),
    ('reservations','reservation_date'), ('reservations','reservation_time'),
    ('reservations','status'), ('reservations','source'),
    ('notifications','workspace_id'), ('notifications','user_id'),
    ('notifications','type'), ('notifications','title'),
    ('notifications','body'), ('notifications','url'),
    ('notifications','data'), ('notifications','dedupe_key'),
    ('notification_preferences','workspace_id'),
    ('notification_preferences','user_id'), ('notification_preferences','type'),
    ('notification_preferences','push_enabled')
  ) as req(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = req.tbl
      and c.column_name = req.col
  );
  if v_missing is not null then
    raise exception 'push_notifications_locale v4 pre-check failed, missing columns: %', v_missing;
  end if;

  for r in
    select * from (values
      ('public.notify_enqueue(uuid,uuid,text,text,text,text,jsonb,text)'),
      ('public.notify_workspace_tz(uuid)'),
      ('public.attendance_notify_unscheduled_clock_out()'),
      ('public.notify_on_attendance_exception()'),
      ('public.notify_on_announcement_created()'),
      ('public.notify_on_chat_message()'),
      ('public.notify_on_checklist_run_started()'),
      ('public.notify_on_schedule_published()'),
      ('public.notify_on_task_assigned()'),
      ('public.notify_clockin_reminders()'),
      ('public.attendance_review_digest_tick()')
    ) as req(sig)
  loop
    if to_regprocedure(r.sig) is null then
      raise exception 'push_notifications_locale v4 pre-check failed, missing function: %', r.sig;
    end if;
  end loop;

  for r in
    select * from (values
      ('operations_announcements','operations_announcements_notify_created'),
      ('chat_messages','chat_messages_notify'),
      ('operations_tasks','operations_tasks_notify_assigned'),
      ('operations_checklist_run_steps','operations_checklist_run_steps_notify_started'),
      ('attendance_entries','attendance_notify_unscheduled_clock_out'),
      ('attendance_exceptions','attendance_exceptions_notify'),
      ('schedule_publications','schedule_publications_notify'),
      ('notifications','notifications_wake_sender')
    ) as req(tbl, trg)
  loop
    if not exists (
      select 1 from pg_trigger t
      where t.tgrelid = ('public.' || r.tbl)::regclass
        and t.tgname = r.trg and not t.tgisinternal
    ) then
      raise exception 'push_notifications_locale v4 pre-check failed, missing trigger % on %', r.trg, r.tbl;
    end if;
  end loop;
end
$precheck$;

-- 2. Per-person language ----------------------------------------------
alter table public.workspace_members
  add column if not exists ui_locale text;

alter table public.workspace_members
  drop constraint if exists workspace_members_ui_locale_check;
alter table public.workspace_members
  add constraint workspace_members_ui_locale_check
  check (ui_locale is null or ui_locale in ('en', 'el'));

create or replace function public.set_my_ui_locale(p_locale text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  update public.workspace_members
     set ui_locale = case when p_locale = 'el' then 'el' else 'en' end
   where auth_user_id = auth.uid();
end;
$$;

revoke all on function public.set_my_ui_locale(text) from public, anon;
grant execute on function public.set_my_ui_locale(text) to authenticated;

-- 'el' only when that membership says Greek; unknown = English until
-- the person first opens the app and the client syncs it.
create or replace function public.notify_ui_locale(p_workspace_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when exists (
           select 1 from public.workspace_members wm
            where wm.workspace_id = p_workspace_id
              and wm.auth_user_id = p_user_id
              and wm.ui_locale = 'el'
         ) then 'el' else 'en' end;
$$;

revoke all on function public.notify_ui_locale(uuid, uuid) from public, anon, authenticated;

-- '20 Δεκ' — to_char 'Mon' always renders English month names.
create or replace function public.notify_day_label_el(p_day date)
returns text
language sql
immutable
set search_path = public
as $$
  select to_char(p_day, 'DD') || ' ' || case extract(month from p_day)::int
    when 1 then 'Ιαν' when 2 then 'Φεβ' when 3 then 'Μαρ' when 4 then 'Απρ'
    when 5 then 'Μαΐ' when 6 then 'Ιουν' when 7 then 'Ιουλ' when 8 then 'Αυγ'
    when 9 then 'Σεπ' when 10 then 'Οκτ' when 11 then 'Νοε' else 'Δεκ'
  end;
$$;

revoke all on function public.notify_day_label_el(date) from public, anon, authenticated;

-- 3. Central insert + reservation template safety net -----------------
create or replace function public.notify_enqueue(p_workspace_id uuid, p_user_id uuid, p_type text, p_title text, p_body text, p_url text, p_data jsonb, p_dedupe_key text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_title text := p_title;
  v_body text := p_body;
  m text[];
begin
  if p_workspace_id is null or p_user_id is null then
    return null;
  end if;

  if p_type = 'reservation_created'
     and public.notify_ui_locale(p_workspace_id, p_user_id) = 'el' then
    v_title := case p_title
      when 'New reservation confirmed' then 'Νέα κράτηση επιβεβαιώθηκε'
      when 'New reservation request' then 'Νέο αίτημα κράτησης'
      else p_title
    end;
    m := regexp_match(coalesce(p_body, ''),
      '^(.+) · ([0-9]+) guests · ([0-9]{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ([0-9]{2}:[0-9]{2})$');
    if m is not null then
      v_body := m[1] || ' · ' || m[2]
        || case when m[2] = '1' then ' άτομο · ' else ' άτομα · ' end
        || m[3] || ' '
        || case m[4]
             when 'Jan' then 'Ιαν' when 'Feb' then 'Φεβ' when 'Mar' then 'Μαρ'
             when 'Apr' then 'Απρ' when 'May' then 'Μαΐ' when 'Jun' then 'Ιουν'
             when 'Jul' then 'Ιουλ' when 'Aug' then 'Αυγ' when 'Sep' then 'Σεπ'
             when 'Oct' then 'Οκτ' when 'Nov' then 'Νοε' else 'Δεκ'
           end
        || ' ' || m[5];
    end if;
  end if;

  insert into public.notifications (workspace_id, user_id, type, title, body, url, data, dedupe_key)
  values (p_workspace_id, p_user_id, p_type, v_title, v_body, coalesce(p_url, '/'), coalesce(p_data, '{}'::jsonb), p_dedupe_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.notify_enqueue(uuid, uuid, text, text, text, text, jsonb, text)
  from public, anon, authenticated;

-- 4. Producers on the real schema --------------------------------------
-- Active member predicate used below:
--   disabled_at is null and account_deleted_at is null

create or replace function public.notify_on_announcement_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_el boolean;
  v_audience text := lower(coalesce(nullif(trim(new.audience), ''), 'all'));
begin
  if coalesce(new.active, true) = false then
    return new;
  end if;
  if new.starts_at is not null and new.starts_at > now() then
    return new;
  end if;
  if new.ends_at is not null and new.ends_at < now() then
    return new;
  end if;
  if v_audience not in ('all', 'bar', 'service', 'kitchen', 'managers') then
    v_audience := 'all';
  end if;
  for r in
    select wm.auth_user_id as uid
      from public.workspace_members wm
      left join public.employees e
        on e.id = wm.employee_id and e.workspace_id = wm.workspace_id
     where wm.workspace_id = new.workspace_id
       and wm.disabled_at is null and wm.account_deleted_at is null
       and wm.auth_user_id is not null
       and wm.auth_user_id is distinct from new.created_by
       and (
         v_audience = 'all'
         or lower(coalesce(wm.role, '')) in ('owner', 'manager', 'general_manager')
         or (v_audience = 'bar'
             and lower(coalesce(e.department, '') || ' ' || coalesce(e.position, '')) like '%bar%')
         or (v_audience = 'service'
             and (lower(coalesce(e.department, '') || ' ' || coalesce(e.position, '')) like '%service%'
               or lower(coalesce(e.department, '') || ' ' || coalesce(e.position, '')) like '%waiter%'
               or lower(coalesce(e.department, '') || ' ' || coalesce(e.position, '')) like '%host%'))
         or (v_audience = 'kitchen'
             and (lower(coalesce(e.department, '') || ' ' || coalesce(e.position, '')) like '%kitchen%'
               or lower(coalesce(e.department, '') || ' ' || coalesce(e.position, '')) like '%chef%'
               or lower(coalesce(e.department, '') || ' ' || coalesce(e.position, '')) like '%cook%'))
       )
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    perform public.notify_enqueue(
      new.workspace_id, r.uid, 'announcement',
      coalesce(nullif(new.title, ''),
               case when v_el then 'Ανακοίνωση' else 'Announcement' end),
      coalesce(nullif(new.message, ''),
               case when v_el then 'Νέα ανακοίνωση' else 'New announcement' end),
      '/app/operations',
      jsonb_build_object('announcement_id', new.id),
      'announcement:' || new.id::text || ':' || r.uid::text
    );
  end loop;
  return new;
end;
$$;

create or replace function public.notify_on_chat_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_sender text;
  v_kind text;
  v_channel text;
  v_title text;
  v_el boolean;
begin
  if new.deleted_at is not null then
    return new;
  end if;
  select display_name into v_sender
    from public.workspace_members
   where id = new.author_member_id
   limit 1;
  select kind, name into v_kind, v_channel
    from public.chat_conversations
   where id = new.conversation_id
   limit 1;
  for r in
    select wm.auth_user_id as uid
      from public.chat_participants cp
      join public.workspace_members wm on wm.id = cp.member_id
     where cp.conversation_id = new.conversation_id
       and cp.member_id is distinct from new.author_member_id
       and cp.left_at is null
       and (cp.muted_until is null or cp.muted_until <= now())
       and wm.disabled_at is null and wm.account_deleted_at is null
       and wm.auth_user_id is not null
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    v_title := coalesce(nullif(v_sender, ''),
                        case when v_el then 'Νέο μήνυμα' else 'New message' end);
    if coalesce(v_kind, '') <> 'direct'
       and v_channel is not null and v_channel <> '' then
      v_title := v_title || ' · #' || v_channel;
    end if;
    perform public.notify_enqueue(
      new.workspace_id, r.uid,
      case when coalesce(v_kind, '') = 'direct' then 'chat_direct' else 'chat_message' end,
      v_title,
      left(coalesce(new.body, ''), 140),
      '/app/chat',
      jsonb_build_object('conversation_id', new.conversation_id, 'message_id', new.id),
      'chat_message:' || new.id::text || ':' || r.uid::text
    );
  end loop;
  return new;
end;
$$;

create or replace function public.notify_on_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_body text;
  v_el boolean;
begin
  if new.assigned_to is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.assigned_to is not distinct from new.assigned_to then
    return new;
  end if;
  select auth_user_id into v_uid
    from public.workspace_members
   where workspace_id = new.workspace_id
     and employee_id = new.assigned_to
     and disabled_at is null and account_deleted_at is null
     and auth_user_id is not null
   limit 1;
  if v_uid is null then
    return new;
  end if;
  if new.created_by is not null and v_uid = new.created_by then
    return new;
  end if;
  v_el := public.notify_ui_locale(new.workspace_id, v_uid) = 'el';
  v_body := case
    when new.due_date is not null and v_el then
      'Έως ' || public.notify_day_label_el(new.due_date)
        || case when new.due_time is not null
                then ' ' || to_char(new.due_time, 'HH24:MI') else '' end
    when new.due_date is not null then
      'Due ' || to_char(new.due_date, 'DD Mon')
        || case when new.due_time is not null
                then ' ' || to_char(new.due_time, 'HH24:MI') else '' end
    when v_el then 'Σου ανατέθηκε νέα εργασία.'
    else 'New task assigned to you.'
  end;
  perform public.notify_enqueue(
    new.workspace_id, v_uid, 'task_assigned',
    coalesce(nullif(new.title, ''),
             case when v_el then 'Σου ανατέθηκε εργασία' else 'Task assigned' end),
    v_body,
    '/app/operations',
    jsonb_build_object('task_id', new.id),
    'task_assigned:' || new.id::text || ':' || v_uid::text || ':'
      || extract(epoch from coalesce(new.updated_at, now()))::bigint::text
  );
  return new;
end;
$$;

-- Row-level trigger (operations_checklist_run_steps_notify_started).
-- One notification per assignee per run: dedupe key collapses the
-- per-step inserts of the same run.
create or replace function public.notify_on_checklist_run_started()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_id uuid;
  v_run_title text;
  v_template_name text;
  v_run_status text;
  v_uid uuid;
  v_title text;
  v_el boolean;
begin
  if new.assigned_to is null then
    return new;
  end if;
  select run.workspace_id, run.title, run.status, t.name
    into v_workspace_id, v_run_title, v_run_status, v_template_name
    from public.operations_checklist_runs run
    left join public.operations_checklist_templates t on t.id = run.template_id
   where run.id = new.run_id
   limit 1;
  if v_workspace_id is null or lower(coalesce(v_run_status, '')) = 'completed' then
    return new;
  end if;
  select auth_user_id into v_uid
    from public.workspace_members
   where workspace_id = v_workspace_id
     and employee_id = new.assigned_to
     and disabled_at is null and account_deleted_at is null
     and auth_user_id is not null
   limit 1;
  if v_uid is null then
    return new;
  end if;
  v_title := coalesce(nullif(v_template_name, ''), nullif(v_run_title, ''), 'Checklist');
  v_el := public.notify_ui_locale(v_workspace_id, v_uid) = 'el';
  perform public.notify_enqueue(
    v_workspace_id, v_uid, 'checklist_assigned',
    case
      when not v_el then 'Checklist: ' || v_title
      when v_title = 'Checklist' then 'Λίστα ελέγχου'
      else 'Λίστα ελέγχου: ' || v_title
    end,
    case when v_el then 'Έχεις βήματα λίστας ελέγχου να ολοκληρώσεις.'
         else 'You have checklist steps to complete.' end,
    '/app/operations',
    jsonb_build_object('run_id', new.run_id),
    'checklist_run_started:' || new.run_id::text || ':' || v_uid::text
  );
  return new;
end;
$$;

create or replace function public.notify_on_attendance_exception()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_name text;
  v_subject_uid uuid;
  v_el boolean;
  v_kind_el text;
begin
  select display_name, auth_user_id into v_name, v_subject_uid
    from public.workspace_members
   where id = new.member_id
   limit 1;
  v_kind_el := case coalesce(new.kind, 'exception')
    when 'missed_clock_out' then 'Ξέχασε λήξη βάρδιας'
    when 'outside_clock_in' then 'Έναρξη βάρδιας εκτός σημείου'
    when 'outside_clock_out' then 'Λήξη βάρδιας εκτός σημείου'
    when 'edit_request' then 'Αλλαγή ώρας'
    else replace(coalesce(new.kind, 'exception'), '_', ' ')
  end;
  for r in
    select m.auth_user_id as uid
      from public.workspace_members m
     where m.workspace_id = new.workspace_id
       and m.disabled_at is null and m.account_deleted_at is null
       and lower(coalesce(m.role, '')) in ('owner', 'manager', 'general_manager')
       and m.auth_user_id is not null
       and m.auth_user_id is distinct from v_subject_uid
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    perform public.notify_enqueue(
      new.workspace_id, r.uid, 'attendance_exception',
      case when v_el then 'Παρουσία για έλεγχο'
           else 'Attendance needs review' end,
      case when v_el
        then coalesce(v_name, 'Ένα μέλος της ομάδας') || ': ' || v_kind_el
        else coalesce(v_name, 'A team member') || ': '
             || replace(coalesce(new.kind, 'exception'), '_', ' ')
      end,
      '/app/attendance',
      jsonb_build_object('exception_id', new.id),
      'attendance_exception:' || new.id::text || ':' || r.uid::text
    );
  end loop;
  return new;
end;
$$;

create or replace function public.attendance_notify_unscheduled_clock_out()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_subject_uid uuid;
  v_tz text;
  v_time text;
  r record;
  v_el boolean;
begin
  if old.clock_out_at is not null or new.clock_out_at is null then
    return new;
  end if;
  if not coalesce(new.is_unscheduled, false) then
    return new;
  end if;
  select display_name, auth_user_id into v_name, v_subject_uid
    from public.workspace_members
   where id = new.member_id
   limit 1;
  v_tz := public.notify_workspace_tz(new.workspace_id);
  v_time := to_char(new.clock_out_at at time zone v_tz, 'HH24:MI');
  for r in
    select m.auth_user_id as uid
      from public.workspace_members m
     where m.workspace_id = new.workspace_id
       and m.disabled_at is null and m.account_deleted_at is null
       and lower(coalesce(m.role, '')) in ('owner', 'manager', 'general_manager')
       and m.auth_user_id is not null
       and m.auth_user_id is distinct from v_subject_uid
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    perform public.notify_enqueue(
      new.workspace_id, r.uid, 'attendance_unscheduled_clock_out',
      case when v_el then 'Λήξη βάρδιας εκτός προγράμματος'
           else 'Unscheduled clock-out' end,
      case when v_el
        then coalesce(v_name, 'Ένα μέλος της ομάδας')
             || ' έκανε λήξη βάρδιας στις ' || v_time || ' (δεν ήταν στο πρόγραμμα).'
        else coalesce(v_name, 'A team member')
             || ' clocked out at ' || v_time || ' (not on the schedule).'
      end,
      '/app/attendance',
      jsonb_build_object('attendance_entry_id', new.id),
      'unscheduled_clock_out:' || new.id::text || ':' || r.uid::text
    );
  end loop;
  return new;
end;
$$;

-- Schedule published: trigger schedule_publications_notify exists
-- live and is recreated below on this fixed function (the legacy
-- operations_schedule_publications_notify name is also dropped, so
-- no duplicate can fire). No published_by column live, so every
-- active member is notified, publisher included.
create or replace function public.notify_on_schedule_published()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_range text;
  v_range_el text;
  v_el boolean;
begin
  if lower(coalesce(new.status, '')) <> 'published' then
    return new;
  end if;
  if tg_op = 'UPDATE' and lower(coalesce(old.status, '')) = 'published' then
    return new;
  end if;
  v_range := to_char(new.week_start_date, 'DD Mon')
          || ' – ' || to_char(new.week_start_date + 6, 'DD Mon');
  v_range_el := public.notify_day_label_el(new.week_start_date)
             || ' – ' || public.notify_day_label_el(new.week_start_date + 6);
  for r in
    select wm.auth_user_id as uid
      from public.workspace_members wm
     where wm.workspace_id = new.workspace_id
       and wm.disabled_at is null and wm.account_deleted_at is null
       and wm.auth_user_id is not null
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    perform public.notify_enqueue(
      new.workspace_id, r.uid, 'schedule_published',
      case when v_el then 'Το πρόγραμμα δημοσιεύτηκε'
           else 'Schedule published' end,
      case when v_el then 'Το πρόγραμμα ' || v_range_el || ' δημοσιεύτηκε.'
           else 'The rota for ' || v_range || ' is published.' end,
      '/app/schedule',
      jsonb_build_object('publication_id', new.id),
      'schedule_published:' || new.id::text || ':' || r.uid::text
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists schedule_publications_notify
  on public.schedule_publications;
drop trigger if exists operations_schedule_publications_notify
  on public.schedule_publications;
create trigger schedule_publications_notify
  after insert or update on public.schedule_publications
  for each row
  execute function public.notify_on_schedule_published();

-- Online reservation: trigger instead of touching the booking RPC.
-- Same dedupe key the RPC would use, so no duplicates if it is fixed.
create or replace function public.notify_on_reservation_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_el boolean;
  v_confirmed boolean := lower(coalesce(new.status, '')) = 'confirmed';
begin
  if lower(coalesce(new.source, '')) not in ('web', 'online') then
    return new;
  end if;
  if lower(coalesce(new.status, '')) not in ('pending', 'confirmed') then
    return new;
  end if;
  for r in
    select wm.auth_user_id as uid
      from public.workspace_members wm
     where wm.workspace_id = new.workspace_id
       and wm.disabled_at is null and wm.account_deleted_at is null
       and lower(coalesce(wm.role, '')) in ('owner', 'manager', 'general_manager')
       and wm.auth_user_id is not null
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    perform public.notify_enqueue(
      new.workspace_id, r.uid, 'reservation_created',
      case
        when v_el and v_confirmed then 'Νέα κράτηση επιβεβαιώθηκε'
        when v_el then 'Νέο αίτημα κράτησης'
        when v_confirmed then 'New reservation confirmed'
        else 'New reservation request'
      end,
      case when v_el then
        trim(coalesce(new.guest_name, '')) || ' · ' || coalesce(new.party_size, 0)
          || case when coalesce(new.party_size, 0) = 1 then ' άτομο · ' else ' άτομα · ' end
          || public.notify_day_label_el(new.reservation_date)
          || ' ' || to_char(new.reservation_time, 'HH24:MI')
      else
        trim(coalesce(new.guest_name, '')) || ' · ' || coalesce(new.party_size, 0)
          || ' guests · ' || to_char(new.reservation_date, 'DD Mon')
          || ' ' || to_char(new.reservation_time, 'HH24:MI')
      end,
      '/app/reservations',
      jsonb_build_object('reservation_id', new.id),
      'reservation_created:' || new.id::text || ':' || r.uid::text
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists reservations_notify_online_created
  on public.reservations;
create trigger reservations_notify_online_created
  after insert on public.reservations
  for each row
  execute function public.notify_on_reservation_created();

-- Clock-in reminders on published_shifts. Recipient login comes from
-- workspace_members.employee_id; shifts whose employee has no linked
-- login still produce the manager heads-up, just no personal reminder.
-- Returns integer, as live: how many notifications were enqueued
-- (employee 20', manager heads-up and employee 10' combined;
-- deduped/conflicting enqueues returning null are not counted).
create or replace function public.notify_clockin_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  m record;
  mgr record;
  v_tz text;
  v_now_local timestamp;
  v_today date;
  v_start_at timestamptz;
  v_mins_to_start numeric;
  v_label text;
  v_el boolean;
  v_clocked_in boolean;
  v_sent integer := 0;
  v_id uuid;
begin
  for w in
    select distinct workspace_id
      from public.schedule_publications
     where lower(coalesce(status, '')) = 'published'
  loop
    v_tz := public.notify_workspace_tz(w.workspace_id);
    v_now_local := now() at time zone v_tz;
    v_today := v_now_local::date;
    for m in
      select ps.employee_id,
             ps.shift_date,
             ps.start_time,
             coalesce(nullif(ps.employee_name, ''), e.full_name) as employee_name,
             wm.id as member_id,
             wm.auth_user_id as uid,
             wm.display_name
        from public.published_shifts ps
        join public.schedule_publications p
          on p.id = ps.publication_id
         and lower(coalesce(p.status, '')) = 'published'
        left join public.employees e
          on e.id = ps.employee_id and e.workspace_id = ps.workspace_id
        left join public.workspace_members wm
          on wm.workspace_id = ps.workspace_id
         and wm.employee_id = ps.employee_id
         and wm.disabled_at is null and wm.account_deleted_at is null
       where ps.workspace_id = w.workspace_id
         and ps.shift_date = v_today
         and ps.employee_id is not null
         and ps.start_time is not null
    loop
      v_start_at := (m.shift_date + m.start_time) at time zone v_tz;
      v_mins_to_start := extract(epoch from (v_start_at - now())) / 60.0;
      v_label := to_char(m.start_time, 'HH24:MI');
      select exists (
        select 1 from public.attendance_entries a
         where a.workspace_id = w.workspace_id
           and a.work_date = v_today
           and a.clock_in_at is not null
           and (a.employee_id = m.employee_id
                or (m.member_id is not null and a.member_id = m.member_id))
      ) into v_clocked_in;
      if v_clocked_in then
        continue;
      end if;

      if v_mins_to_start between 18 and 22 then
        if m.uid is not null and coalesce((
          select pref.push_enabled
            from public.notification_preferences pref
           where pref.workspace_id = w.workspace_id
             and pref.user_id = m.uid
             and pref.type = 'clockin_reminder_20'
           limit 1
        ), true) then
          v_el := public.notify_ui_locale(w.workspace_id, m.uid) = 'el';
          select public.notify_enqueue(
            w.workspace_id, m.uid, 'clockin_reminder_20',
            case when v_el then 'Η βάρδιά σου ξεκινάει σύντομα'
                 else 'Shift starting soon' end,
            case when v_el
              then 'Η βάρδιά σου ξεκινάει στις ' || v_label || '. Πάτα για έναρξη βάρδιας.'
              else 'Your shift starts at ' || v_label || '. Tap to clock in.'
            end,
            '/app/timeclock',
            jsonb_build_object('shift_start', v_start_at),
            'clockin_reminder_20:' || w.workspace_id::text || ':' || m.employee_id::text
              || ':' || to_char(v_start_at, 'YYYYMMDDHH24MI')
          ) into v_id;
          if v_id is not null then v_sent := v_sent + 1; end if;
        end if;
        for mgr in
          select auth_user_id
            from public.workspace_members
           where workspace_id = w.workspace_id
             and disabled_at is null and account_deleted_at is null
             and lower(coalesce(role, '')) in ('owner', 'manager', 'general_manager')
             and auth_user_id is not null
             and auth_user_id is distinct from m.uid
        loop
          v_el := public.notify_ui_locale(w.workspace_id, mgr.auth_user_id) = 'el';
          select public.notify_enqueue(
            w.workspace_id, mgr.auth_user_id, 'clockin_reminder_20_manager',
            case when v_el then 'Βάρδια ξεκινάει σύντομα'
                 else 'Shift starting soon' end,
            case when v_el
              then coalesce(nullif(m.display_name, ''), m.employee_name, 'Ένα μέλος της ομάδας')
                   || ' ξεκινάει στις ' || v_label
                   || ' και δεν έχει κάνει ακόμα έναρξη βάρδιας.'
              else coalesce(nullif(m.display_name, ''), m.employee_name, 'A team member')
                   || ' starts at ' || v_label || ' and has not clocked in yet.'
            end,
            '/app/attendance',
            jsonb_build_object('employee_id', m.employee_id, 'shift_start', v_start_at),
            'clockin_reminder_20_manager:' || w.workspace_id::text || ':' || m.employee_id::text
              || ':' || mgr.auth_user_id::text || ':' || to_char(v_start_at, 'YYYYMMDDHH24MI')
          ) into v_id;
          if v_id is not null then v_sent := v_sent + 1; end if;
        end loop;
      end if;

      if v_mins_to_start between 8 and 12 and m.uid is not null and coalesce((
        select pref.push_enabled
          from public.notification_preferences pref
         where pref.workspace_id = w.workspace_id
           and pref.user_id = m.uid
           and pref.type = 'clockin_reminder_10'
         limit 1
      ), true) then
        v_el := public.notify_ui_locale(w.workspace_id, m.uid) = 'el';
        select public.notify_enqueue(
          w.workspace_id, m.uid, 'clockin_reminder_10',
          case when v_el then 'Η βάρδιά σου ξεκινάει σε 10 λεπτά'
               else 'Shift starting in 10 minutes' end,
          case when v_el
            then 'Η βάρδιά σου ξεκινάει στις ' || v_label || '. Πάτα για έναρξη βάρδιας.'
            else 'Your shift starts at ' || v_label || '. Tap to clock in.'
          end,
          '/app/timeclock',
          jsonb_build_object('shift_start', v_start_at),
          'clockin_reminder_10:' || w.workspace_id::text || ':' || m.employee_id::text
            || ':' || to_char(v_start_at, 'YYYYMMDDHH24MI')
        ) into v_id;
        if v_id is not null then v_sent := v_sent + 1; end if;
      end if;
    end loop;
  end loop;
  return v_sent;
end;
$$;

-- Daily 09:00 local digest of yesterday's unresolved exceptions.
create or replace function public.attendance_review_digest_tick()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  m record;
  v_tz text;
  v_local timestamp;
  v_yesterday date;
  v_count int;
  v_el boolean;
begin
  for w in
    select distinct workspace_id
      from public.workspace_members
     where disabled_at is null and account_deleted_at is null
  loop
    v_tz := public.notify_workspace_tz(w.workspace_id);
    v_local := now() at time zone v_tz;
    if extract(hour from v_local) <> 9 then
      continue;
    end if;
    v_yesterday := v_local::date - 1;
    select count(*) into v_count
      from public.attendance_exceptions e
      left join public.attendance_entries a on a.id = e.entry_id
     where e.workspace_id = w.workspace_id
       and lower(coalesce(e.status, '')) in ('pending', 'open')
       and coalesce(a.work_date, (e.created_at at time zone v_tz)::date) = v_yesterday;
    if v_count = 0 then
      continue;
    end if;
    for m in
      select auth_user_id as uid
        from public.workspace_members
       where workspace_id = w.workspace_id
         and disabled_at is null and account_deleted_at is null
         and lower(coalesce(role, '')) in ('owner', 'manager', 'general_manager')
         and auth_user_id is not null
    loop
      v_el := public.notify_ui_locale(w.workspace_id, m.uid) = 'el';
      perform public.notify_enqueue(
        w.workspace_id, m.uid, 'hours_review_digest',
        case when v_el then 'Ώρες για έλεγχο' else 'Hours to review' end,
        case
          when v_el and v_count = 1 then '1 εγγραφή παρουσίας από χθες θέλει έλεγχο.'
          when v_el then v_count || ' εγγραφές παρουσίας από χθες θέλουν έλεγχο.'
          else v_count || ' attendance item'
               || case when v_count = 1 then '' else 's' end
               || ' from yesterday need review.'
        end,
        '/app/attendance',
        jsonb_build_object('work_date', v_yesterday, 'count', v_count),
        'hours_review_digest:' || w.workspace_id::text || ':' || m.uid::text
          || ':' || v_yesterday::text
      );
    end loop;
  end loop;
end;
$$;

revoke all on function public.attendance_notify_unscheduled_clock_out() from public, anon, authenticated;
revoke all on function public.notify_on_attendance_exception() from public, anon, authenticated;
revoke all on function public.notify_on_announcement_created() from public, anon, authenticated;
revoke all on function public.notify_on_chat_message() from public, anon, authenticated;
revoke all on function public.notify_on_checklist_run_started() from public, anon, authenticated;
revoke all on function public.notify_on_schedule_published() from public, anon, authenticated;
revoke all on function public.notify_on_task_assigned() from public, anon, authenticated;
revoke all on function public.notify_on_reservation_created() from public, anon, authenticated;
revoke all on function public.notify_clockin_reminders() from public, anon, authenticated;
revoke all on function public.attendance_review_digest_tick() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- MANUAL EXECUTION ONLY — NOT APPLIED (corrected 2026-12-20).
-- Run only after Platon approves. Project: ONE (Supabase
-- mndttehmvkgenylxvjzj). Platon's decision 2026-12-20: a person whose
-- language is unknown yet gets English until they first open the app
-- («Αγγλικά μέχρι να ανοίξει την εφαρμογή»).
--
-- Push notifications in the reader's language.
--
-- Why: notification title/body are written by SQL functions in English
-- and stored as text. The in-app bell re-words known templates
-- client-side (src/lib/pushNotifications.js localizeNotificationText),
-- but a push on the phone lock screen shows the stored English text.
--
-- This corrected version is rebuilt on the LIVE function definitions
-- dumped read-only from production on 2026-12-20 (pg_get_functiondef),
-- NOT on the older repo versions in notify_operations_events.sql /
-- attendance_hours_review.sql, whose texts and schemas no longer match
-- live. English recipients get byte-identical text to live today;
-- user-typed titles/names/messages stay exactly as written.
--
-- What it does, in one transaction:
--   1. Pre-checks: aborts everything if the live schema/functions do
--      not match the verified 2026-12-20 shape (columns, signatures,
--      and the current English template text inside each producer).
--   2. Adds workspace_members.ui_locale ('en'/'el', nullable) and
--      set_my_ui_locale(p_locale). The app already calls that RPC on
--      start, language change and login (src/services/uiLocaleService.js)
--      and silently no-ops until this file runs — so no client deploy
--      is needed before or after; sync starts working by itself.
--   3. Adds notify_ui_locale(workspace, user): 'el' only when that
--      person's membership in that workspace says Greek, else 'en'
--      (unknown = English, per Platon's decision). Plus a Greek
--      day/month label helper (to_char 'Mon' is always English).
--   4. Replaces the 9 live producer functions with locale-aware
--      versions, otherwise identical logic:
--        attendance_notify_unscheduled_clock_out
--        notify_on_attendance_exception
--        notify_on_announcement_created
--        notify_on_chat_message
--        notify_on_checklist_run_started
--        notify_on_schedule_published
--        notify_on_task_assigned
--        notify_clockin_reminders
--        attendance_review_digest_tick
--   5. reservation_created is produced inside the large public-booking
--      RPC create_public_reservation (~10k chars). That function is
--      deliberately NOT replaced — a booking RPC is the wrong place to
--      risk a regression for two words. Instead notify_enqueue (the
--      single central insert every producer goes through) translates
--      exactly that type's known title/body template when the
--      recipient reads Greek. The guest name, party size and time are
--      carried over unchanged; anything that does not match the known
--      template passes through untouched.
--
-- Types with no live producer (checked 2026-12-20: nothing in the live
-- database calls notify_enqueue for them, and no repo SQL defines a
-- producer either): timeclock_request, hours_review_unscheduled,
-- task_new, checklist_started, chat_direct. They exist only as
-- client preference groups / bell templates, so there is no stored
-- text to localize; the bell already re-words their known titles.
-- missed_clock_out is an attendance-exception kind, handled in (4).
--
-- Safe order: this file can run any time; the client sync is already
-- live. Until a person next opens the app, ui_locale is null and they
-- keep getting English — same as today. Idempotent: running it twice
-- is a no-op (pre-checks still pass because the English templates
-- remain in the replaced definitions).
-- Rollback: restore the 2026-12-20 live definitions recorded in the
-- preview report; the column/RPCs can stay, they are harmless.
-- =====================================================================

begin;

-- 1. Pre-checks: abort everything if live does not match 2026-12-20 ----
do $precheck$
declare
  v_missing text;
  r record;
begin
  select string_agg(req.tbl || '.' || req.col, ', ')
    into v_missing
  from (values
    ('workspace_members','workspace_id'),
    ('workspace_members','auth_user_id'),
    ('workspace_members','display_name'),
    ('workspace_members','role'),
    ('workspace_members','active'),
    ('notifications','workspace_id'),
    ('notifications','user_id'),
    ('notifications','type'),
    ('notifications','title'),
    ('notifications','body'),
    ('notifications','url'),
    ('notifications','data'),
    ('notifications','dedupe_key')
  ) as req(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = req.tbl
      and c.column_name = req.col
  );
  if v_missing is not null then
    raise exception 'push_notifications_locale pre-check failed, missing columns: %', v_missing;
  end if;

  for r in
    select * from (values
      ('public.notify_enqueue(uuid,uuid,text,text,text,text,jsonb,text)', 'insert into public.notifications'),
      ('public.notify_operations_recipients(uuid,text,boolean)', null),
      ('public.notify_workspace_tz(uuid)', null),
      ('public.attendance_notify_unscheduled_clock_out()', 'Unscheduled clock-out'),
      ('public.notify_on_attendance_exception()', 'Attendance needs review'),
      ('public.notify_on_announcement_created()', 'New announcement'),
      ('public.notify_on_chat_message()', 'New message'),
      ('public.notify_on_checklist_run_started()', 'You have checklist steps to complete.'),
      ('public.notify_on_schedule_published()', 'Schedule published'),
      ('public.notify_on_task_assigned()', 'New task assigned to you.'),
      ('public.notify_clockin_reminders()', 'Shift starting soon'),
      ('public.attendance_review_digest_tick()', 'Hours to review')
    ) as req(sig, snippet)
  loop
    if to_regprocedure(r.sig) is null then
      raise exception 'push_notifications_locale pre-check failed, missing function: %', r.sig;
    end if;
    if r.snippet is not null and position(
         r.snippet in pg_get_functiondef(to_regprocedure(r.sig)::oid)) = 0 then
      raise exception 'push_notifications_locale pre-check failed, % no longer contains expected text: %',
        r.sig, r.snippet;
    end if;
  end loop;
end
$precheck$;

-- 2. Per-person language -------------------------------------------------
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

-- The language this recipient reads in this workspace.
-- 'el' only when that membership says Greek; unknown stays English
-- until the person first opens the app and the client syncs it.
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

-- Internal only: producer functions are SECURITY DEFINER and call this
-- as the function owner, so no client role needs execute.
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

-- 3. Central insert: identical to live, plus reservation_created -------
-- translation for Greek readers (see header, point 5).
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
    -- '<guest> · N guests · DD Mon HH:MI' — guest name is typed text
    -- and is carried over unchanged; only the template words change.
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

-- 4. Producers, rebuilt on the live 2026-12-20 definitions -------------

create or replace function public.attendance_notify_unscheduled_clock_out()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_tz text;
  v_time text;
  r record;
  v_el boolean;
begin
  if old.clock_out is not null or new.clock_out is null then
    return new;
  end if;
  if not coalesce(new.unscheduled, false) then
    return new;
  end if;
  select display_name into v_name
    from public.workspace_members
   where workspace_id = new.workspace_id and auth_user_id = new.user_id
   limit 1;
  v_tz := public.notify_workspace_tz(new.workspace_id);
  v_time := to_char(new.clock_out at time zone v_tz, 'HH24:MI');
  for r in
    select m.auth_user_id as uid
      from public.workspace_members m
     where m.workspace_id = new.workspace_id and m.active
       and m.role in ('owner', 'manager')
       and m.auth_user_id is not null and m.auth_user_id <> new.user_id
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

create or replace function public.notify_on_attendance_exception()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_name text;
  v_el boolean;
  v_kind_el text;
begin
  select display_name into v_name
    from public.workspace_members
   where workspace_id = new.workspace_id and auth_user_id = new.user_id
   limit 1;
  -- Same labels the app shows (src/lib/attendance.js exceptionKindLabel);
  -- unknown kinds fall back to the raw kind, exactly like English today.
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
     where m.workspace_id = new.workspace_id and m.active
       and m.role in ('owner', 'manager')
       and m.auth_user_id is not null and m.auth_user_id <> new.user_id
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

create or replace function public.notify_on_announcement_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_el boolean;
begin
  if new.status <> 'published' then
    return new;
  end if;
  for r in
    select uid from public.notify_operations_recipients(new.workspace_id, new.audience)
     where uid <> new.created_by
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    perform public.notify_enqueue(
      new.workspace_id, r.uid, 'announcement',
      coalesce(nullif(new.title, ''),
               case when v_el then 'Ανακοίνωση' else 'Announcement' end),
      coalesce(nullif(new.body, ''),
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
  v_channel text;
  v_title text;
  v_el boolean;
begin
  select display_name into v_sender
    from public.workspace_members
   where workspace_id = new.workspace_id and auth_user_id = new.sender_id
   limit 1;
  select name into v_channel from public.chat_channels where id = new.channel_id limit 1;
  for r in
    select cm.user_id as uid
      from public.chat_channel_members cm
     where cm.channel_id = new.channel_id and cm.user_id <> new.sender_id
  loop
    v_el := public.notify_ui_locale(new.workspace_id, r.uid) = 'el';
    v_title := coalesce(nullif(v_sender, ''),
                        case when v_el then 'Νέο μήνυμα' else 'New message' end);
    if v_channel is not null and v_channel <> '' then
      v_title := v_title || ' · #' || v_channel;
    end if;
    perform public.notify_enqueue(
      new.workspace_id, r.uid, 'chat_message',
      v_title,
      left(coalesce(new.body, ''), 140),
      '/app/chat',
      jsonb_build_object('channel_id', new.channel_id, 'message_id', new.id),
      'chat_message:' || new.id::text || ':' || r.uid::text
    );
  end loop;
  return new;
end;
$$;

-- NOTE: the live version reads new.run_id inside a statement-level
-- trigger (it also reads the new_steps transition table), where NEW is
-- null, so it returns before notifying anyone. This version iterates
-- the runs in new_steps instead; the trigger is re-created below to
-- match. Everything else (recipients, dedupe keys, English text) is
-- the live behaviour.
create or replace function public.notify_on_checklist_run_started()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  run_row record;
  r record;
  v_title text;
  v_el boolean;
begin
  for run_row in
    select distinct s.run_id, run.workspace_id,
           coalesce(nullif(t.title, ''), 'Checklist') as title
      from new_steps s
      join public.operations_checklist_runs run on run.id = s.run_id
      join public.operations_checklist_templates t on t.id = run.template_id
  loop
    v_title := run_row.title;
    for r in
      select distinct s.assignee_id as uid
        from new_steps s
       where s.run_id = run_row.run_id and s.assignee_id is not null
    loop
      v_el := public.notify_ui_locale(run_row.workspace_id, r.uid) = 'el';
      perform public.notify_enqueue(
        run_row.workspace_id, r.uid, 'checklist_assigned',
        case
          when not v_el then 'Checklist: ' || v_title
          when v_title = 'Checklist' then 'Λίστα ελέγχου'
          else 'Λίστα ελέγχου: ' || v_title
        end,
        case when v_el then 'Έχεις βήματα λίστας ελέγχου να ολοκληρώσεις.'
             else 'You have checklist steps to complete.' end,
        '/app/operations',
        jsonb_build_object('run_id', run_row.run_id),
        'checklist_run_started:' || run_row.run_id::text || ':' || r.uid::text
      );
    end loop;
  end loop;
  return null;
end;
$$;

drop trigger if exists trg_notify_checklist_run_started
  on public.operations_checklist_run_steps;
create trigger trg_notify_checklist_run_started
  after insert on public.operations_checklist_run_steps
  referencing new table as new_steps
  for each statement
  execute function public.notify_on_checklist_run_started();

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
  if new.status <> 'published' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' then
    return new;
  end if;
  v_range := to_char(new.week_start, 'DD Mon') || ' – ' || to_char(new.week_end, 'DD Mon');
  v_range_el := public.notify_day_label_el(new.week_start)
             || ' – ' || public.notify_day_label_el(new.week_end);
  for r in
    select uid from public.notify_operations_recipients(new.workspace_id, 'all', true)
     where uid is distinct from new.published_by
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

create or replace function public.notify_on_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_due text;
  v_el boolean;
begin
  if new.assignee_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.assignee_id is not distinct from new.assignee_id then
    return new;
  end if;
  if new.created_by is not null and new.assignee_id = new.created_by then
    return new;
  end if;
  v_el := public.notify_ui_locale(new.workspace_id, new.assignee_id) = 'el';
  v_due := case
    when new.due_at is not null and v_el then
      'Έως ' || public.notify_day_label_el(
                   (new.due_at at time zone public.notify_workspace_tz(new.workspace_id))::date)
             || ' ' || to_char(new.due_at at time zone public.notify_workspace_tz(new.workspace_id), 'HH24:MI')
    when new.due_at is not null then
      'Due ' || to_char(new.due_at at time zone public.notify_workspace_tz(new.workspace_id), 'DD Mon HH24:MI')
    when v_el then 'Σου ανατέθηκε νέα εργασία.'
    else 'New task assigned to you.'
  end;
  perform public.notify_enqueue(
    new.workspace_id, new.assignee_id, 'task_assigned',
    coalesce(nullif(new.title, ''),
             case when v_el then 'Σου ανατέθηκε εργασία' else 'Task assigned' end),
    v_due,
    '/app/operations',
    jsonb_build_object('task_id', new.id),
    'task_assigned:' || new.id::text || ':' || new.assignee_id::text || ':'
      || extract(epoch from coalesce(new.updated_at, now()))::bigint::text
  );
  return new;
end;
$$;

create or replace function public.notify_clockin_reminders()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  m record;
  mgr record;
  v_tz text;
  v_now_local timestamp;
  v_today date;
  v_mins_to_start numeric;
  v_label text;
  v_el boolean;
begin
  for r in
    select distinct workspace_id from public.schedule_publications where status = 'published'
  loop
    v_tz := public.notify_workspace_tz(r.workspace_id);
    v_now_local := now() at time zone v_tz;
    v_today := v_now_local::date;
    for m in
      select s.user_id, s.start_at, s.end_at, wm.display_name
        from public.schedule_shifts s
        join public.schedule_publications p on p.id = s.publication_id
        join public.workspace_members wm
          on wm.workspace_id = s.workspace_id and wm.auth_user_id = s.user_id and wm.active
        left join public.notification_preferences pref
          on pref.workspace_id = s.workspace_id and pref.user_id = s.user_id
       where s.workspace_id = r.workspace_id
         and p.status = 'published'
         and s.user_id is not null
         and (s.start_at at time zone v_tz)::date = v_today
         and coalesce(pref.push_enabled, true)
    loop
      v_mins_to_start := extract(epoch from (m.start_at - now())) / 60.0;
      v_label := to_char(m.start_at at time zone v_tz, 'HH24:MI');
      -- employee reminder: 20 minutes before shift start (window 18–22)
      if v_mins_to_start between 18 and 22 then
        if not exists (
          select 1 from public.attendance_entries a
           where a.workspace_id = r.workspace_id and a.user_id = m.user_id
             and a.work_date = v_today and a.clock_in is not null
        ) then
          v_el := public.notify_ui_locale(r.workspace_id, m.user_id) = 'el';
          perform public.notify_enqueue(
            r.workspace_id, m.user_id, 'clockin_reminder_20',
            case when v_el then 'Η βάρδιά σου ξεκινάει σύντομα'
                 else 'Shift starting soon' end,
            case when v_el
              then 'Η βάρδιά σου ξεκινάει στις ' || v_label || '. Πάτα για έναρξη βάρδιας.'
              else 'Your shift starts at ' || v_label || '. Tap to clock in.'
            end,
            '/app/timeclock',
            jsonb_build_object('shift_start', m.start_at),
            'clockin_reminder_20:' || r.workspace_id::text || ':' || m.user_id::text
              || ':' || to_char(m.start_at, 'YYYYMMDDHH24MI')
          );
          -- manager heads-up (once per employee/shift)
          for mgr in
            select auth_user_id
              from public.workspace_members
             where workspace_id = r.workspace_id and active
               and role in ('owner', 'manager')
               and auth_user_id is not null and auth_user_id <> m.user_id
          loop
            v_el := public.notify_ui_locale(r.workspace_id, mgr.auth_user_id) = 'el';
            perform public.notify_enqueue(
              r.workspace_id, mgr.auth_user_id, 'clockin_reminder_20_manager',
              case when v_el then 'Βάρδια ξεκινάει σύντομα'
                   else 'Shift starting soon' end,
              case when v_el
                then coalesce(m.display_name, 'Ένα μέλος της ομάδας')
                     || ' ξεκινάει στις ' || v_label
                     || ' και δεν έχει κάνει ακόμα έναρξη βάρδιας.'
                else coalesce(m.display_name, 'A team member')
                     || ' starts at ' || v_label || ' and has not clocked in yet.'
              end,
              '/app/attendance',
              jsonb_build_object('user_id', m.user_id, 'shift_start', m.start_at),
              'clockin_reminder_20_manager:' || r.workspace_id::text || ':' || m.user_id::text
                || ':' || mgr.auth_user_id::text || ':' || to_char(m.start_at, 'YYYYMMDDHH24MI')
            );
          end loop;
        end if;
      end if;
      -- employee reminder: 10 minutes before shift start (window 8–12)
      if v_mins_to_start between 8 and 12 then
        if not exists (
          select 1 from public.attendance_entries a
           where a.workspace_id = r.workspace_id and a.user_id = m.user_id
             and a.work_date = v_today and a.clock_in is not null
        ) then
          v_el := public.notify_ui_locale(r.workspace_id, m.user_id) = 'el';
          perform public.notify_enqueue(
            r.workspace_id, m.user_id, 'clockin_reminder_10',
            case when v_el then 'Η βάρδιά σου ξεκινάει σε 10 λεπτά'
                 else 'Shift starting in 10 minutes' end,
            case when v_el
              then 'Η βάρδιά σου ξεκινάει στις ' || v_label || '. Πάτα για έναρξη βάρδιας.'
              else 'Your shift starts at ' || v_label || '. Tap to clock in.'
            end,
            '/app/timeclock',
            jsonb_build_object('shift_start', m.start_at),
            'clockin_reminder_10:' || r.workspace_id::text || ':' || m.user_id::text
              || ':' || to_char(m.start_at, 'YYYYMMDDHH24MI')
          );
        end if;
      end if;
    end loop;
  end loop;
end;
$$;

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
    select distinct workspace_id from public.workspace_members where active
  loop
    v_tz := public.notify_workspace_tz(w.workspace_id);
    v_local := now() at time zone v_tz;
    -- daily at 09:00 local, summarising yesterday
    if extract(hour from v_local) <> 9 then
      continue;
    end if;
    v_yesterday := v_local::date - 1;
    select count(*) into v_count
      from public.attendance_exceptions e
     where e.workspace_id = w.workspace_id
       and e.work_date = v_yesterday and e.status = 'open';
    if v_count = 0 then
      continue;
    end if;
    for m in
      select auth_user_id as uid
        from public.workspace_members
       where workspace_id = w.workspace_id and active
         and role in ('owner', 'manager') and auth_user_id is not null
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
revoke all on function public.notify_clockin_reminders() from public, anon, authenticated;
revoke all on function public.attendance_review_digest_tick() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;

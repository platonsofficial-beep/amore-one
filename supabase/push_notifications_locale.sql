-- =====================================================================
-- MANUAL EXECUTION ONLY — NOT APPLIED. Run only after Platon approves.
-- Project: ONE (Supabase mndttehmvkgenylxvjzj)
--
-- Push notifications in the reader's language.
--
-- Why: notification title/body are written by SQL triggers in English and
-- stored as text. The in-app bell re-words known templates client-side
-- (src/lib/pushNotifications.js localizeNotificationText), but a push on
-- the phone lock screen shows the stored English text. This file:
--   1. adds workspace_members.ui_locale (the language each person reads;
--      the app syncs it via set_my_ui_locale — see
--      src/services/uiLocaleService.js, which is a no-op until this runs);
--   2. adds notify_ui_locale(user) for trigger functions;
--   3. replaces the notification trigger functions that live in this repo
--      (notify_operations_events.sql, attendance_hours_review.sql) with
--      locale-aware versions. Behaviour is otherwise identical; English
--      recipients get exactly the previous text. User-typed titles/names
--      stay as written.
--
-- NOT covered, because their definitions are not in this repo (they exist
-- only in the live database): clock-in reminders
-- (clockin_reminder_10/20, clockin_reminder_20_manager), schedule
-- published (notify_on_schedule_published), time-clock requests and chat
-- notifications. Their pushes stay English until someone dumps those
-- function definitions (pg_get_functiondef) into the repo and applies the
-- same notify_ui_locale pattern. The bell already localizes the known
-- clock-in templates client-side.
-- Also not covered: the online-reservation push title ('Online
-- reservation') is written inside the large public-booking RPC
-- (online_booking_step2.sql); its body is name · party · time, which has
-- no English words, and the bell localizes the title.
--
-- Safe order: deploy the app first (sync is a no-op without the RPC),
-- then run this file. Until a person next opens the app, ui_locale is
-- null and they keep getting English — same as today.
-- Idempotent. Rollback: re-run notify_operations_events.sql and
-- attendance_hours_review.sql; optionally drop the column/RPCs below.
-- =====================================================================

begin;

-- 1. Per-person language -------------------------------------------------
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

-- The language a notification recipient reads ('en' until they sync).
create or replace function public.notify_ui_locale(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when bool_or(wm.ui_locale = 'el') then 'el' else 'en' end
    from public.workspace_members wm
   where wm.auth_user_id = p_user;
$$;

revoke all on function public.notify_ui_locale(uuid) from public, anon, authenticated;

-- 2. Operations notifications (from notify_operations_events.sql) --------
create or replace function public.notify_on_announcement_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare u uuid;
begin
  if new.workspace_id is null or new.active is false then return null; end if;
  if new.starts_at is not null and new.starts_at > now() then return null; end if;
  if new.ends_at is not null and new.ends_at <= now() then return null; end if;

  for u in select * from public.notify_operations_recipients(new.workspace_id, coalesce(new.audience, 'all'), true)
  loop
    if u is distinct from auth.uid() and u is distinct from new.created_by then
      perform public.notify_enqueue(new.workspace_id, u, 'announcement',
        case
          when public.notify_ui_locale(u) = 'el' and new.priority = 'urgent' then 'Επείγουσα ανακοίνωση'
          when public.notify_ui_locale(u) = 'el' then 'Νέα ανακοίνωση'
          when new.priority = 'urgent' then 'Urgent announcement'
          else 'New announcement'
        end,
        coalesce(nullif(btrim(new.title), ''),
          case when public.notify_ui_locale(u) = 'el' then 'Ανακοίνωση' else 'Announcement' end),
        '/',
        jsonb_build_object('view', 'announcement', 'announcement_id', new.id),
        'an:' || new.id || ':' || u);
    end if;
  end loop;
  return null;
end $$;

create or replace function public.notify_on_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  u uuid;
  v_dept text;
begin
  if new.status = 'completed' or new.checklist_item_id is not null then return null; end if;

  if new.assigned_to is not null then
    if tg_op = 'UPDATE' and old.assigned_to is not distinct from new.assigned_to then return null; end if;
    for u in select wm.auth_user_id from public.workspace_members wm
             where wm.workspace_id = new.workspace_id and wm.employee_id = new.assigned_to
               and wm.auth_user_id is not null
               and wm.disabled_at is null and wm.account_deleted_at is null
    loop
      if u is distinct from auth.uid() then
        perform public.notify_enqueue(new.workspace_id, u, 'task_assigned',
          case when public.notify_ui_locale(u) = 'el' then 'Νέα εργασία για εσένα' else 'New task for you' end,
          new.title || case
            when new.due_time is null then ''
            when public.notify_ui_locale(u) = 'el' then ' · έως ' || to_char(new.due_time, 'HH24:MI')
            else ' · due ' || to_char(new.due_time, 'HH24:MI')
          end,
          '/', jsonb_build_object('view', 'tasks', 'task_id', new.id),
          'ta:' || new.id || ':' || u);
      end if;
    end loop;
    return null;
  end if;

  if tg_op <> 'INSERT' then return null; end if;
  v_dept := lower(coalesce(new.category, ''));

  for u in
    select * from public.notify_operations_recipients(new.workspace_id, v_dept, false)
    where v_dept in ('bar', 'service', 'kitchen')
    union
    select * from public.notify_operations_recipients(new.workspace_id, 'all', true)
    where v_dept not in ('bar', 'service', 'kitchen')
  loop
    if u is distinct from auth.uid() and u is distinct from new.created_by then
      perform public.notify_enqueue(new.workspace_id, u, 'task_new',
        case
          when v_dept in ('bar', 'service', 'kitchen') and public.notify_ui_locale(u) = 'el'
            then 'Νέα εργασία για ' || case v_dept
              when 'bar' then 'Μπαρ'
              when 'service' then 'Σερβίρισμα'
              else 'Κουζίνα'
            end
          when v_dept in ('bar', 'service', 'kitchen') then 'New task for ' || initcap(v_dept)
          when public.notify_ui_locale(u) = 'el' then 'Νέα εργασία'
          else 'New task'
        end,
        new.title || case
          when new.due_time is null then ''
          when public.notify_ui_locale(u) = 'el' then ' · έως ' || to_char(new.due_time, 'HH24:MI')
          else ' · due ' || to_char(new.due_time, 'HH24:MI')
        end,
        '/',
        jsonb_build_object('view', 'tasks', 'task_id', new.id),
        'tn:' || new.id || ':' || u);
    end if;
  end loop;
  return null;
end $$;

create or replace function public.notify_on_checklist_run_started()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  u uuid;
  v_steps int;
  v_today date := (now() at time zone 'Europe/Nicosia')::date;
begin
  for r in
    select run.id, run.workspace_id, run.title, run.template_id, t.name as template_name, t.department, t.created_by
    from (select distinct run_id from new_steps) ns
    join public.operations_checklist_runs run on run.id = ns.run_id
    left join public.operations_checklist_templates t on t.id = run.template_id
    where run.operations_task_id is null
      and run.status = 'pending'
      and run.due_date = v_today
  loop
    select count(*) into v_steps from public.operations_checklist_run_steps where run_id = r.id;

    for u in
      select distinct wm.auth_user_id
      from public.operations_checklist_run_steps s
      join public.workspace_members wm on wm.workspace_id = r.workspace_id and wm.employee_id = s.assigned_to
      where s.run_id = r.id and wm.auth_user_id is not null
        and wm.disabled_at is null and wm.account_deleted_at is null
    union
      select x from public.notify_operations_recipients(r.workspace_id, lower(coalesce(r.department, 'service')), false) x
      where not exists (select 1 from public.operations_checklist_run_steps s2
                        where s2.run_id = r.id and s2.assigned_to is not null)
    loop
      if u is distinct from auth.uid() then
        perform public.notify_enqueue(r.workspace_id, u, 'checklist_started',
          case when public.notify_ui_locale(u) = 'el' then 'Λίστα ελέγχου: ' else 'Checklist: ' end
            || coalesce(nullif(btrim(r.template_name), ''), nullif(btrim(r.title), ''),
                 case when public.notify_ui_locale(u) = 'el' then 'Λίστα ελέγχου' else 'Checklist' end),
          case
            when public.notify_ui_locale(u) = 'el'
              then 'Για σήμερα · ' || v_steps || case when v_steps = 1 then ' βήμα' else ' βήματα' end
            else 'For today · ' || v_steps || case when v_steps = 1 then ' step' else ' steps' end
          end,
          '/',
          jsonb_build_object('view', 'checklist', 'run_id', r.id, 'template_id', r.template_id),
          'cr:' || r.id || ':' || u);
      end if;
    end loop;
  end loop;
  return null;
end $$;

-- 3. Hours-review notifications (from attendance_hours_review.sql) --------
create or replace function public.attendance_notify_unscheduled_clock_out()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_workspace uuid;
  v_member uuid;
  v_unscheduled boolean;
  v_in timestamptz;
  v_out timestamptz;
  v_name text;
  v_actor uuid;
  v_tz text;
  v_in_label text;
  v_out_label text;
  v_user uuid;
begin
  v_id := new.id;
  v_workspace := new.workspace_id;
  v_member := new.member_id;
  v_unscheduled := coalesce(new.is_unscheduled, new.shift_id is null);
  v_in := new.clock_in_at;
  v_out := new.clock_out_at;

  if tg_op <> 'UPDATE' then
    return null;
  end if;
  if old.clock_out_at is not null or v_out is null or not v_unscheduled then
    return null;
  end if;

  select coalesce(nullif(wm.display_name, ''), 'A team member'), wm.auth_user_id
    into v_name, v_actor
  from public.workspace_members wm
  where wm.id = v_member;

  select coalesce(
    (select s.timezone from public.workspace_attendance_settings s where s.workspace_id = v_workspace),
    (select wp.timezone from public.workspace_profiles wp where wp.workspace_id = v_workspace limit 1),
    'Europe/Nicosia'
  ) into v_tz;

  v_in_label := to_char(v_in at time zone v_tz, 'HH24:MI');
  v_out_label := to_char(v_out at time zone v_tz, 'HH24:MI');

  for v_user in
    select mgr from public.notify_attendance_manager_users(v_workspace) as mgr
  loop
    if v_user is distinct from v_actor then
      perform public.notify_enqueue(
        v_workspace,
        v_user,
        'hours_review_unscheduled',
        case when public.notify_ui_locale(v_user) = 'el' then 'Ώρες για έλεγχο' else 'Hours to review' end,
        case
          when public.notify_ui_locale(v_user) = 'el' then
            (case when coalesce(v_name, 'A team member') = 'A team member'
               then 'Ένα μέλος της ομάδας' else v_name end)
            || ' δούλεψε ' || v_in_label || '–' || v_out_label
            || ' χωρίς προγραμματισμένη βάρδια. Πάτα για αποδοχή ή απόρριψη.'
          else
            coalesce(v_name, 'A team member') || ' worked ' || v_in_label || '–' || v_out_label
            || ' without a scheduled shift. Tap to accept or decline.'
        end,
        '/',
        jsonb_build_object('view', 'attendance', 'tab', 'hours', 'entry_id', v_id),
        'hours-unscheduled:' || v_id::text || ':' || v_user::text
      );
    end if;
  end loop;
  return null;
end;
$$;

create or replace function public.attendance_review_digest_tick()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ws uuid;
  v_open int;
  v_last timestamptz;
  v_pending int;
  v_unsched int;
  v_day date;
  v_label text;
  v_label_el text;
  v_user uuid;
begin
  for v_ws in select w.id from public.workspaces w loop
    select count(*)::int into v_open
    from public.attendance_entries e
    where e.workspace_id = v_ws and e.clock_out_at is null;
    if coalesce(v_open, 0) > 0 then
      continue;
    end if;

    select max(e.clock_out_at) into v_last
    from public.attendance_entries e
    where e.workspace_id = v_ws
      and e.clock_out_at is not null
      and e.clock_out_at >= now() - interval '4 days';
    if v_last is null or v_last > now() - interval '20 minutes' then
      continue;
    end if;

    select count(*)::int,
           count(*) filter (where e.is_unscheduled)::int,
           max(e.work_date)
      into v_pending, v_unsched, v_day
    from public.attendance_entries e
    where e.workspace_id = v_ws
      and e.review_status = 'pending'
      and e.clock_out_at is not null
      and e.work_date >= (current_date - 4);
    if coalesce(v_pending, 0) = 0 or v_day is null then
      continue;
    end if;

    v_label := to_char(v_day, 'DD Mon');
    v_label_el := to_char(v_day, 'DD') || ' ' || case extract(month from v_day)::int
      when 1 then 'Ιαν' when 2 then 'Φεβ' when 3 then 'Μαρ' when 4 then 'Απρ'
      when 5 then 'Μαΐ' when 6 then 'Ιουν' when 7 then 'Ιουλ' when 8 then 'Αυγ'
      when 9 then 'Σεπ' when 10 then 'Οκτ' when 11 then 'Νοε' else 'Δεκ'
    end;
    for v_user in
      select mgr from public.notify_attendance_manager_users(v_ws) as mgr
    loop
      perform public.notify_enqueue(
        v_ws,
        v_user,
        'hours_review_digest',
        case when public.notify_ui_locale(v_user) = 'el' then 'Ώρες για έλεγχο' else 'Hours to review' end,
        case
          when public.notify_ui_locale(v_user) = 'el' then
            v_pending::text
            || case when v_pending = 1 then ' εγγραφή για ' else ' εγγραφές για ' end
            || v_label_el || ' (' || coalesce(v_unsched, 0)::text || ' χωρίς πρόγραμμα)'
          else
            v_pending::text || ' entries for ' || v_label
            || ' (' || coalesce(v_unsched, 0)::text || ' unscheduled)'
        end,
        '/',
        jsonb_build_object('view', 'attendance', 'tab', 'hours'),
        'hours-digest:' || v_ws::text || ':' || v_user::text || ':' || to_char(current_date, 'YYYY-MM-DD')
      );
    end loop;
  end loop;
end;
$$;

revoke all on function public.notify_on_announcement_created() from public, anon, authenticated;
revoke all on function public.notify_on_task_assigned() from public, anon, authenticated;
revoke all on function public.notify_on_checklist_run_started() from public, anon, authenticated;
revoke all on function public.attendance_notify_unscheduled_clock_out() from public, anon, authenticated;
revoke all on function public.attendance_review_digest_tick() from public, anon, authenticated;

commit;

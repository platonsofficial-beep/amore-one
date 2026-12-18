-- =============================================================================
-- Package E — Server-side double-booking guard for reservations
-- (PREPARATION ONLY, Platon approves before applying)
-- =============================================================================
-- Problem: table conflicts were checked only in the browser UI
-- (src/lib/reservationTableOptions.js). Two hosts saving at the same moment,
-- or any direct API insert, could put two parties on the same table at the
-- same time. The insert itself was blind.
--
-- Time model (mirrors the client exactly):
--   * A reservation blocks its table from its seating's start_time for the
--     seating's duration_minutes when seating_id is set
--     (resolveReservationBlockedInterval), otherwise from reservation_time
--     for the default 120 minutes. A 15-minute turnover buffer is added.
--   * Times before 06:00 belong to the previous service day, so they are
--     shifted +24h before comparing (SERVICE_DAY_EARLY_MORNING_CUTOFF).
--   * Occupying statuses = everything except the terminal ones
--     (Checked Out / Cancelled / Not Shown / Rejected, incl. legacy aliases
--     Completed / No Show / cancelled / ...). Pending and Not Confirmed DO
--     occupy, same as the UI.
--   * Table assignment lives in notes after '@@SEATING@@' as JSON
--     {assignedUnits:[{id,label,...}]}; table_number ("T5", "T5 + T6") is
--     the fallback for rows without the marker. Units match by normalized
--     key (id or label, "Table 5" / "T5" / "5" all normalize to "5"),
--     mirroring normalizeUnitKey in src/lib/seatingAssignment.js.
--
-- Existing overlaps must not block unrelated edits: the trigger only checks
--   * INSERT, or
--   * UPDATE that changes date, time, seating, table assignment, or moves
--     the row from a terminal status back to an occupying one.
-- Editing the guest name / phone / notes of an already-overlapping legacy
-- row keeps working. Fixing one side of an overlap also works, because the
-- check compares against other rows only.
--
-- Concurrency: an advisory transaction lock per workspace+date serializes
-- writers for that service day, so two simultaneous inserts cannot both
-- pass the check.
--
-- Error contract (client: src/lib/reservationConflict.js):
--   SQLSTATE P0001, message 'reservation_table_conflict',
--   DETAIL = JSON {"table":"T5","time":"19:00","date":"2026-12-24",
--                  "guestName":"..."} of the existing booking.
--
-- DEPLOY ORDER:
--   1. Deploy the Package E client first (it already understands the error
--      and shows a clear EL/EN message; without this SQL nothing changes).
--   2. Apply THIS file. From then on the database refuses double-bookings.
--   Re-running: idempotent (create or replace + drop trigger if exists).
--
-- Known limit: per-weekday seating hours (day_hours) are not read here; the
-- seating's base start_time/duration are used, same as a seating saved
-- without day hours. If day_hours goes live with very different starts,
-- revisit reservation_blocked_window() to call seating_day_bounds().
--
-- Rollback:
--   drop trigger if exists reservations_table_conflict_guard
--     on public.reservations;
--   drop function if exists public.reservations_table_conflict_guard();
--   drop function if exists public.reservation_blocked_window(uuid, text);
--   drop function if exists public.reservation_unit_keys(text, text);
--   drop function if exists public.reservation_unit_key(text);
--   drop function if exists public.reservation_status_occupies(text);
-- =============================================================================

begin;

-- Normalized unit key, mirroring normalizeUnitKey (seatingAssignment.js).
create or replace function public.reservation_unit_key(p_value text)
returns text
language plpgsql immutable
as $$
declare
  v_raw text := lower(btrim(coalesce(p_value, '')));
  v_num text;
begin
  if v_raw = '' then
    return '';
  end if;
  v_num := (regexp_match(v_raw, '(?:^|[^0-9a-z])t(?:able)?[\s\-_#]*([0-9]+)(?:[^0-9]|$)'))[1];
  if v_num is null then
    v_num := (regexp_match(v_raw, '^([0-9]+)$'))[1];
  end if;
  if v_num is not null then
    return v_num;
  end if;
  return regexp_replace(
    regexp_replace(
      regexp_replace(v_raw, '^table[\s\-_]*', ''),
      '^bar[\s\-_]*', ''),
    '^t(?=[0-9])', '');
end;
$$;

-- All normalized keys for a reservation's assigned units (id + label each).
create or replace function public.reservation_unit_keys(p_notes text, p_table_number text)
returns text[]
language plpgsql immutable
as $$
declare
  v_keys text[] := array[]::text[];
  v_marker constant text := '@@SEATING@@';
  v_pos int;
  v_payload jsonb;
  v_unit jsonb;
  v_part text;
  v_key text;
begin
  v_pos := position(v_marker in coalesce(p_notes, ''));
  if v_pos > 0 then
    begin
      v_payload := btrim(substring(p_notes from v_pos + length(v_marker)))::jsonb;
    exception when others then
      v_payload := null;
    end;
    if v_payload is not null and jsonb_typeof(v_payload -> 'assignedUnits') = 'array' then
      for v_unit in select value from jsonb_array_elements(v_payload -> 'assignedUnits')
      loop
        foreach v_part in array array[v_unit ->> 'id', v_unit ->> 'label']
        loop
          v_key := public.reservation_unit_key(v_part);
          if v_key <> '' and not (v_key = any (v_keys)) then
            v_keys := v_keys || v_key;
          end if;
        end loop;
      end loop;
    end if;
  end if;

  if coalesce(array_length(v_keys, 1), 0) = 0 then
    foreach v_part in array string_to_array(coalesce(p_table_number, ''), '+')
    loop
      v_key := public.reservation_unit_key(v_part);
      if v_key <> '' and not (v_key = any (v_keys)) then
        v_keys := v_keys || v_key;
      end if;
    end loop;
  end if;

  return v_keys;
end;
$$;

-- Terminal statuses free the table; everything else occupies it.
create or replace function public.reservation_status_occupies(p_status text)
returns boolean
language sql immutable
as $$
  select lower(btrim(coalesce(p_status, 'Pending'))) not in (
    'checked out', 'cancelled', 'not shown', 'rejected',
    'completed', 'finished', 'departed', 'closed', 'no show'
  );
$$;

-- Blocked window in service-day minutes: [start, end) incl. 15 min buffer.
-- Seating start/duration win over the reservation time, like the client.
create or replace function public.reservation_blocked_window(
  p_seating_id uuid,
  p_reservation_time text
)
returns table (start_minute int, end_minute int)
language plpgsql stable
as $$
declare
  v_start_text text;
  v_duration int := 120;
  v_match text[];
  v_start int;
begin
  if p_seating_id is not null then
    select s.start_time, s.duration_minutes
      into v_start_text, v_duration
      from public.reservation_seatings s
     where s.id = p_seating_id;
    v_duration := greatest(15, least(coalesce(v_duration, 120), 480));
  end if;
  if nullif(btrim(coalesce(v_start_text, '')), '') is null then
    v_start_text := p_reservation_time;
    v_duration := 120;
  end if;

  v_match := regexp_match(btrim(coalesce(v_start_text, '')), '^([0-9]{1,2}):([0-9]{2})');
  if v_match is null then
    return;
  end if;
  v_start := v_match[1]::int * 60 + v_match[2]::int;
  if v_start >= 1440 then
    return;
  end if;
  if v_start < 360 then
    v_start := v_start + 1440;
  end if;

  start_minute := v_start;
  end_minute := v_start + v_duration + 15;
  return next;
end;
$$;

create or replace function public.reservations_table_conflict_guard()
returns trigger
language plpgsql
as $$
declare
  v_keys text[];
  v_window record;
  v_conflict record;
  v_table_label text;
begin
  if not public.reservation_status_occupies(new.status) then
    return new;
  end if;

  -- Unrelated edits of legacy rows must keep working even if the row
  -- already overlaps another booking from before this guard existed.
  if tg_op = 'UPDATE'
     and public.reservation_status_occupies(old.status)
     and new.reservation_date is not distinct from old.reservation_date
     and new.reservation_time::text is not distinct from old.reservation_time::text
     and new.seating_id is not distinct from old.seating_id
     and new.table_number is not distinct from old.table_number
     and public.reservation_unit_keys(new.notes, new.table_number)
         = public.reservation_unit_keys(old.notes, old.table_number)
  then
    return new;
  end if;

  v_keys := public.reservation_unit_keys(new.notes, new.table_number);
  if coalesce(array_length(v_keys, 1), 0) = 0 then
    return new;
  end if;

  select * into v_window
    from public.reservation_blocked_window(new.seating_id, new.reservation_time::text);
  if v_window.start_minute is null then
    return new;
  end if;

  -- Serialize writers for this workspace + service day.
  perform pg_advisory_xact_lock(
    hashtext('reservation-table:' || new.workspace_id::text || ':' || new.reservation_date::text)
  );

  select r.guest_name,
         r.reservation_time::text as existing_time,
         r.table_number as existing_table,
         r.notes as existing_notes
    into v_conflict
    from public.reservations r
    cross join lateral public.reservation_blocked_window(
      r.seating_id, r.reservation_time::text
    ) w
   where r.workspace_id = new.workspace_id
     and r.reservation_date = new.reservation_date
     and r.id <> new.id
     and public.reservation_status_occupies(r.status)
     and public.reservation_unit_keys(r.notes, r.table_number) && v_keys
     and w.start_minute < v_window.end_minute
     and v_window.start_minute < w.end_minute
   order by r.created_at
   limit 1;

  if found then
    v_table_label := coalesce(
      nullif(btrim(new.table_number), ''),
      nullif(btrim(v_conflict.existing_table), ''),
      'T' || v_keys[1]
    );
    raise exception 'reservation_table_conflict'
      using errcode = 'P0001',
            detail = jsonb_build_object(
              'table', v_table_label,
              'time', substring(coalesce(v_conflict.existing_time, ''), 1, 5),
              'date', new.reservation_date::text,
              'guestName', coalesce(v_conflict.guest_name, '')
            )::text;
  end if;

  return new;
end;
$$;

drop trigger if exists reservations_table_conflict_guard on public.reservations;
create trigger reservations_table_conflict_guard
  before insert or update on public.reservations
  for each row
  execute function public.reservations_table_conflict_guard();

commit;

-- =============================================================================
-- Verification (run after applying, in a transaction you roll back)
-- =============================================================================
-- insert into public.reservations
--   (workspace_id, guest_name, reservation_date, reservation_time,
--    party_size, table_number, status)
-- values ('<workspace>', 'Conflict A', current_date + 30, '19:00', 2, 'T5', 'Confirmed');
-- -- Second insert must FAIL with reservation_table_conflict:
-- insert into public.reservations
--   (workspace_id, guest_name, reservation_date, reservation_time,
--    party_size, table_number, status)
-- values ('<workspace>', 'Conflict B', current_date + 30, '20:00', 2, 'T5', 'Confirmed');
-- -- Same table after the window + buffer (19:00 + 120 + 15 = 21:15) must pass,
-- -- and a cancelled row must not block:
-- update public.reservations set status = 'Cancelled' where guest_name = 'Conflict A';

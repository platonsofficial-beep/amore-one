-- =============================================================================
-- Package E — Manual (staff) bookings consume the online covers caps
-- (PREPARATION ONLY, Platon approves before applying)
-- =============================================================================
-- Problem: every cap check in the public booking RPCs counted only
-- source = 'online' rows (online_booking_step2.sql get_public_availability
-- and create_public_reservation). A host could fill the room by phone and
-- the guest page would still sell the full online capacity on top.
--
-- Fix: the caps now count every occupying reservation for the day:
--   * daily cap     — all sources that date;
--   * seating cap   — all sources in that seating (seating_id match, or a
--                     manual booking with no seating whose time falls
--                     inside the seating window);
--   * area cap      — online rows for the area, plus manual rows whose
--                     stored area label matches the area (manual rows have
--                     online_area_id = '').
-- Terminal statuses (Cancelled / Not Shown / Rejected / No Show) stay
-- excluded, exactly as before. Checked Out still counts, as before: the
-- cover was used that day.
--
-- WHY A PATCH INSTEAD OF REDEFINING THE FUNCTIONS:
-- The live definitions may carry fixes that are not in this repo
-- (online_booking_reservation_time.sql, reservation_seating_day_hours.sql
-- and venue_*.sql all redefine parts of this surface, and which of them
-- are applied live is NOT verified). Copying ~600 lines from
-- online_booking_step2.sql over the live functions could silently undo a
-- live fix. This file instead rewrites only the exact cap-counting
-- fragments inside the CURRENT live definitions and FAILS LOUDLY, changing
-- nothing, if a fragment is not found exactly as expected. That failure
-- means: dump the live definitions first
--   select pg_get_functiondef(oid) from pg_proc
--    where proname in ('get_public_availability','create_public_reservation');
-- and adapt this file before applying.
--
-- VERIFY BEFORE APPLYING (unknowns):
--   1. Is online_booking_step2.sql the live version of these two RPCs?
--      (The query above answers it; the fragments below are from step2.)
--   2. reservation_time type: the seating-window fallback casts it to text
--      and regex-guards it, so both `time` and `text` columns work.
--
-- DEPLOY ORDER: no client change. Apply any time after Platon approves;
-- guest availability simply starts reflecting manual bookings.
-- Re-running: idempotent (the 'one-manual-covers' marker is detected).
--
-- Rollback: supabase/online_booking_manual_covers_rollback.sql
-- (inverse fragment rewrites, same loud-failure guard).
-- =============================================================================

begin;

do $$
declare
  v_def text;
  v_new text;
  v_count int;
begin
  ---------------------------------------------------------------------------
  -- get_public_availability: daily + seating + area counts
  ---------------------------------------------------------------------------
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'get_public_availability'
   limit 1;
  if v_def is null then
    raise exception 'one-manual-covers: get_public_availability not found; nothing changed';
  end if;

  if position('one-manual-covers' in v_def) = 0 then
    v_new := v_def;

    -- Daily cap: count manual bookings too.
    v_new := replace(v_new,
      'and r.source = ''online''',
      'and true /* one-manual-covers */');
    -- Seating cap: seating match, or manual custom-time inside the window.
    v_new := replace(v_new,
      'and r.seating_id = s.id',
      'and (r.seating_id = s.id or (r.seating_id is null'
      || ' and r.reservation_time::text ~ ''^[0-9]{1,2}:[0-9]{2}'''
      || ' and substring(r.reservation_time::text, 1, 5)::time >= b.start_at'
      || ' and substring(r.reservation_time::text, 1, 5)::time < b.end_at))'
      || ' /* one-manual-covers-seating */');
    -- Area cap: manual rows match by stored area label.
    v_new := replace(v_new,
      'and r.online_area_id = floor->>''id''',
      'and (r.online_area_id = floor->>''id'''
      || ' or (coalesce(r.online_area_id, '''') = '''''
      || ' and lower(btrim(r.area)) = lower(btrim(coalesce(floor->>''label'', '''')))))'
      || ' /* one-manual-covers-area */');

    if v_new = v_def
       or position('one-manual-covers-seating' in v_new) = 0
       or position('one-manual-covers-area' in v_new) = 0
       or position('source = ''online''' in v_new) > 0 then
      raise exception 'one-manual-covers: get_public_availability fragments not found as expected; nothing changed. Dump the live definition and adapt.';
    end if;
    execute v_new;
  end if;

  ---------------------------------------------------------------------------
  -- create_public_reservation: seating + area + daily counts
  ---------------------------------------------------------------------------
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'create_public_reservation'
   limit 1;
  if v_def is null then
    raise exception 'one-manual-covers: create_public_reservation not found; nothing changed';
  end if;

  if position('one-manual-covers' in v_def) = 0 then
    v_new := v_def;

    v_new := replace(v_new,
      'and source = ''online''',
      'and true /* one-manual-covers */');
    v_new := replace(v_new,
      'and seating_id = v_assigned.id',
      'and (seating_id = v_assigned.id or (seating_id is null'
      || ' and reservation_time::text ~ ''^[0-9]{1,2}:[0-9]{2}'''
      || ' and substring(reservation_time::text, 1, 5)::time >= v_day_start'
      || ' and substring(reservation_time::text, 1, 5)::time < v_day_end))'
      || ' /* one-manual-covers-seating */');
    v_new := replace(v_new,
      'and online_area_id = v_area',
      'and (online_area_id = v_area'
      || ' or (coalesce(online_area_id, '''') = '''''
      || ' and lower(btrim(area)) = lower(btrim(coalesce(v_area_label, '''')))))'
      || ' /* one-manual-covers-area */');

    if v_new = v_def
       or position('one-manual-covers-seating' in v_new) = 0
       or position('one-manual-covers-area' in v_new) = 0
       or position('source = ''online''' in v_new) > 0 then
      raise exception 'one-manual-covers: create_public_reservation fragments not found as expected; nothing changed. Dump the live definition and adapt.';
    end if;
    execute v_new;
  end if;
end $$;

commit;

-- =============================================================================
-- Verification (after applying)
-- =============================================================================
-- select proname, position('one-manual-covers' in pg_get_functiondef(oid)) > 0
--        as manual_covers_counted
--   from pg_proc
--  where proname in ('get_public_availability', 'create_public_reservation');
-- Then: add a manual booking that fills a seating's online capacity and
-- confirm the guest page shows that seating as full.

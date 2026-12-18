-- =============================================================================
-- Rollback for online_booking_manual_covers.sql (Package E)
-- Restores the online-only cap counting by inverse fragment rewrites.
-- Fails loudly, changing nothing, if the patched fragments are not found.
-- Idempotent: a definition without the marker is left alone.
-- =============================================================================

begin;

do $$
declare
  v_def text;
  v_new text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'get_public_availability'
   limit 1;
  if v_def is not null and position('one-manual-covers' in v_def) > 0 then
    v_new := v_def;
    v_new := replace(v_new,
      'and (r.online_area_id = floor->>''id'''
      || ' or (coalesce(r.online_area_id, '''') = '''''
      || ' and lower(btrim(r.area)) = lower(btrim(coalesce(floor->>''label'', '''')))))'
      || ' /* one-manual-covers-area */',
      'and r.online_area_id = floor->>''id''');
    v_new := replace(v_new,
      'and (r.seating_id = s.id or (r.seating_id is null'
      || ' and r.reservation_time::text ~ ''^[0-9]{1,2}:[0-9]{2}'''
      || ' and substring(r.reservation_time::text, 1, 5)::time >= b.start_at'
      || ' and substring(r.reservation_time::text, 1, 5)::time < b.end_at))'
      || ' /* one-manual-covers-seating */',
      'and r.seating_id = s.id');
    v_new := replace(v_new,
      'and true /* one-manual-covers */',
      'and r.source = ''online''');
    if position('one-manual-covers' in v_new) > 0 then
      raise exception 'one-manual-covers rollback: fragments not found as expected; nothing changed';
    end if;
    execute v_new;
  end if;

  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'create_public_reservation'
   limit 1;
  if v_def is not null and position('one-manual-covers' in v_def) > 0 then
    v_new := v_def;
    v_new := replace(v_new,
      'and (online_area_id = v_area'
      || ' or (coalesce(online_area_id, '''') = '''''
      || ' and lower(btrim(area)) = lower(btrim(coalesce(v_area_label, '''')))))'
      || ' /* one-manual-covers-area */',
      'and online_area_id = v_area');
    v_new := replace(v_new,
      'and (seating_id = v_assigned.id or (seating_id is null'
      || ' and reservation_time::text ~ ''^[0-9]{1,2}:[0-9]{2}'''
      || ' and substring(reservation_time::text, 1, 5)::time >= v_day_start'
      || ' and substring(reservation_time::text, 1, 5)::time < v_day_end))'
      || ' /* one-manual-covers-seating */',
      'and seating_id = v_assigned.id');
    v_new := replace(v_new,
      'and true /* one-manual-covers */',
      'and source = ''online''');
    if position('one-manual-covers' in v_new) > 0 then
      raise exception 'one-manual-covers rollback: fragments not found as expected; nothing changed';
    end if;
    execute v_new;
  end if;
end $$;

commit;

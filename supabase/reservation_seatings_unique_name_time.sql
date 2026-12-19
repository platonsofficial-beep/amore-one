-- NOT APPLIED — proposal only, needs Platon's explicit approval and a
-- live-DB check first. Prepared 2026-12-19 for the duplicate «Dinner 1».
--
-- Why: reservation_seatings has no uniqueness guard, so the same seating
-- (same workspace + name + start time) could be inserted twice. The app now
-- refuses duplicates at creation/edit time and guards double submits, but
-- only the database can guarantee it for every path.
--
-- BEFORE applying:
--   1. Find existing duplicates (read-only):
--        select workspace_id, lower(btrim(name)) as name, start_time,
--               count(*), array_agg(id order by created_at) as ids,
--               array_agg(created_at order by created_at) as created
--        from public.reservation_seatings
--        group by workspace_id, lower(btrim(name)), start_time
--        having count(*) > 1;
--   2. For each duplicate pair, check reservations attached to each id
--      (select seating_id, count(*) from public.reservations
--       where seating_id in (...) group by seating_id),
--      move reservations to the seating that stays, then delete the extra
--      seating — only with Platon's explicit OK per row.
--   3. Only then create the index below; it will fail while duplicates exist,
--      which is the intended safety check.
--
-- Note: this makes same name + same start time impossible per workspace,
-- matching the app rule. Same name at a different time stays allowed.

create unique index if not exists reservation_seatings_workspace_name_time_unique
  on public.reservation_seatings (workspace_id, lower(btrim(name)), start_time);

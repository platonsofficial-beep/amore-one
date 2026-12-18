-- =============================================================================
-- Package C — Suppliers as ONE set (PREPARATION ONLY, do not auto-run)
-- =============================================================================
-- Problem: legacy suppliers with workspace_id IS NULL are invisible under the
-- production RLS policies (suppliers_rls_policies.sql: SELECT requires
-- is_workspace_member(workspace_id), which is false for NULL). The client now
-- merges workspace + legacy rows, but RLS still hides NULL rows, so the
-- backfill below is required before real data goes in.
--
-- This file is the Package C entry point. The detailed, already-reviewed
-- backfill lives in supabase/suppliers_workspace_backfill.sql and does:
--   * pre-flight counts (total / NULL / assigned / per-workspace)
--   * backfill NULL rows only, idempotent, never overwrites non-NULL
--   * auto-targets the single workspace when exactly one exists;
--     aborts safely when multiple exist until v_target_workspace_id is pinned
--   * post-flight verification (NULL count must be 0)
--
-- DEPLOY ORDER (suppliers):
--   1. Deploy the Package C client first (merge read + adopt-on-edit).
--      It works correctly before AND after this backfill.
--   2. Run section 1 (pre-flight) of suppliers_workspace_backfill.sql,
--      review, take a backup/snapshot.
--   3. Run section 2 (backfill DO block). If multiple workspaces exist,
--      pin v_target_workspace_id to the SENTIO workspace first — do NOT
--      guess: assigning legacy suppliers to the wrong venue would expose
--      one venue's suppliers (phones, emails, tax ids) to another.
--   4. Run section 3 (verification): suppliers_null_workspace_after = 0.
--
-- Out-of-order safety:
--   * Backfill before client deploy: harmless. Old client reads workspace
--     rows only, and after backfill every row is a workspace row.
--   * Client before backfill: legacy rows appear wherever RLS permits;
--     editing one adopts it into the active workspace.
--   * Re-running the backfill: no-op once NULL rows are gone.
--
-- The queries below are read-only checks you can run any time to see whether
-- the one-set migration is complete. They change nothing.
-- =============================================================================

-- Legacy suppliers still unassigned (expect 0 after backfill)
select count(*)::bigint as suppliers_null_workspace
from public.suppliers
where workspace_id is null;

-- Suppliers grouped by workspace (expect one row per real venue, no NULL row)
select
  s.workspace_id,
  w.name as workspace_name,
  w.slug as workspace_slug,
  count(*)::bigint as supplier_count
from public.suppliers s
left join public.workspaces w on w.id = s.workspace_id
group by s.workspace_id, w.name, w.slug
order by supplier_count desc, w.name asc nulls last;

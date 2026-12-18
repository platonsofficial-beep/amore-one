-- =============================================================================
-- Package C — Stock cost prices are manager-only (PREPARATION ONLY)
-- =============================================================================
-- Problem: purchase prices (stock_items.cost_price, stock_orders.total_cost,
-- stock_order_items.cost_price/total_price) are readable by every workspace
-- member through the API, including staff, even though the UI hides them.
--
-- Fix, mirroring the salary pattern (leave_balance.sql):
--   * Column-level SELECT on the cost columns is revoked from
--     public/anon/authenticated. General reads keep working because the
--     Package C client selects explicit non-cost columns.
--   * Costs are returned only by the two SECURITY DEFINER RPCs below, and
--     only to owner / general_manager / manager
--     (can_manage_workspace_stock). Staff get zero rows, not an error.
--   * Writes are unchanged: managers still write cost_price/total_cost via
--     insert/update (column SELECT revoke does not block writes). Returning
--     clauses in the client no longer request cost columns.
--
-- Prerequisites: stock_items_schema.sql, stock_orders_schema.sql,
-- stock_rls_policies.sql / stock_orders_rls_policies.sql (helpers
-- is_workspace_member, can_manage_workspace_stock), suppliers RLS helpers.
--
-- DEPLOY ORDER — IMPORTANT:
--   1. Deploy the Package C CLIENT first. It reads explicit non-cost
--      columns and merges costs via these RPCs, falling back to a direct
--      cost select while the RPCs do not exist. Fully functional either way.
--   2. Apply THIS SQL immediately after. From that moment staff can no
--      longer read costs through the API; managers keep full cost views
--      (stock value, order totals, usage report) through the RPCs.
--
-- Out-of-order consequences:
--   * SQL before client: the OLD client selects '*' on stock_items /
--     stock_orders / stock_order_items, which FAILS with permission denied
--     once column SELECT is revoked — stock screens would break for
--     everyone until the client deploys. Do not do this.
--   * Client without SQL: everything works as today, but staff can still
--     read costs via the API (the fallback direct select). The protection
--     only starts when this SQL is applied.
--   * Re-running this file: idempotent (create or replace + revoke).
--
-- Rollback (emergency): re-grant column selects and drop the RPCs:
--   grant select (cost_price) on public.stock_items to authenticated;
--   grant select (total_cost) on public.stock_orders to authenticated;
--   grant select (cost_price, total_price) on public.stock_order_items to authenticated;
--   drop function if exists public.get_stock_item_costs(uuid);
--   drop function if exists public.get_stock_order_costs(uuid);
-- =============================================================================

begin;

-- Item purchase prices.
create or replace function public.get_stock_item_costs(p_workspace_id uuid)
returns table (id uuid, cost_price numeric)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.can_manage_workspace_stock(p_workspace_id) then
    return;
  end if;
  return query
    select si.id, si.cost_price
    from public.stock_items si
    where si.workspace_id = p_workspace_id;
end;
$$;
revoke all on function public.get_stock_item_costs(uuid) from public, anon;
grant execute on function public.get_stock_item_costs(uuid) to authenticated;

-- Order totals + per-line costs. One row per order line, plus total_cost
-- repeated per row; orders without lines still return one row
-- (order_item_id null) so their total is visible to managers.
create or replace function public.get_stock_order_costs(p_workspace_id uuid)
returns table (
  order_id uuid,
  total_cost numeric,
  order_item_id uuid,
  cost_price numeric,
  total_price numeric
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.can_manage_workspace_stock(p_workspace_id) then
    return;
  end if;
  return query
    select so.id, so.total_cost, soi.id, soi.cost_price, soi.total_price
    from public.stock_orders so
    left join public.stock_order_items soi on soi.order_id = so.id
    where so.workspace_id = p_workspace_id;
end;
$$;
revoke all on function public.get_stock_order_costs(uuid) from public, anon;
grant execute on function public.get_stock_order_costs(uuid) to authenticated;

-- Column-level lockdown (same as salary / annual_leave_days).
revoke select (cost_price) on public.stock_items from public, anon, authenticated;
revoke select (total_cost) on public.stock_orders from public, anon, authenticated;
revoke select (cost_price, total_price) on public.stock_order_items from public, anon, authenticated;

commit;

-- =============================================================================
-- Verification (run after applying, as different roles)
-- =============================================================================
-- As manager/owner: expect rows.
--   select * from public.get_stock_item_costs('<workspace-uuid>') limit 5;
--   select * from public.get_stock_order_costs('<workspace-uuid>') limit 5;
-- As staff: expect zero rows from both, and permission denied on:
--   select cost_price from public.stock_items limit 1;
--   select total_cost from public.stock_orders limit 1;
--   select cost_price from public.stock_order_items limit 1;
-- As anyone: general reads still work:
--   select id, name, current_quantity from public.stock_items limit 5;

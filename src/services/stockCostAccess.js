import { supabase } from '../lib/supabaseClient'

/**
 * Cost prices are manager-only data (owner / general_manager / manager,
 * matching can_manage_workspace_stock in SQL).
 *
 * General stock reads select explicit columns WITHOUT cost columns, so costs
 * never travel to staff devices. Managers get costs merged back through the
 * gated RPCs in supabase/stock_cost_access.sql.
 *
 * Deploy order: client first, then SQL. Before the SQL is applied the RPCs
 * do not exist, so we fall back to a direct cost select (today's behaviour,
 * costs still work for everyone). After the SQL, the RPC answers for
 * managers and returns nothing for staff, and the direct select is revoked
 * at column level. Either way the app never blanks: worst case costs show
 * as 0/unavailable.
 */

function isMissingRpcError(error) {
  const code = `${error?.code ?? ''}`
  const message = `${error?.message ?? ''}`.toLowerCase()
  return code === 'PGRST202'
    || code === '42883'
    || message.includes('could not find the function')
    || message.includes('does not exist')
}

async function rpcRows(name, args) {
  if (typeof supabase.rpc !== 'function') return { rows: null, missing: true }
  const { data, error } = await supabase.rpc(name, args)
  if (!error) return { rows: Array.isArray(data) ? data : [], missing: false }
  if (isMissingRpcError(error)) return { rows: null, missing: true }
  console.warn(`[stockCostAccess] ${name} error:`, error)
  return { rows: [], missing: false }
}

/** Map of stock item id -> cost price, empty for staff / when unavailable. */
export async function fetchStockItemCosts(workspaceId) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  if (!normalizedWorkspaceId) return new Map()

  const { rows, missing } = await rpcRows('get_stock_item_costs', {
    p_workspace_id: normalizedWorkspaceId,
  })
  if (!missing) {
    return new Map((rows ?? []).map((row) => [String(row.id), Number(row.cost_price ?? 0)]))
  }

  // Pre-migration fallback: direct select (revoked by the SQL once applied).
  try {
    const { data, error } = await supabase
      .from('stock_items')
      .select('id, cost_price')
      .eq('workspace_id', normalizedWorkspaceId)
    if (error) {
      console.warn('[stockCostAccess] direct cost select error:', error)
      return new Map()
    }
    return new Map((data ?? []).map((row) => [String(row.id), Number(row.cost_price ?? 0)]))
  } catch (error) {
    console.warn('[stockCostAccess] direct cost select error:', error)
    return new Map()
  }
}

/**
 * Order costs for managers: { orderTotals: Map(orderId -> total_cost),
 * itemCosts: Map(orderItemId -> { costPrice, totalPrice }) }.
 * Empty maps for staff / when unavailable.
 */
export async function fetchStockOrderCosts(workspaceId, orderIds = []) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const empty = { orderTotals: new Map(), itemCosts: new Map() }
  if (!normalizedWorkspaceId || orderIds.length === 0) return empty

  const { rows, missing } = await rpcRows('get_stock_order_costs', {
    p_workspace_id: normalizedWorkspaceId,
  })
  if (!missing) {
    const orderTotals = new Map()
    const itemCosts = new Map()
    for (const row of rows ?? []) {
      if (row.order_id != null && row.total_cost != null) {
        orderTotals.set(String(row.order_id), Number(row.total_cost ?? 0))
      }
      if (row.order_item_id != null) {
        itemCosts.set(String(row.order_item_id), {
          costPrice: Number(row.cost_price ?? 0),
          totalPrice: Number(row.total_price ?? 0),
        })
      }
    }
    return { orderTotals, itemCosts }
  }

  // Pre-migration fallback: direct selects (revoked by the SQL once applied).
  let ordersResult
  let itemsResult
  try {
    ;[ordersResult, itemsResult] = await Promise.all([
    supabase.from('stock_orders').select('id, total_cost').in('id', orderIds),
      supabase.from('stock_order_items').select('id, cost_price, total_price').in('order_id', orderIds),
    ])
  } catch (error) {
    console.warn('[stockCostAccess] direct order cost select error:', error)
    return empty
  }
  if (ordersResult.error || itemsResult.error) {
    console.warn('[stockCostAccess] direct order cost select error:', ordersResult.error || itemsResult.error)
    return empty
  }
  return {
    orderTotals: new Map((ordersResult.data ?? []).map((row) => [String(row.id), Number(row.total_cost ?? 0)])),
    itemCosts: new Map((itemsResult.data ?? []).map((row) => [String(row.id), {
      costPrice: Number(row.cost_price ?? 0),
      totalPrice: Number(row.total_price ?? 0),
    }])),
  }
}

export function isMissingColumnError(error) {
  const code = `${error?.code ?? ''}`
  const message = `${error?.message ?? ''}`.toLowerCase()
  return code === '42703'
    || message.includes('schema cache')
    || (message.includes('column') && message.includes('does not exist'))
}

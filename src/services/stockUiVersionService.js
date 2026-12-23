import { supabase } from '../lib/supabaseClient'
import { resolveStockUiVersion, STOCK_UI_OLD } from '../lib/stockUiVersion'

/**
 * Per-workspace old/new stock switch.
 * Needs supabase/stock_ui_version.sql (NOT applied yet). Until then, and on
 * any read error, this returns 'old' so the current stock always shows.
 * Saving is owner-only in the database function, not just on screen.
 */
export async function fetchStockUiVersion(workspaceId) {
  const id = `${workspaceId ?? ''}`.trim()
  if (!id || !supabase) return STOCK_UI_OLD
  try {
    const { data, error } = await supabase.rpc('get_workspace_stock_ui_version', {
      p_workspace_id: id,
    })
    if (error) return STOCK_UI_OLD
    return resolveStockUiVersion(typeof data === 'string' ? data : data?.stock_ui_version)
  } catch {
    return STOCK_UI_OLD
  }
}

export async function saveStockUiVersion(workspaceId, version) {
  const id = `${workspaceId ?? ''}`.trim()
  const next = resolveStockUiVersion(version)
  if (!id || !supabase) throw new Error('stock-ui-version-unavailable')
  const { data, error } = await supabase.rpc('set_workspace_stock_ui_version', {
    p_workspace_id: id,
    p_version: next,
  })
  if (error) throw error
  return resolveStockUiVersion(typeof data === 'string' ? data : data?.stock_ui_version ?? next)
}

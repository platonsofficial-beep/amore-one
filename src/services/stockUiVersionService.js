import { supabase } from '../lib/supabaseClient'
import { resolveStockUiVersion, STOCK_UI_NEW, STOCK_UI_OLD } from '../lib/stockUiVersion'

/**
 * Per-workspace old/new stock switch.
 * The database is the truth. The last value the database confirmed is kept
 * on this device so a venue on the new stock does not flash (or fall back
 * to) the old stock while the switch is re-read, or if that read fails.
 * Saving is owner-only in the database function, not just on screen.
 */

export function stockUiVersionCacheKey(workspaceId) {
  return `one.stockUiVersion.${`${workspaceId ?? ''}`.trim()}`
}

export function readCachedStockUiVersion(workspaceId) {
  const id = `${workspaceId ?? ''}`.trim()
  if (!id || typeof localStorage === 'undefined') return null
  try {
    const value = localStorage.getItem(stockUiVersionCacheKey(id))
    return value === STOCK_UI_NEW || value === STOCK_UI_OLD ? value : null
  } catch {
    return null
  }
}

export function cacheStockUiVersion(workspaceId, version) {
  const id = `${workspaceId ?? ''}`.trim()
  if (!id || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(stockUiVersionCacheKey(id), resolveStockUiVersion(version))
  } catch {
    // Storage can be blocked; the database read still decides.
  }
}

const RETRY_DELAYS_MS = [0, 400, 1200]

function wait(ms) {
  return ms > 0 ? new Promise((resolve) => { setTimeout(resolve, ms) }) : Promise.resolve()
}

/**
 * Returns 'new'/'old' as confirmed by the database, or null when the read
 * could not be completed (offline, function missing, transient error) so
 * the caller can keep the last confirmed value instead of forcing 'old'.
 */
export async function fetchStockUiVersion(workspaceId) {
  const id = `${workspaceId ?? ''}`.trim()
  if (!id || !supabase) return null
  for (const delay of RETRY_DELAYS_MS) {
    await wait(delay)
    try {
      const { data, error } = await supabase.rpc('get_workspace_stock_ui_version', {
        p_workspace_id: id,
      })
      if (!error) {
        const version = resolveStockUiVersion(
          typeof data === 'string' ? data : data?.stock_ui_version,
        )
        cacheStockUiVersion(id, version)
        return version
      }
    } catch {
      // Retry below; a thrown fetch is not proof the switch is 'old'.
    }
  }
  return null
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
  const saved = resolveStockUiVersion(typeof data === 'string' ? data : data?.stock_ui_version ?? next)
  cacheStockUiVersion(id, saved)
  return saved
}

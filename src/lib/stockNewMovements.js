export function parseStockQuantity(raw, { allowZero = false } = {}) {
  const text = `${raw ?? ''}`.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null
  const value = Math.round(Number(text) * 1000) / 1000
  return Number.isFinite(value) && (allowZero ? value >= 0 : value > 0) ? value : null
}

/** Blank count field = not counted (null), never zero. */
export function parseCountQuantity(raw) {
  if (`${raw ?? ''}`.trim() === '') return null
  return parseStockQuantity(raw, { allowZero: true })
}

export const VENUE_STOCK_PRESETS = [
  { key: 'restaurant', label: 'Restaurant', departments: ['Service', 'Kitchen', 'Bar'] },
  { key: 'bar', label: 'Bar', departments: ['Bar', 'Service'] },
  { key: 'club', label: 'Club', departments: ['Bar', 'Service', 'VIP'] },
  { key: 'hotel', label: 'Hotel', departments: ['Restaurant', 'Pool Bar', 'Kitchen', 'Housekeeping', 'Room Service'] },
  { key: 'cafe', label: 'Café', departments: ['Service', 'Kitchen'] },
  { key: 'beach_pool', label: 'Beach / Pool bar', departments: ['Pool Bar', 'Service', 'Kitchen'] },
  { key: 'other', label: 'Other', departments: ['Service'] },
]

export function venueStockPreset(key) {
  return VENUE_STOCK_PRESETS.find((p) => p.key === key) || VENUE_STOCK_PRESETS[0]
}

/** Invoice zoom transform helpers (pinch/buttons), clamped. */
export function clampZoom(scale) {
  return Math.min(4, Math.max(1, Number(scale) || 1))
}
export function pinchZoom(startScale, startDistance, distance) {
  if (!startDistance) return clampZoom(startScale)
  return clampZoom(startScale * (distance / startDistance))
}

export function fillEquation({ target, taken } = {}) {
  const t = Number(target); const q = parseStockQuantity(taken)
  if (!Number.isFinite(t) || q == null || q > t) return null
  return { target: t, taken: q, had: Math.round((t - q) * 1000) / 1000, after: t }
}

export function orderProposalLine({ target, recorded, incoming = 0 } = {}) {
  const missing = Math.max(0, Number(target || 0) - Number(recorded || 0) - Number(incoming || 0))
  return { missing, proposedQuantity: missing, orderedQuantity: missing }
}

export function withManualOrderQuantity(line, quantity) {
  const orderedQuantity = parseStockQuantity(quantity)
  if (orderedQuantity == null) return line
  return { ...line, orderedQuantity }
}

export function firstLowBackStorageId(low = [], back = []) {
  return low[0]?.storage?.id || back[0]?.id || ''
}

export function isOffline(navigatorLike = globalThis.navigator) {
  return navigatorLike?.onLine === false
}

export const OFFLINE_MESSAGE = 'You have no internet — stock movements need a connection. Try again when you are back online.'

/** Alert/proposal agreement: missing = target - recorded - incoming. */
export function lowStockLines({ pars = [], balances = [], orders = [], backStorageIds = [] } = {}) {
  const back = new Set(backStorageIds)
  const balanceOf = (itemId, storageId) => Number(
    balances.find((b) => b.stock_item_id === itemId && b.workspace_storage_id === storageId)?.quantity || 0)
  const incomingOf = (itemId, storageId) => orders
    .filter((o) => o.status === 'sent' && (o.destination_storage_id || o.destinationStorageId) === storageId)
    .flatMap((o) => o.items || [])
    .filter((i) => (i.stock_item_id || i.stockItemId) === itemId)
    .reduce((sum, i) => sum + Math.max(0, Number(i.quantity || 0)
      - Number(i.received_quantity ?? i.receivedQuantity ?? 0)), 0)
  return pars.filter((p) => back.has(p.workspace_storage_id)).map((p) => {
    const recorded = balanceOf(p.stock_item_id, p.workspace_storage_id)
    const incoming = incomingOf(p.stock_item_id, p.workspace_storage_id)
    const target = Number(p.par_quantity)
    return {
      storageId: p.workspace_storage_id, stockItemId: p.stock_item_id, par: p,
      recorded, incoming, target, missing: Math.max(0, target - recorded - incoming),
    }
  }).filter((x) => x.missing > 0)
}

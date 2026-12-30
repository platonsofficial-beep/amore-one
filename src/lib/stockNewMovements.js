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

const normalizeStockName = (value) => `${value ?? ''}`.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

/** Setup wording follows the real data: never call a stocked venue empty. */
export function stockSetupHeadingKey(data = {}) {
  const hasProducts = (data.items || []).length > 0
  const hasQuantities = (data.balances || []).some((b) => Number(b.quantity || 0) !== 0)
  if (hasProducts || hasQuantities) return 'Your stock is already set up — add or change what you need.'
  if ((data.storages || []).length || (data.departments || []).length || (data.suppliers || []).length) {
    return 'Almost ready — add your products.'
  }
  return 'Empty stock — set up your venue'
}

/** Preset departments that are selected but do not exist yet (case-insensitive). */
export function missingDepartmentNames(selected = [], existing = []) {
  const existingNames = new Set((existing || []).map((d) => normalizeStockName(d?.name ?? d)).filter(Boolean))
  const seen = new Set()
  return (selected || []).filter((name) => {
    const key = normalizeStockName(name)
    if (!key || existingNames.has(key) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function departmentExists(name, existing = []) {
  const key = normalizeStockName(name)
  return Boolean(key) && (existing || []).some((d) => normalizeStockName(d?.name ?? d) === key)
}

/** Duplicate names stay visible; these helpers only label them apart. */
export function duplicateProductGroups(items = []) {
  const groups = new Map()
  ;(items || []).forEach((item) => {
    const key = normalizeStockName(item?.name)
    if (!key) return
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  })
  return [...groups.values()].filter((group) => group.length > 1)
}

export function duplicateProductIds(items = []) {
  return new Set(duplicateProductGroups(items).flatMap((group) => group.map((item) => item.id)))
}

export function productDisplayName(item, duplicateIds = new Set()) {
  const name = `${item?.name || ''}`.trim()
  if (!item || !duplicateIds.has(item.id)) return name
  const details = [item.supplier, item.unit, item.category, item.storage_location]
    .map((value) => `${value ?? ''}`.trim())
    .filter((value, index, all) => value && normalizeStockName(value) !== normalizeStockName(name)
      && all.findIndex((other) => normalizeStockName(other) === normalizeStockName(value)) === index)
  const shortId = `${item.id || ''}`.replace(/[^a-z0-9]/gi, '').slice(-4)
  return [name, ...details, shortId ? `#${shortId}` : ''].filter(Boolean).join(' · ')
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
    .filter((o) => (o.status === 'sent' || o.status === 'draft') && (o.destination_storage_id || o.destinationStorageId) === storageId)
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

/**
 * The proposal RPC subtracts sent orders only. A draft order Platon
 * just prepared must count too, or the same lines are proposed again
 * (2026-12-30). Lines fully covered by open orders drop out.
 */
export function adjustProposalForOpenOrders(rows = [], orders = [], storageId = '') {
  const draftByItem = new Map()
  ;(Array.isArray(orders) ? orders : [])
    .filter((o) => o.status === 'draft'
      && (!storageId || (o.destination_storage_id || o.destinationStorageId) === storageId))
    .flatMap((o) => o.items || [])
    .forEach((i) => {
      const itemId = i.stock_item_id || i.stockItemId
      if (!itemId) return
      const open = Math.max(0, Number(i.quantity || 0)
        - Number(i.received_quantity ?? i.receivedQuantity ?? 0))
      draftByItem.set(itemId, (draftByItem.get(itemId) || 0) + open)
    })
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const draft = draftByItem.get(row.stock_item_id) || 0
    const incoming = Number(row.incoming || 0) + draft
    const missing = Math.max(0, Number(row.target || 0) - Number(row.recorded || 0) - incoming)
    return { ...row, incoming, missing, proposed_quantity: missing }
  }).filter((row) => row.missing > 0)
}

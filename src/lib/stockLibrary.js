import { duplicateProductIds, lowStockLines } from './stockNewMovements'

const norm = (v) => `${v ?? ''}`.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
const num = (v) => Number(v || 0) || 0

/** One row per product — every product stays visible by default, zero included. */
export function buildLibraryRows(data = {}, now = new Date()) {
  const storages = data.storages || []
  const storageById = new Map(storages.map((s) => [s.id, s]))
  const deptById = new Map((data.departments || []).map((d) => [d.id, d.name]))
  const supplierById = new Map((data.suppliers || []).map((s) => [s.id, s.company_name]))
  const duplicateIds = duplicateProductIds(data.items || [])
  const backIds = storages.filter((s) => s.stock_position === 'back' || s.is_supply).map((s) => s.id)
  const lowIds = new Set(lowStockLines({
    pars: data.pars || [], balances: data.balances || [], orders: data.orders || [], backStorageIds: backIds,
  }).map((x) => x.stockItemId))
  const departmentsOf = (storage) => {
    const ids = new Set()
    if (storage?.department_id) ids.add(storage.department_id)
    ;(data.storageDepartments || []).filter((r) => r.workspace_storage_id === storage?.id)
      .forEach((r) => ids.add(r.department_id))
    return [...ids].map((id) => ({ id, name: deptById.get(id) || '' })).filter((d) => d.name)
  }
  return (data.items || []).map((item) => {
    const balanceRows = (data.balances || []).filter((b) => b.stock_item_id === item.id)
    const parRows = (data.pars || []).filter((p) => p.stock_item_id === item.id)
    const storageIds = [...new Set([...balanceRows, ...parRows].map((r) => r.workspace_storage_id))]
      .filter((id) => storageById.has(id))
    const breakdown = storageIds.map((storageId) => {
      const storage = storageById.get(storageId)
      const par = parRows.find((p) => p.workspace_storage_id === storageId)
      return {
        storageId, storageName: storage.name,
        position: (storage.stock_position === 'back' || storage.is_supply) ? 'back' : 'service',
        departments: departmentsOf(storage),
        quantity: num(balanceRows.find((b) => b.workspace_storage_id === storageId)?.quantity),
        target: par ? num(par.par_quantity) : null,
      }
    }).sort((a, b) => a.storageName.localeCompare(b.storageName))
    const total = Math.round(breakdown.reduce((sum, r) => sum + r.quantity, 0) * 1000) / 1000
    const expiries = (data.expiries || []).filter((e) => e.stock_item_id === item.id && num(e.quantity_remaining) > 0)
      .sort((a, b) => `${a.expiry_date}`.localeCompare(`${b.expiry_date}`))
    const alertDays = item.expiry_alert_days == null ? 30 : num(item.expiry_alert_days)
    const expiring = expiries.some((e) => {
      const days = (new Date(`${e.expiry_date}T12:00:00`) - now) / 86400000
      return days <= alertDays
    })
    const supplier = item.supplier || supplierById.get(item.supplier_id) || ''
    const lastMovedAt = (data.movements || []).filter((m) => m.stock_item_id === item.id)
      .map((m) => m.created_at).filter(Boolean).sort().at(-1) || ''
    const recentlyMoved = Boolean(lastMovedAt) && (now - new Date(lastMovedAt)) <= 7 * 86400000 && (now - new Date(lastMovedAt)) >= 0
    return {
      item, id: item.id, name: item.name || '', unit: item.unit || '', category: item.category || '',
      supplier, supplierId: item.supplier_id || '', packagingNote: item.packaging_note || '',
      costPrice: item.cost_price == null ? null : num(item.cost_price),
      breakdown, total, expiries, nearestExpiry: expiries[0]?.expiry_date || '',
      isLow: lowIds.has(item.id), isOut: total <= 0, isExpiring: expiring,
      isDuplicate: duplicateIds.has(item.id), lastMovedAt, isRecentlyMoved: recentlyMoved,
      hasTarget: breakdown.some((r) => r.target != null),
      searchText: norm([item.name, item.unit, item.category, supplier, item.packaging_note,
        ...breakdown.flatMap((r) => [r.storageName, ...r.departments.map((d) => d.name)])].join(' ')),
    }
  })
}

export function filterLibraryRows(rows = [], filters = {}) {
  const q = norm(filters.search)
  const filtered = rows.filter((row) => {
    if (q && !row.searchText.includes(q)) return false
    if (filters.storageId && !row.breakdown.some((r) => r.storageId === filters.storageId)) return false
    if (filters.departmentId && !row.breakdown.some((r) => r.departments.some((d) => d.id === filters.departmentId))) return false
    if (filters.supplier === '__none__' && row.supplier) return false
    if (filters.supplier && filters.supplier !== '__none__' && norm(row.supplier) !== norm(filters.supplier)) return false
    if (filters.unit && norm(row.unit) !== norm(filters.unit)) return false
    if (filters.position && !row.breakdown.some((r) => r.position === filters.position)) return false
    if (filters.target === 'has' && !row.hasTarget) return false
    if (filters.target === 'none' && row.hasTarget) return false
    if (filters.price === 'none' && row.costPrice != null && row.costPrice > 0) return false
    if (filters.price && filters.price !== 'none') {
      const [min, max] = filters.price.split('-').map(Number)
      if (row.costPrice == null || row.costPrice <= min || (max && row.costPrice > max)) return false
    }
    if (filters.quantity) {
      const [min, max] = filters.quantity.split('-').map(Number)
      if (row.total < min || (max != null && !Number.isNaN(max) && row.total > max)) return false
    }
    if (filters.category && norm(row.category) !== norm(filters.category)) return false
    if (filters.status === 'low' && !row.isLow) return false
    if (filters.status === 'out' && !row.isOut) return false
    if (filters.status === 'expiring' && !row.isExpiring) return false
    if (filters.status === 'duplicate' && !row.isDuplicate) return false
    if (filters.status === 'recent' && !row.isRecentlyMoved) return false
    return true
  })
  const byName = (a, b) => a.name.localeCompare(b.name) || `${a.id}`.localeCompare(`${b.id}`)
  if (filters.sort === 'quantity-desc') return filtered.sort((a, b) => b.total - a.total || byName(a, b))
  if (filters.sort === 'quantity-asc') return filtered.sort((a, b) => a.total - b.total || byName(a, b))
  if (filters.sort === 'price-desc') return filtered.sort((a, b) => (b.costPrice || 0) - (a.costPrice || 0) || byName(a, b))
  if (filters.sort === 'price-asc') return filtered.sort((a, b) => (a.costPrice ?? Infinity) - (b.costPrice ?? Infinity) || byName(a, b))
  if (filters.sort === 'recent') return filtered.sort((a, b) => `${b.lastMovedAt}`.localeCompare(`${a.lastMovedAt}`) || byName(a, b))
  return filtered.sort(byName)
}

/** Status counts respect search/selects, so the chips never promise hidden rows. */
export function libraryStatusCounts(rows = [], filters = {}) {
  const base = filterLibraryRows(rows, { ...filters, status: 'all', sort: 'name' })
  return {
    all: base.length,
    low: base.filter((r) => r.isLow).length,
    out: base.filter((r) => r.isOut).length,
    expiring: base.filter((r) => r.isExpiring).length,
    duplicate: base.filter((r) => r.isDuplicate).length,
    recent: base.filter((r) => r.isRecentlyMoved).length,
  }
}

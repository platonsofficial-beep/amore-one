import { computeSuggestedOrder, incomingOrderQuantityByItem, resolveIncomingQuantity, selectItemsToOrder } from './stockCatalog'
import { resolveListedProductName } from './stockProductIdentity'
import { normalizeSupplierId } from './stockSupplierUtils'
import { formatStockPurchasePrice } from './stockUtils'
import { calendarDayKey, formatInVenueZone } from './timeFormatUtils'
import { t } from '../i18n/i18n'
import { translateStockPlaceName } from './stockLabels'
import { formatPackQuantity, resolveItemPack, roundQuantityUpToPack } from './stockPackUnits'

export const STOCK_ORDER_STATUSES = ['draft', 'sent', 'received', 'cancelled']

const UNASSIGNED_SUPPLIER = 'Unassigned supplier'

export function normalizeStockOrderStatus(status) {
  const normalized = `${status ?? ''}`.trim().toLowerCase()
  return STOCK_ORDER_STATUSES.includes(normalized) ? normalized : 'draft'
}

export function getStockOrderStatusLabel(status) {
  const normalized = normalizeStockOrderStatus(status)
  if (normalized === 'sent') return t("Sent")
  if (normalized === 'received') return t("Received")
  if (normalized === 'cancelled') return t("Cancelled")
  return t("Draft")
}

export function getStockOrderStatusTone(status) {
  const normalized = normalizeStockOrderStatus(status)
  if (normalized === 'sent') return 'info'
  if (normalized === 'received') return 'success'
  if (normalized === 'cancelled') return 'muted'
  return 'warning'
}

export function canEditStockOrder(order) {
  return normalizeStockOrderStatus(order?.status) === 'draft'
}

export function canMarkStockOrderSent(order) {
  return normalizeStockOrderStatus(order?.status) === 'draft'
}

export function canMarkStockOrderReceived(order) {
  return normalizeStockOrderStatus(order?.status) === 'sent'
}

export function canReceiveStockOrder(order) {
  return normalizeStockOrderStatus(order?.status) === 'sent'
}

export function canCancelStockOrder(order) {
  return normalizeStockOrderStatus(order?.status) === 'draft'
}

export function canRestoreStockOrder(order) {
  return normalizeStockOrderStatus(order?.status) === 'cancelled'
}

export function computeOrderLineTotal(quantity, costPrice) {
  const qty = Math.max(0, Number(quantity) || 0)
  const cost = Math.max(0, Number(costPrice) || 0)
  return qty * cost
}

export function computeOrderTotalCost(items = []) {
  return (items ?? []).reduce((sum, item) => {
    const lineTotal = item.totalPrice ?? item.total_price ?? computeOrderLineTotal(
      item.quantity,
      item.costPrice ?? item.cost_price,
    )
    return sum + (Number(lineTotal) || 0)
  }, 0)
}

/**
 * Unit cost to show for one order line.
 * Stored line cost wins. When a saved line is €0, use the catalog cost.
 */
export function resolveDisplayedLineCost(line, stockItems = []) {
  const quantity = Math.max(0, Number(line?.quantity) || 0)
  const stored = Number(line?.costPrice ?? line?.cost_price) || 0
  if (stored > 0) {
    return { cost: stored, usedCatalogFallback: false, missing: false }
  }
  if (!(quantity > 0)) {
    return { cost: 0, usedCatalogFallback: false, missing: false }
  }
  const stockItemId = line?.stockItemId ?? line?.stock_item_id
  const catalog = Array.isArray(stockItems) ? stockItems : []
  const match = catalog.find((item) => item && `${item.id}` === `${stockItemId}`)
  const catalogCost = Number(match?.costPrice ?? match?.cost_price) || 0
  if (catalogCost > 0) {
    return { cost: catalogCost, usedCatalogFallback: true, missing: false }
  }
  return { cost: 0, usedCatalogFallback: false, missing: true }
}

export function formatDisplayedLineCostLabel(line, stockItems = []) {
  const resolved = resolveDisplayedLineCost(line, stockItems)
  if (resolved.missing) return t("No cost")
  return formatStockPurchasePrice(resolved.cost)
}

export function formatMissingCostLineNote(count) {
  const missing = Math.max(0, Number(count) || 0)
  if (missing === 1) return '1 line has no cost'
  return `${missing} lines have no cost`
}

/**
 * What to show as an order estimate.
 * Stored line cost wins. When a saved draft has €0 because cost was dropped,
 * use the catalog cost for that product. Lines with neither stay missing.
 */
export function resolveDisplayedOrderTotal(order, stockItems = []) {
  const lines = Array.isArray(order?.items) ? order.items : []
  if (lines.length === 0) {
    return {
      total: Number(order?.totalCost) || 0,
      missingCostLines: 0,
      usedCatalogFallback: false,
    }
  }

  let total = 0
  let missingCostLines = 0
  let usedCatalogFallback = false

  lines.forEach((line) => {
    const quantity = Math.max(0, Number(line?.quantity) || 0)
    const resolved = resolveDisplayedLineCost(line, stockItems)
    if (resolved.usedCatalogFallback) usedCatalogFallback = true
    if (resolved.missing) missingCostLines += 1
    total += quantity * resolved.cost
  })

  return { total, missingCostLines, usedCatalogFallback }
}

export function formatDisplayedOrderTotalLabel(order, stockItems = []) {
  const estimate = resolveDisplayedOrderTotal(order, stockItems)
  return {
    ...estimate,
    label: estimate.total > 0 ? formatStockPurchasePrice(estimate.total) : t("No cost on file"),
  }
}

export function buildSuggestedOrderLine(item, incomingQuantity) {
  const incoming = resolveIncomingQuantity(item, incomingQuantity)
  const needQuantity = computeSuggestedOrder(item, incoming)
  // Order whole packs where packaging is defined (66 cans, case of 24 → 72).
  const pack = resolveItemPack(item)
  const { quantity, packCount } = roundQuantityUpToPack(needQuantity, pack)
  const costPrice = Math.max(0, Number(item.costPrice ?? item.cost_price) || 0)

  return {
    stockItemId: item.id,
    itemName: resolveListedProductName(item, item) || item.name || '',
    quantity,
    needQuantity,
    incomingQuantity: incoming,
    packUnit: pack?.packUnit ?? null,
    unitsPerPack: pack?.unitsPerPack ?? null,
    packCount,
    unit: item.unit ?? '',
    costPrice,
    totalPrice: computeOrderLineTotal(quantity, costPrice),
    needLabel: formatPackQuantity(quantity, item.unit, pack),
  }
}

/** Estimated order total for the shared To order set. */
export function sumSuggestedOrderCost(items = [], orders = null) {
  const incomingByItem = Array.isArray(orders) ? incomingOrderQuantityByItem(orders) : null
  return computeOrderTotalCost(selectItemsToOrder(items, orders).map((item) => (
    buildSuggestedOrderLine(item, incomingByItem ? (incomingByItem.get(`${item.id}`) || 0) : undefined)
  )))
}

/**
 * P8.16.15 — Live catalog lookup for draft lines that may reference deactivated products.
 * Missing catalog rows / null stockItemId are treated as unknown (not inactive).
 */
export function isStockOrderLineInactive(line, stockItems = []) {
  const stockItemId = line?.stockItemId ?? line?.stock_item_id ?? null
  if (stockItemId == null || `${stockItemId}`.trim() === '') return false

  const catalogItem = (stockItems ?? []).find((item) => `${item?.id}` === `${stockItemId}`)
  if (!catalogItem) return false
  return catalogItem.active === false
}

/**
 * Active catalog products available to replace a deactivated draft line.
 * Excludes inactive items and other stock items already on the draft.
 */
export function getActiveStockItemsForDraftReplace(stockItems = [], {
  excludeStockItemIds = [],
} = {}) {
  const excluded = new Set(
    (excludeStockItemIds ?? [])
      .filter((id) => id != null && `${id}`.trim() !== '')
      .map((id) => `${id}`),
  )

  return (stockItems ?? [])
    .filter((item) => item && item.active !== false)
    .filter((item) => !excluded.has(`${item.id}`))
    .slice()
    .sort((a, b) => `${a.name ?? ''}`.localeCompare(`${b.name ?? ''}`))
}

/** Apply a catalog product onto an existing draft line, preserving line id + quantity. */
export function replaceDraftOrderLineProduct(line, catalogItem) {
  const quantity = Math.max(0, Number(line?.quantity) || 0)
  const costPrice = Math.max(0, Number(catalogItem?.costPrice ?? catalogItem?.cost_price) || 0)

  return {
    ...line,
    stockItemId: catalogItem?.id ?? null,
    itemName: resolveListedProductName(catalogItem, catalogItem) || catalogItem?.name || '',
    unit: catalogItem?.unit ?? '',
    costPrice,
    totalPrice: computeOrderLineTotal(quantity, costPrice),
  }
}

/**
 * Create-order group identity (P7.3.6 / P8.26.6c).
 * supplier_id wins; legacy text only when FK missing; Unassigned preserved.
 */
/**
 * Supplier name for an order card (audit S-15): the saved text, else the directory name by supplier_id.
 */
/**
 * S-23 naming: one visible label for "no supplier". The stored grouping value stays
 * 'Unassigned supplier' (existing orders/rows use it); only the label changes.
 */
export const NO_SUPPLIER_LABEL = 'No supplier'
export function formatSupplierDisplayName(name) {
  const trimmed = `${name ?? ''}`.trim()
  if (!trimmed || trimmed.toLowerCase() === UNASSIGNED_SUPPLIER.toLowerCase()) return t(NO_SUPPLIER_LABEL)
  return trimmed
}

export function resolveStockOrderSupplierName(order, suppliers = []) {
  const saved = `${order?.supplier ?? ''}`.trim()
  if (saved) return saved.toLowerCase() === UNASSIGNED_SUPPLIER.toLowerCase() ? t(NO_SUPPLIER_LABEL) : saved
  const supplierId = normalizeSupplierId(order?.supplierId ?? order?.supplier_id)
  if (supplierId == null || !Array.isArray(suppliers)) return ''
  const matched = suppliers.find((supplier) => normalizeSupplierId(supplier?.id) === supplierId)
  return `${matched?.companyName ?? matched?.company_name ?? matched?.name ?? ''}`.trim()
}

/** True when a supplier directory row is switched off (active: false / is_active: false). */
export function isInactiveSupplierRecord(supplier) {
  if (!supplier) return false
  return supplier.active === false || supplier.is_active === false
}

/** True when the item's supplier_id points at an inactive supplier in the directory. */
export function isStockItemSupplierInactive(item, suppliers = []) {
  const supplierId = normalizeSupplierId(item?.supplierId ?? item?.supplier_id)
  if (supplierId == null || !Array.isArray(suppliers)) return false
  return isInactiveSupplierRecord(
    suppliers.find((supplier) => normalizeSupplierId(supplier?.id) === supplierId),
  )
}

export function resolveOrderGroupIdentity(item, suppliers = []) {
  const supplierId = normalizeSupplierId(item?.supplierId ?? item?.supplier_id)
  const supplierText = `${item?.supplier ?? ''}`.trim()

  if (supplierId != null) {
    const list = Array.isArray(suppliers) ? suppliers : []
    const matched = list.find((supplier) => normalizeSupplierId(supplier?.id) === supplierId)
    // S-04: never group (and so never create an order) for an inactive supplier.
    if (isInactiveSupplierRecord(matched)) {
      return {
        groupKey: `name:${UNASSIGNED_SUPPLIER}`,
        supplierId: null,
        supplier: UNASSIGNED_SUPPLIER,
      }
    }
    const directoryName = `${matched?.companyName ?? matched?.company_name ?? ''}`.trim()
    const displayName = directoryName || supplierText || `Supplier #${supplierId}`

    return {
      groupKey: `id:${supplierId}`,
      supplierId,
      supplier: displayName,
    }
  }

  if (!supplierText) {
    return {
      groupKey: `name:${UNASSIGNED_SUPPLIER}`,
      supplierId: null,
      supplier: UNASSIGNED_SUPPLIER,
    }
  }

  return {
    groupKey: `name:${supplierText}`,
    supplierId: null,
    supplier: supplierText,
  }
}

/**
 * Group suggested order lines by supplier.
 * FK-first (supplier_id); legacy text fallback when FK missing.
 */
export function buildSupplierOrderGroups(stockItems = [], suppliers = [], orders = null) {
  const groups = new Map()
  const incomingByItem = Array.isArray(orders) ? incomingOrderQuantityByItem(orders) : null

  selectItemsToOrder(stockItems, orders).forEach((item) => {
    const identity = resolveOrderGroupIdentity(item, suppliers)
    const line = buildSuggestedOrderLine(
      item,
      incomingByItem ? (incomingByItem.get(`${item.id}`) || 0) : undefined,
    )

    if (line.quantity <= 0) return

    if (!groups.has(identity.groupKey)) {
      groups.set(identity.groupKey, {
        groupKey: identity.groupKey,
        supplier: identity.supplier,
        supplierId: identity.supplierId,
        items: [],
      })
    }

    groups.get(identity.groupKey).items.push(line)
  })

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      totalCost: computeOrderTotalCost(group.items),
    }))
    .sort((a, b) => a.supplier.localeCompare(b.supplier))
}

export function formatStockOrderNumber(orderNumber) {
  const value = Math.max(1, Number(orderNumber) || 1)
  return `#${String(value).padStart(4, '0')}`
}

export function formatStockOrderDate(value, timeZone = '') {
  if (!value) return '—'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'

  return formatInVenueZone(date, {
    day: 'numeric',
    month: 'short',
  }, timeZone)
}

export function formatStockOrderDateTime(value, timeZone = '') {
  if (!value) return '—'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'

  return formatInVenueZone(date, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }, timeZone)
}

export function formatStockOrderDeliveryDate(value, timeZone = '') {
  if (!value) return null

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null

  return formatInVenueZone(date, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }, timeZone)
}

/**
 * Whole calendar days a sent order is past its expected delivery date.
 * 0 when not sent, no date, due today, or still in the future.
 */
export function getStockOrderOverdueDays(order, { now = new Date(), timeZone = '' } = {}) {
  if (normalizeStockOrderStatus(order?.status) !== 'sent') return 0
  const expected = order?.expectedDeliveryDate ?? order?.expected_delivery_date
  if (!expected) return 0
  const expectedKey = calendarDayKey(expected, timeZone)
  const todayKey = calendarDayKey(now, timeZone)
  if (!expectedKey || !todayKey || expectedKey >= todayKey) return 0
  const diff = Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${expectedKey}T00:00:00Z`)
  return Math.max(0, Math.round(diff / 86_400_000))
}

export function getOrderLineReceivedQuantity(item) {
  return Math.max(0, Number(item?.receivedQuantity ?? item?.received_quantity ?? 0) || 0)
}

export function getOrderLineRemainingQuantity(item) {
  const ordered = Math.max(0, Number(item?.quantity ?? 0) || 0)
  return Math.max(0, ordered - getOrderLineReceivedQuantity(item))
}

export function isOrderLineFullyReceived(item) {
  return getOrderLineRemainingQuantity(item) <= 0
}

export function isOrderFullyReceived(order) {
  const items = order?.items ?? []
  if (items.length === 0) return false
  return items.every((item) => isOrderLineFullyReceived(item))
}

export function isOrderPartiallyReceived(order) {
  const items = order?.items ?? []
  const hasAnyReceived = items.some((item) => getOrderLineReceivedQuantity(item) > 0)
  return hasAnyReceived && !isOrderFullyReceived(order)
}

export function getOrderReceivedSummary(order) {
  const items = order?.items ?? []
  const orderedTotal = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)
  const receivedTotal = items.reduce((sum, item) => sum + getOrderLineReceivedQuantity(item), 0)

  return {
    orderedTotal,
    receivedTotal,
    remainingTotal: Math.max(0, orderedTotal - receivedTotal),
  }
}

export function getOrderLineReceiveProgress(item) {
  const ordered = Math.max(0, Number(item?.quantity ?? 0) || 0)
  const received = getOrderLineReceivedQuantity(item)
  const percent = ordered > 0 ? Math.min(100, Math.round((received / ordered) * 100)) : 0

  return { ordered, received, percent }
}

export function isReceiveSupplyStorage(storage) {
  return storage?.isSupply === true || storage?.is_supply === true
}

export function formatReceiveDestinationLabel(storage) {
  const raw = `${storage?.name || storage?.locationKey || 'Storage'}`.trim() || 'Storage'
  const name = translateStockPlaceName(raw)
  return isReceiveSupplyStorage(storage) ? `${name} · ${t('Supply')}` : name
}

/**
 * Preselect the delivery destination: the first supply (back) storage, so
 * receiving never opens on an empty "Select storage" (Platon 2026-12-30).
 * The manager can still change it in the picker. With no supply storage
 * marked, only a single-storage venue gets a default — guessing a service
 * shelf for a delivery would put stock in the wrong room.
 */
export function pickDefaultReceiveStorageId(storages = []) {
  const active = (storages ?? []).filter((storage) => storage?.id && storage.active !== false)
  const supply = active.filter((storage) => isReceiveSupplyStorage(storage))
  if (supply.length >= 1) return `${supply[0].id}`
  if (active.length === 1) return `${active[0].id}`
  return ''
}

export function buildPendingReceiveLines(order, receiveNowByItemId = {}) {
  return (order?.items ?? [])
    .map((item) => ({
      item,
      receiveNow: Math.max(0, Number(receiveNowByItemId[item.id]) || 0),
    }))
    .filter((entry) => entry.receiveNow > 0)
}

export function willCompleteOrderAfterReceive(order, receiveNowByItemId = {}) {
  const items = order?.items ?? []
  if (items.length === 0) return false

  return items.every((item) => {
    const receiveNow = Math.max(0, Number(receiveNowByItemId[item.id]) || 0)
    const afterReceive = getOrderLineReceivedQuantity(item) + receiveNow
    return afterReceive >= (Number(item.quantity) || 0)
  })
}

export function formatStockOrderLineSummary(item) {
  const quantity = Number(item.quantity) || 0
  const costPrice = Number(item.costPrice) || 0
  const totalPrice = Number(item.totalPrice) || computeOrderLineTotal(quantity, costPrice)

  return {
    headline: `${quantity} x ${formatStockPurchasePrice(costPrice)}`,
    total: formatStockPurchasePrice(totalPrice),
  }
}

export function getStockOrderNextAction(order) {
  const status = normalizeStockOrderStatus(order?.status)

  if (status === 'draft') {
    return {
      label: t("Mark sent"),
      hint: t("Review products and send to supplier"),
      tone: 'warning',
    }
  }

  if (status === 'sent') {
    if (isOrderPartiallyReceived(order)) {
      return {
        label: t("Continue receiving"),
        hint: t("Enter quantities for products still waiting"),
        tone: 'info',
      }
    }

    return {
      label: t("Receive delivery"),
      hint: t("Enter quantities as the delivery arrives"),
      tone: 'info',
    }
  }

  if (status === 'received') {
    return {
      label: t('Completed'),
      hint: t("All products received"),
      tone: 'success',
    }
  }

  if (status === 'cancelled') {
    return {
      label: t('Cancelled'),
      hint: null,
      tone: 'muted',
    }
  }

  return null
}

export function buildStockOrdersOperationsSummary(orders = []) {
  let draftCount = 0
  let awaitingDeliveryCount = 0
  let partialCount = 0

  ;(orders ?? []).forEach((order) => {
    const status = normalizeStockOrderStatus(order.status)

    if (status === 'draft') {
      draftCount += 1
      return
    }

    if (status === 'sent') {
      if (isOrderPartiallyReceived(order)) {
        partialCount += 1
      } else {
        awaitingDeliveryCount += 1
      }
    }
  })

  return {
    draftCount,
    awaitingDeliveryCount,
    partialCount,
    pendingCount: draftCount + awaitingDeliveryCount + partialCount,
  }
}

export function buildStockOrderTimeline(order) {
  const status = normalizeStockOrderStatus(order?.status)
  const partiallyReceived = isOrderPartiallyReceived(order)
  const fullyReceived = status === 'received' || isOrderFullyReceived(order)

  const steps = [
    {
      id: 'created',
      label: t('Created'),
      isComplete: Boolean(order?.createdAt),
      timestamp: order?.createdAt ?? null,
      actorName: order?.createdByName ?? null,
    },
    {
      id: 'sent',
      label: t("Sent to supplier"),
      isComplete: Boolean(order?.sentAt) || status === 'sent' || status === 'received' || partiallyReceived || fullyReceived,
      timestamp: order?.sentAt ?? null,
      actorName: order?.sentByName ?? null,
    },
  ]

  if (order?.partialReceivedAt || (partiallyReceived && !fullyReceived)) {
    steps.push({
      id: 'partial',
      label: t("Partially received"),
      isComplete: Boolean(order?.partialReceivedAt) || partiallyReceived,
      timestamp: order?.partialReceivedAt ?? null,
      actorName: order?.partialReceivedByName ?? null,
    })
  }

  steps.push({
    id: 'completed',
    label: t('Completed'),
    isComplete: fullyReceived,
    timestamp: order?.receivedAt ?? null,
    actorName: order?.receivedByName ?? null,
  })

  return steps
}

export function serializeDraftOrderItems(items = []) {
  return (items ?? [])
    .map((item) => {
      const quantity = Math.max(0, Number(item.quantity) || 0)
      const costPrice = Math.max(0, Number(item.costPrice ?? item.cost_price) || 0)

      return {
        stock_item_id: item.stockItemId ?? item.stock_item_id ?? null,
        item_name: `${item.itemName ?? item.item_name ?? ''}`.trim(),
        quantity,
        received_quantity: Math.max(0, Number(item.receivedQuantity ?? item.received_quantity ?? 0) || 0),
        unit: `${item.unit ?? ''}`.trim(),
        cost_price: costPrice,
        total_price: computeOrderLineTotal(quantity, costPrice),
      }
    })
    .filter((item) => item.item_name && item.quantity > 0)
}


/**
 * Add a catalog product to a draft order's lines. If the product is
 * already on the order, its quantity grows instead of a duplicate line.
 * Price: explicit override, else the catalog cost price (the supplier
 * price on file), else 0 (shown as "No cost" until edited).
 */
export function addDraftOrderItem(items = [], catalogItem, quantity = 1, priceOverride = null) {
  const list = Array.isArray(items) ? items : []
  if (!catalogItem || catalogItem.active === false) return list
  const addQuantity = Math.max(0, Number(quantity) || 0)
  if (!(addQuantity > 0)) return list
  const override = priceOverride === null || priceOverride === undefined || `${priceOverride}`.trim() === ''
    ? null
    : Math.max(0, Number(`${priceOverride}`.replace(',', '.')) || 0)
  const catalogCost = Math.max(0, Number(catalogItem.costPrice ?? catalogItem.cost_price) || 0)

  const existingIndex = list.findIndex((line) => (
    line && `${line.stockItemId ?? line.stock_item_id ?? ''}` === `${catalogItem.id}`
  ))
  if (existingIndex >= 0) {
    return list.map((line, index) => {
      if (index !== existingIndex) return line
      const nextQuantity = Math.round(((Number(line.quantity) || 0) + addQuantity) * 1000) / 1000
      const lineCost = Math.max(0, Number(line.costPrice ?? line.cost_price) || 0)
      const costPrice = override ?? (lineCost || catalogCost)
      return {
        ...line,
        quantity: nextQuantity,
        costPrice,
        totalPrice: computeOrderLineTotal(nextQuantity, costPrice),
      }
    })
  }

  const costPrice = override ?? catalogCost
  return [
    ...list,
    {
      id: `draft-add-${catalogItem.id}`,
      stockItemId: catalogItem.id,
      itemName: resolveListedProductName(catalogItem, catalogItem) || catalogItem.name || '',
      quantity: addQuantity,
      unit: catalogItem.unit ?? '',
      costPrice,
      totalPrice: computeOrderLineTotal(addQuantity, costPrice),
      receivedQuantity: 0,
    },
  ]
}

/**
 * Picker options for adding to a draft order: this supplier's active
 * products first, then every other active product, each group A–Z.
 */
export function buildDraftAddItemOptions(stockItems = [], order = {}) {
  const orderSupplierId = normalizeSupplierId(order?.supplierId ?? order?.supplier_id)
  const orderSupplierName = `${order?.supplier ?? ''}`.trim().toLowerCase()
  const active = (stockItems ?? []).filter((item) => item && item.active !== false)
  const isSuppliers = (item) => {
    const itemSupplierId = normalizeSupplierId(item.supplierId ?? item.supplier_id)
    if (orderSupplierId != null && itemSupplierId != null) return itemSupplierId === orderSupplierId
    const itemSupplierName = `${item.supplier ?? ''}`.trim().toLowerCase()
    return Boolean(orderSupplierName) && itemSupplierName === orderSupplierName
  }
  const byName = (a, b) => `${a.name ?? ''}`.localeCompare(`${b.name ?? ''}`)
  return {
    supplierItems: active.filter(isSuppliers).sort(byName),
    otherItems: active.filter((item) => !isSuppliers(item)).sort(byName),
  }
}

export { UNASSIGNED_SUPPLIER }

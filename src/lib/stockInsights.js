import { resolveStockStorageLocation, selectItemsToOrder, computeSuggestedOrder, incomingOrderQuantityByItem } from './stockCatalog'
import { filterStockDashboardItems } from './stockDashboardBrowse'
import { buildStockDashboardSummary, resolveStockItemQuantityStatus } from './stockUtils'
import { isStockItemSupplierInactive } from './stockOrderUtils'
import { t, liveLabels } from '../i18n/i18n'

const STALE_COUNT_DAYS = 14

export const STOCK_ATTENTION_GROUPS = liveLabels(() => ([
  { id: 'out', label: t("Out of stock"), tone: 'danger' },
  { id: 'low', label: t('Low'), tone: 'warning' },
  { id: 'count', label: t("Needs count"), tone: 'warning' },
  { id: 'data', label: t("Missing supplier or cost"), tone: 'muted' },
]))

export function getStockAttentionGroupLabel(groupId, canManage = false) {
  if (groupId === 'data') {
    return canManage ? t("Missing supplier or cost") : t("Missing supplier")
  }

  const group = STOCK_ATTENTION_GROUPS.find((entry) => entry.id === groupId)
  return group?.label ?? groupId
}

function getDaysSince(value, now = new Date()) {
  if (!value) return Number.POSITIVE_INFINITY
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return Number.POSITIVE_INFINITY
  return (now.getTime() - date.getTime()) / 86_400_000
}

export function getStockItemInsights(item, { canManage = false, now = new Date() } = {}) {
  const insights = []
  const supplier = `${item?.supplier ?? ''}`.trim()
  const costPrice = Number(item?.costPrice ?? item?.cost_price)
  const lastCount = item?.lastCount
  const daysSinceCount = getDaysSince(lastCount?.createdAt, now)

  if (!supplier) {
    insights.push({ id: 'no-supplier', label: t("No supplier"), tone: 'warning' })
  }

  if (canManage && (!Number.isFinite(costPrice) || costPrice <= 0)) {
    insights.push({ id: 'no-cost', label: t("No cost price"), tone: 'muted' })
  }

  if (!lastCount?.createdAt || daysSinceCount > STALE_COUNT_DAYS) {
    insights.push({
      id: 'not-counted',
      label: formatLastCountAgeLabel(daysSinceCount, lastCount?.createdAt),
      tone: 'warning',
    })
  }

  return insights
}

function formatLastCountAgeLabel(daysSinceCount, lastCountCreatedAt) {
  if (!lastCountCreatedAt) {
    return t("Last count: never")
  }

  const days = Math.max(0, Math.floor(daysSinceCount))
  if (days === 0) return t("Last count: today")
  if (days === 1) return t("Last count: 1 day ago")
  return t('Last count: {{count}} days ago', { count: days })
}

function itemNeedsCount(item, now = new Date()) {
  const lastCount = item?.lastCount
  const daysSinceCount = getDaysSince(lastCount?.createdAt, now)
  return !lastCount?.createdAt || daysSinceCount > STALE_COUNT_DAYS
}

function itemMissingSupplierOrCost(item, canManage = false) {
  const supplier = `${item?.supplier ?? ''}`.trim()
  const costPrice = Number(item?.costPrice ?? item?.cost_price)

  if (!supplier) return true
  if (canManage && (!Number.isFinite(costPrice) || costPrice <= 0)) return true
  return false
}

function quantityStatus(item) {
  return item?.status || resolveStockItemQuantityStatus(item)
}

/**
 * To-order products grouped by supplier. Membership is selectItemsToOrder,
 * so the group counts add up to the To order KPI (not Out + Low).
 */
/**
 * Out and low match the dashboard KPIs: every active item.
 * The item count is the To order set only.
 * Under target is a to-order item that is neither out nor low.
 */
export function summarizeToOrderBreakdown(items = [], orders = null) {
  const list = Array.isArray(items) ? items : []
  const summary = buildStockDashboardSummary(list, orders)
  const selected = selectItemsToOrder(list, orders)
  let underTarget = 0
  selected.forEach((item) => {
    const status = resolveStockItemQuantityStatus(item)
    if (status !== 'out' && status !== 'low') underTarget += 1
  })
  return {
    total: selected.length,
    out: summary.outOfStock,
    low: summary.lowStock,
    underTarget,
  }
}

/**
 * "24 to order: 9 out, 10 low, 5 below target".
 * Out and low match the Home stock card (catalog on-hand). Below target is a
 * to-order product that is neither out nor low. It is not a storage-shelf par.
 */
export function formatToOrderBreakdown(items = [], summary = null, orders = null) {
  const breakdown = summarizeToOrderBreakdown(items, orders)
  const out = summary && summary.outOfStock != null ? summary.outOfStock : breakdown.out
  const low = summary && summary.lowStock != null ? summary.lowStock : breakdown.low
  return t('{{count}} to order: {{out}} out, {{low}} low, {{under}} below target', {
    count: breakdown.total,
    out,
    low,
    under: breakdown.underTarget,
  })
}

export function buildToOrderSupplierGroups(items = [], suppliers = [], orders = null) {
  const groups = new Map()
  const incomingByItem = Array.isArray(orders) ? incomingOrderQuantityByItem(orders) : null

  selectItemsToOrder(items, orders).forEach((item) => {
    const status = quantityStatus(item)
    // S-04: an inactive supplier is not someone to order from.
    const supplier = isStockItemSupplierInactive(item, suppliers)
      ? t("No supplier")
      : (`${item.supplier ?? ''}`.trim() || t("No supplier"))
    const current = groups.get(supplier) ?? { supplier, count: 0, out: 0, low: 0, quantity: 0 }
    current.count += 1
    current.quantity += computeSuggestedOrder(item, incomingByItem ? (incomingByItem.get(`${item.id}`) || 0) : undefined)
    if (status === 'out' || status === 'low') current[status] += 1
    groups.set(supplier, current)
  })

  return Array.from(groups.values()).sort((left, right) => {
    if (left.count !== right.count) return right.count - left.count
    return left.supplier.localeCompare(right.supplier)
  })
}

/**
 * Products that are in stock but stale or never counted, grouped by storage.
 * Out and low stay on To order so this number stays small.
 */
export function buildToCountStorageGroups(items = [], { canManage = false, now = new Date() } = {}) {
  const groups = new Map()

  ;(items ?? []).forEach((item) => {
    if (!item || item.active === false) return
    const annotated = item.status ? item : { ...item, status: resolveStockItemQuantityStatus(item) }
    if (getStockItemAttentionPriority(annotated, { canManage, now }) !== 'count') return
    const storage = resolveStockStorageLocation(annotated) || 'Unassigned'
    const current = groups.get(storage) ?? { storage, count: 0 }
    current.count += 1
    groups.set(storage, current)
  })

  return Array.from(groups.values()).sort((left, right) => {
    if (left.count !== right.count) return right.count - left.count
    return left.storage.localeCompare(right.storage)
  })
}

export function getStockItemAttentionPriority(item, { canManage = false, now = new Date() } = {}) {
  if (item?.active === false) return null
  if (item.status === 'out') return 'out'
  if (item.status === 'low') return 'low'
  if (itemNeedsCount(item, now)) return 'count'
  if (itemMissingSupplierOrCost(item, canManage)) return 'data'
  return null
}

export function buildStockNeedsAttentionGroups(
  items = [],
  { canManage = false, searchTerm = '', now = new Date() } = {},
) {
  const candidates = filterStockDashboardItems(items, {
    categoryFilter: 'All',
    statusFilter: 'all',
    searchTerm,
  })

  const groups = STOCK_ATTENTION_GROUPS.map((group) => ({ ...group, items: [] }))
  const groupById = Object.fromEntries(groups.map((group) => [group.id, group]))

  candidates.forEach((item) => {
    const priority = getStockItemAttentionPriority(item, { canManage, now })
    if (!priority) return
    groupById[priority].items.push(item)
  })

  groups.forEach((group) => {
    group.items.sort((left, right) => `${left.name ?? ''}`.localeCompare(`${right.name ?? ''}`, undefined, { sensitivity: 'base' }))
    group.label = getStockAttentionGroupLabel(group.id, canManage)
  })

  return groups.filter((group) => group.items.length > 0)
}

/**
 * P8.17.2 — Presentation-only preview limit for Needs Attention rows.
 * Does not change grouping, severity, or which products need attention.
 */
export const STOCK_NEEDS_ATTENTION_PREVIEW_LIMIT = 5

export function sliceStockNeedsAttentionGroupItems(
  items = [],
  {
    limit = STOCK_NEEDS_ATTENTION_PREVIEW_LIMIT,
    expanded = false,
  } = {},
) {
  const list = Array.isArray(items) ? items : []
  const safeLimit = Number.isFinite(Number(limit)) && Number(limit) > 0
    ? Math.floor(Number(limit))
    : STOCK_NEEDS_ATTENTION_PREVIEW_LIMIT

  if (expanded || list.length <= safeLimit) {
    return {
      visibleItems: list,
      hiddenCount: 0,
    }
  }

  return {
    visibleItems: list.slice(0, safeLimit),
    hiddenCount: list.length - safeLimit,
  }
}

export function getStockDashboardEmptyState({
  hasNoItems = false,
  hasNoMatches = false,
  statusFilter = 'all',
  visibilityFilter = 'active',
  hasInactiveProducts = false,
  canManage = false,
} = {}) {
  if (hasNoItems) {
    return {
      title: canManage ? t("No products yet") : t("No stock items"),
      message: canManage
        ? t("Add your first product to start workspace stock tracking.")
        : t("Stock levels will appear here once products are added."),
      showAddButton: canManage,
    }
  }

  if (!hasNoMatches) return null

  if (visibilityFilter === 'inactive') {
    return {
      title: t("No inactive products found"),
      message: t("Deactivated products will appear here."),
      showAddButton: false,
    }
  }

  if (visibilityFilter === 'active' && hasInactiveProducts) {
    return {
      title: t("No active products found"),
      message: t("Try switching Visibility to Inactive or All."),
      showAddButton: false,
    }
  }

  if (statusFilter === 'low') {
    return {
      title: t("No low stock items"),
      message: t("Everything is stocked."),
      showAddButton: false,
    }
  }

  if (statusFilter === 'out') {
    return {
      title: t("No out of stock items"),
      message: t("Everything is stocked."),
      showAddButton: false,
    }
  }

  if (statusFilter === 'order') {
    return {
      title: t("Nothing to order"),
      message: t("Stock levels look healthy."),
      showAddButton: false,
    }
  }

  return {
    title: t("No products found"),
    message: t("Try changing filters or search."),
    showAddButton: false,
  }
}

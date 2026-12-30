import { t, uiLocale } from '../i18n/i18n'
import { computeSuggestedOrder, selectItemsToOrder } from './stockCatalog'
import { isWasteNote } from './stockWaste'
import { getCurrentDateKey } from './currentDateUtils'
import { formatInventoryUnit } from './inventoryUnitDisplay'
import { calendarDayKey, formatInVenueZone, formatTimestampTime24, previousCalendarDayKey } from './timeFormatUtils'

export {
  formatInventoryQuantityNumber,
  formatInventoryUnit,
  formatInventoryUnitLabel,
  formatInventoryUnitLabelForQuantity,
} from './inventoryUnitDisplay'

export const STOCK_MOVEMENT_TYPES = ['receive', 'usage', 'adjustment', 'stock_count']

/**
 * Quantity health only (out / low / ok). Ignores active/inactive lifecycle.
 * Low is on hand at or below the catalog minimum. Target quantity is the
 * order par and does not mark an item Low. Out stays on-hand <= 0.
 */
export function resolveStockItemQuantityStatus(item) {
  const quantity = Number(item?.currentQuantity ?? item?.current_quantity ?? 0)

  if (!Number.isFinite(quantity) || quantity <= 0) return 'out'
  const minimum = Number(item?.minimumQuantity ?? item?.minimum_quantity ?? 0)
  if (Number.isFinite(minimum) && minimum > 0 && quantity <= minimum) return 'low'
  return 'ok'
}

/**
 * Usage ceiling for the movement modal.
 * A selected storage must use that location's balance. Null means the
 * location balance is unknown — do not fall back to global on-hand.
 * With no storage, the ceiling is global on-hand.
 */
export function resolveStockUsageCeiling({
  destinationStorage = null,
  balanceQuantity = null,
  currentQuantity = 0,
} = {}) {
  if (destinationStorage) {
    if (balanceQuantity == null || balanceQuantity === '') return null
    const locationBalance = Number(balanceQuantity)
    return Number.isFinite(locationBalance) ? locationBalance : null
  }
  const onHand = Number(currentQuantity)
  return Number.isFinite(onHand) ? onHand : 0
}

export function resolveStockItemStatus(item) {
  if (!item || item.active === false) return 'inactive'
  return resolveStockItemQuantityStatus(item)
}

export function getStockStatusLabel(status) {
  if (status === 'out') return t("Out of stock")
  if (status === 'low') return t('Low')
  if (status === 'inactive') return t('Inactive')
  return t("In stock")
}

export function getStockStatusShortLabel(status) {
  if (status === 'out') return t('Out')
  if (status === 'low') return t('Low')
  if (status === 'inactive') return t('Inactive')
  return t('OK')
}

function normalizeStockAlertDateKey(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function isStockMovementOnDate(movement, dateKey) {
  const normalizedDateKey = `${dateKey ?? ''}`.trim()
  if (!normalizedDateKey || !movement?.createdAt) return false
  return normalizeStockAlertDateKey(movement.createdAt) === normalizedDateKey
}

export function getStockModuleAlertItems(stockItems = [], limit = 5) {
  const alerts = (stockItems ?? [])
    .filter((item) => item.active !== false)
    .map((item) => ({
      item,
      status: resolveStockItemStatus(item),
    }))
    .filter(({ status }) => status === 'out' || status === 'low')
    .sort((left, right) => {
      if (left.status === right.status) {
        return `${left.item.name ?? ''}`.localeCompare(`${right.item.name ?? ''}`)
      }
      return left.status === 'out' ? -1 : 1
    })
    .map(({ item, status }) => ({
      id: String(item.id),
      name: `${item.name ?? ''}`.trim() || t('Item'),
      status: status === 'out' ? t("Out of Stock") : t("Low Stock"),
      severity: status === 'out' ? 'critical' : 'low',
      quantity: item.currentQuantity,
      unit: item.unit,
    }))

  if (alerts.length <= limit) return alerts
  // Never truncate silently: the home list says how many more are waiting.
  return [
    ...alerts.slice(0, limit),
    {
      id: 'stock-alerts-more',
      name: t('and {{count}} more item', { count: alerts.length - limit }),
      status: '',
      severity: 'low',
      quantity: null,
      unit: '',
      isOverflow: true,
      overflowCount: alerts.length - limit,
    },
  ]
}

export function resolveDashboardStockAlerts(stockItems = [], inventoryAlerts = []) {
  if (stockItems.length > 0) {
    const stockAlerts = getStockModuleAlertItems(stockItems)
    if (stockAlerts.length > 0) return stockAlerts
  }

  return inventoryAlerts
}

export function buildTodayStockActivitySummary(stockItems = [], todayKey = getCurrentDateKey(), movements = null) {
  const normalizedTodayKey = `${todayKey ?? ''}`.trim() || getCurrentDateKey()
  let received = 0
  let usage = 0
  let waste = 0
  let adjustments = 0
  let counts = 0
  let movementCount = 0
  const touchedItemIds = new Set()

  const applyMovement = (movement, itemId) => {
    if (!movement || !isStockMovementOnDate(movement, normalizedTodayKey)) return
    movementCount += 1
    if (itemId != null && `${itemId}` !== '') touchedItemIds.add(String(itemId))
    const quantity = Math.abs(Number(movement.quantity) || 0)

    if (movement.type === 'receive') received += quantity
    else if (movement.type === 'usage') {
      // Waste is recorded as usage with a "Waste · reason" note.
      if (`${movement.note ?? ''}`.startsWith('Waste · ')) waste += quantity
      else usage += quantity
    }
    else if (movement.type === 'waste') waste += quantity
    else if (movement.type === 'adjustment') adjustments += 1
    else if (movement.type === 'stock_count') counts += 1
  }

  if (Array.isArray(movements)) {
    // Every movement recorded today, not just each item's latest one.
    movements.forEach((movement) => {
      applyMovement(movement, movement?.itemId ?? movement?.item_id ?? movement?.stockItemId)
    })
  } else {
    ;(stockItems ?? []).forEach((item) => {
      if (item.active === false) return
      applyMovement(item.lastMovement, item.id)
    })
  }

  return {
    itemsTouched: touchedItemIds.size,
    movementCount,
    received,
    usage,
    waste,
    adjustments,
    counts,
    hasActivity: movementCount > 0,
  }
}

export function formatTodayStockActivityLine(summary) {
  if (!summary?.hasActivity) {
    return t("No stock updates today")
  }

  const parts = []

  if (summary.counts > 0) {
    parts.push(t('{{count}} count', { count: summary.counts }))
  }

  if (summary.received > 0) {
    parts.push(t('{{count}} received', { count: summary.received }))
  }

  if (summary.usage > 0) {
    parts.push(t('{{count}} used', { count: summary.usage }))
  }

  if (summary.waste > 0) {
    parts.push(t('{{count}} waste', { count: summary.waste }))
  }

  if (summary.adjustments > 0) {
    parts.push(t('{{count}} adjustment', { count: summary.adjustments }))
  }

  if (parts.length === 0) {
    const count = Number(summary.itemsTouched) || 0
    return t('{{count}} item updated today', { count })
  }

  return parts.join(' · ')
}

export function buildStockManagerDailySnapshot(
  stockItems = [],
  ordersSummary = {},
  todayKey = getCurrentDateKey(),
) {
  const summary = buildStockDashboardSummary(stockItems)
  const activity = buildTodayStockActivitySummary(stockItems, todayKey)

  return {
    ...summary,
    pendingDeliveries: (Number(ordersSummary.awaitingDeliveryCount) || 0)
      + (Number(ordersSummary.partialCount) || 0),
    draftOrders: Number(ordersSummary.draftCount) || 0,
    pendingOrders: Number(ordersSummary.pendingCount) || 0,
    activityLine: formatTodayStockActivityLine(activity),
    activity,
  }
}

export function buildStockDashboardSummary(items = [], orders = null) {
  const activeItems = (items ?? []).filter((item) => item.active !== false)

  const totalItems = activeItems.length
  // Catalog minimum (on hand > 0 and <= minimum). Not the shelf below-par count.
  const lowStock = activeItems.filter((item) => resolveStockItemStatus(item) === 'low').length
  const outOfStock = activeItems.filter((item) => resolveStockItemStatus(item) === 'out').length
  const totalValue = activeItems.reduce((sum, item) => {
    // Minus stock is worth 0, it never lowers the inventory value.
    const quantity = Math.max(0, Number(item.currentQuantity) || 0)
    const cost = Number(item.costPrice) || 0
    return sum + (quantity * cost)
  }, 0)

  const toOrder = selectItemsToOrder(items, orders).length

  return {
    totalItems,
    lowStock,
    outOfStock,
    toOrder,
    totalValue,
  }
}

/**
 * The one stock health line. Out is on hand <= 0. Low is 0 < on hand <= catalog
 * minimum. Shelf below-par is a different number and is not folded in here.
 */
export function formatSharedStockHealthLine(summary = {}) {
  const outCount = Math.max(0, Number(summary?.outOfStock) || 0)
  const lowCount = Math.max(0, Number(summary?.lowStock) || 0)
  const toOrderCount = Math.max(0, Number(summary?.toOrder) || 0)

  const parts = []
  if (outCount > 0) parts.push(t('{{count}} out', { count: outCount }))
  if (lowCount > 0) parts.push(t('{{count}} low', { count: lowCount }))
  // Same to-order total as Stock overview, so home and stock agree.
  if (toOrderCount > 0) parts.push(t('{{count}} to order', { count: toOrderCount }))
  if (parts.length > 0) return parts.join(' · ')
  return t("Stock levels OK")
}

export function formatStockTotalItemsLabel(totalItems) {
  return String(Number(totalItems) || 0)
}

export function formatStockInactiveNote(inactiveItems = 0) {
  const inactive = Number(inactiveItems) || 0
  if (inactive <= 0) return ''
  return t('+{{count}} inactive', { count: inactive })
}

/** Header total is active products only. */
export function formatStockActiveCountWord(totalItems) {
  const count = Number(totalItems) || 0
  return t('active item', { count })
}

/**
 * Browse count follows the visibility filter, so All can be higher than the
 * active header total. Name that scope so the two numbers are not read as a bug.
 */
export function formatStockBrowseResultCount(visibleCount, matchCount, visibilityFilter = 'active') {
  const visible = Math.max(0, Number(visibleCount) || 0)
  const total = Math.max(0, Number(matchCount) || 0)
  const many = total !== 1
  if (visibilityFilter === 'all') {
    return t(many
      ? 'Showing {{visible}} of {{total}} active and inactive products'
      : 'Showing {{visible}} of {{total}} active and inactive product', { visible, total })
  }
  if (visibilityFilter === 'inactive') {
    return t(many
      ? 'Showing {{visible}} of {{total}} inactive products'
      : 'Showing {{visible}} of {{total}} inactive product', { visible, total })
  }
  return t(many
    ? 'Showing {{visible}} of {{total}} active products'
    : 'Showing {{visible}} of {{total}} active product', { visible, total })
}

export function getStockCategoryFilters(items = []) {
  const categories = new Set()

  ;(items ?? []).forEach((item) => {
    const category = `${item.category ?? ''}`.trim()
    if (category) categories.add(category)
  })

  return ['All', ...Array.from(categories).sort((a, b) => a.localeCompare(b))]
}

export function formatStockCurrency(value) {
  const amount = Number(value) || 0
  return new Intl.NumberFormat(uiLocale('en-US'), {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatStockPurchasePrice(value) {
  const amount = Number(value) || 0
  return new Intl.NumberFormat(uiLocale('en-IE'), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

export function formatStockInventoryValue(value) {
  return formatStockPurchasePrice(value)
}

export function formatStockQuantity(value, unit = '') {
  return formatInventoryUnit(value, unit)
}

export function applyStockMovementQuantity(currentQuantity, type, quantity, { allowNegative = false } = {}) {
  const current = Number(currentQuantity) || 0
  const delta = Number(quantity) || 0
  // Legacy writes keep the 0 floor. History replay passes allowNegative so a
  // quick take beyond stock shows its real minus.
  const floor = (value) => (allowNegative ? value : Math.max(0, value))

  if (type === 'receive') {
    return floor(current + Math.abs(delta))
  }

  if (type === 'usage') {
    return floor(current - Math.abs(delta))
  }

  if (type === 'adjustment') {
    return floor(current + delta)
  }

  if (type === 'stock_count') {
    return Math.max(0, Math.abs(delta))
  }

  return current
}

export function getStockMovementLabel(type, note = '') {
  const movement = type && typeof type === 'object' ? type : null
  const resolvedType = movement ? movement.type : type
  const resolvedNote = movement ? movement.note : note
  if (resolvedType === 'usage' && isWasteNote(resolvedNote)) return 'Waste'
  if (resolvedType === 'receive') return 'Receive'
  if (resolvedType === 'usage') return 'Usage'
  if (resolvedType === 'adjustment') return 'Adjustment'
  if (resolvedType === 'stock_count') return t("Stock count")
  return 'Update'
}

export function formatStockMovementRelativeTime(value, now = new Date(), timeZone = '') {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const time = formatTimestampTime24(date, '', timeZone)
  const todayKey = calendarDayKey(now, timeZone)
  const dateKey = calendarDayKey(date, timeZone)

  if (dateKey && dateKey === todayKey) return `Today ${time}`
  if (dateKey && dateKey === previousCalendarDayKey(todayKey)) return `Yesterday ${time}`

  const dayLabel = formatInVenueZone(date, {
    day: 'numeric',
    month: 'short',
  }, timeZone)

  return `${dayLabel} ${time}`
}

export function formatStockMovementTimestamp(value) {
  return formatStockMovementRelativeTime(value)
}

export function formatStockLastMovementLine(movement) {
  if (!movement?.type) return ''
  const label = getStockMovementLabel(movement)
  const when = formatStockMovementRelativeTime(movement.createdAt)
  return when ? `${label} • ${when}` : label
}

export { computeSuggestedOrder }

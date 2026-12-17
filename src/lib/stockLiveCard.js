import { formatLastCountedLabel, translateLastCountedLabel } from './stockProductHistory'
import { calendarDayKey, formatInVenueZone } from './timeFormatUtils'
import { buildStockOrdersOperationsSummary } from './stockOrderUtils'
import { countBelowParByStorage, formatItemsBelowPar } from './stockStoragePar'
import { t } from '../i18n/i18n'

export function sumBelowParCounts(counts) {
  let total = 0
  counts?.forEach?.((count) => {
    total += Math.max(0, Number(count) || 0)
  })
  return total
}

export function countWorkspaceItemsBelowPar({ balances = [], pars = [] } = {}) {
  return sumBelowParCounts(countBelowParByStorage({ balances, pars }))
}

export function latestStockCountAt(items = []) {
  let latestTime = 0
  let latestValue = null

  ;(items ?? []).forEach((item) => {
    if (item?.active === false) return
    const raw = item?.lastCount?.createdAt ?? item?.lastCount?.created_at ?? null
    const time = raw ? new Date(raw).getTime() : NaN
    if (!Number.isFinite(time) || time <= latestTime) return
    latestTime = time
    latestValue = raw
  })

  return latestValue
}

export function formatLastCountFact(lastCountedAt, now = new Date()) {
  if (!lastCountedAt) return t("No counts yet")
  const label = formatLastCountedLabel({ createdAt: lastCountedAt }, now)
  if (!label || label === 'Never') return t("No counts yet")
  if (label === 'Today') return t("Last count today")
  return t('Last counted {{when}}', { when: translateLastCountedLabel(label) })
}

/**
 * Label for the Today row that opens Inventory Count.
 * Uses the latest posted inventory count, not an unfinished session start.
 */
export function formatInventoryCountFact(postedAt, now = new Date(), timeZone = '') {
  if (!postedAt) return t("No inventory counts yet")
  const date = new Date(postedAt)
  if (Number.isNaN(date.getTime())) return t("No inventory counts yet")

  const sameDay = calendarDayKey(date, timeZone) === calendarDayKey(now, timeZone)
  if (sameDay) return t("Last inventory count today")

  const sameYear = calendarDayKey(date, timeZone).slice(0, 4) === calendarDayKey(now, timeZone).slice(0, 4)
  const label = formatInVenueZone(date, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }, timeZone)
  return t("Last inventory count {{date}}", { date: label })
}

export function buildStockLiveFacts({
  belowParCount = 0,
  parsReady = false,
  orders = [],
  lastInventoryCountAt = null,
  pendingCountSessions = 0,
  pausedCountSessions = 0,
  now = new Date(),
  timeZone = '',
} = {}) {
  const draftCount = buildStockOrdersOperationsSummary(orders).draftCount
  const belowPar = Math.max(0, Number(belowParCount) || 0)

  return {
    belowParLabel: parsReady ? formatItemsBelowPar(belowPar) : t("Pars not available yet"),
    belowParTone: parsReady && belowPar > 0 ? 'warning' : 'default',
    draftCount,
    draftLabel: t('{{count}} open draft', { count: draftCount }),
    draftTone: draftCount > 0 ? 'warning' : 'default',
    lastCountLabel: formatInventoryCountFact(lastInventoryCountAt, now, timeZone),
    pendingCountSessions: Math.max(0, Number(pendingCountSessions) || 0),
    pendingCountLabel: pausedCountSessions > 0
      ? t('{{count}} count paused — continue', { count: pausedCountSessions })
      : t('{{count}} count in progress', { count: Math.max(0, Number(pendingCountSessions) || 0) }),
  }
}

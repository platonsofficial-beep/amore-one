import { getCurrentDateKey } from './currentDateUtils'
import { getPreviousDateKey } from './shiftActiveUtils'
import { getWeekStartDate, parseLocalDate } from './weekUtils'
import { t, uiLocale } from '../i18n/i18n'

/**
 * The venue's service day for the Today screen.
 *
 * A night venue does not turn the page at midnight: until the early-morning
 * cutoff (the same 05:00 the reservation auto-close uses) the main day is
 * yesterday's service — Friday night is still Friday night at Saturday
 * 02:04. After the cutoff the service day is the calendar day.
 *
 * This resolver only drives the Today screen. Reservations, schedule
 * editing and reports keep their calendar dates (full business-day is a
 * later package).
 */
export const SERVICE_DAY_CUTOFF_MINUTES = 5 * 60

export function resolveServiceDay({ now = new Date(), timeZone = '', nowMinutes = null } = {}) {
  const calendarDayKey = getCurrentDateKey(now, timeZone)
  const minutes = Number.isFinite(nowMinutes)
    ? nowMinutes
    : (now.getHours() * 60 + now.getMinutes())
  const isNightService = minutes < SERVICE_DAY_CUTOFF_MINUTES
  const serviceDayKey = isNightService ? getPreviousDateKey(calendarDayKey) : calendarDayKey
  return {
    calendarDayKey,
    serviceDayKey,
    isNightService,
    nowMinutes: minutes,
    phase: resolveDayPhase(minutes),
  }
}

/**
 * Simple day phase from the clock: preparation before service, service in
 * the evening, closing after midnight. Used only to order Today sections.
 */
export function resolveDayPhase(nowMinutes) {
  if (!Number.isFinite(nowMinutes)) return 'service'
  if (nowMinutes < SERVICE_DAY_CUTOFF_MINUTES) return 'closing'
  if (nowMinutes < 17 * 60) return 'prep'
  return 'service'
}

export function formatServiceDayLabel({ serviceDayKey = '', isNightService = false } = {}) {
  if (!serviceDayKey) return ''
  const [year, month, day] = serviceDayKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const dayLabel = new Intl.DateTimeFormat(uiLocale('en-GB'), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(date)
  if (!isNightService) return dayLabel
  // «Βραδινή βάρδια · Παρασκευή 18 Δεκεμβρίου» — avoids weekday genitive
  // grammar («Παρασκευής») that a plain weekday name cannot produce.
  return `${t('Night shift')} · ${dayLabel}`
}

/**
 * Which schedule weeks Today must have loaded. Weeks run Monday–Sunday,
 * so early Monday (before the 05:00 cutoff) the service day is Sunday of
 * the PREVIOUS week: loading only the calendar week would lose Sunday
 * night's team. Every other moment the service day sits in the calendar
 * week and one week is enough.
 */
export function resolveTodayWeekStarts({ calendarDayKey = '', serviceDayKey = '' } = {}) {
  const calendarWeekStart = calendarDayKey
    ? getWeekStartDate(parseLocalDate(calendarDayKey))
    : ''
  const serviceWeekStart = serviceDayKey
    ? getWeekStartDate(parseLocalDate(serviceDayKey))
    : calendarWeekStart
  const weekStarts = [...new Set([serviceWeekStart, calendarWeekStart].filter(Boolean))]
  return {
    calendarWeekStart,
    serviceWeekStart,
    weekStarts,
    needsServiceWeek: Boolean(serviceWeekStart) && serviceWeekStart !== calendarWeekStart,
  }
}

/**
 * Merge row lists from two loaded weeks, dropping only true duplicates:
 * the same row id appearing twice. Rows are never merged or hidden by
 * name, date or anything else; rows without an id are always kept.
 */
export function mergeRowsById(...lists) {
  const seenIds = new Set()
  const merged = []
  for (const list of lists) {
    for (const row of list ?? []) {
      const id = row?.id === null || row?.id === undefined ? '' : `${row.id}`.trim()
      if (id) {
        if (seenIds.has(id)) continue
        seenIds.add(id)
      }
      merged.push(row)
    }
  }
  return merged
}

export function formatDayPhaseLabel(phase) {
  if (phase === 'prep') return t('Preparation')
  if (phase === 'closing') return t('Closing')
  return t('In service')
}

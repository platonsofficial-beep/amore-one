import { getCurrentDateKey } from './currentDateUtils'
import { getPreviousDateKey } from './shiftActiveUtils'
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

export function formatDayPhaseLabel(phase) {
  if (phase === 'prep') return t('Preparation')
  if (phase === 'closing') return t('Closing')
  return t('In service')
}

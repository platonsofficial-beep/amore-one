import { parseTimeToMinutes } from './shiftHoursUtils'

/**
 * One shared answer to "is this shift active right now?".
 *
 * A shift is an absolute interval: it starts on its own date at its start
 * time and, when the end time is not after the start time, it ends after
 * midnight on the next calendar day. Comparing that interval with "now"
 * (calendar date + minutes) is what stops tonight's 18:00–03:00 shift from
 * looking active at 02:04 in the morning, and keeps yesterday's night
 * shift active until it really ends.
 */

const DAY_MINUTES = 1440

export function normalizeShiftDateKey(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  return raw.slice(0, 10)
}

export function shiftDateKeyOf(shift) {
  return normalizeShiftDateKey(
    shift?.date ?? shift?.shiftDate ?? shift?.shift_date ?? shift?.dateKey ?? '',
  )
}

export function shiftStartMinutesOf(shift) {
  return parseTimeToMinutes(shift?.startTime ?? shift?.start_time ?? shift?.start ?? '')
}

export function shiftEndMinutesOf(shift) {
  return parseTimeToMinutes(shift?.endTime ?? shift?.end_time ?? shift?.end ?? '')
}

export function isOvernightShiftTimes(startMinutes, endMinutes) {
  if (startMinutes === null || endMinutes === null) return false
  return endMinutes <= startMinutes
}

function dateKeyToDayNumber(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(`${dateKey ?? ''}`.trim())
  if (!match) return null
  const [, year, month, day] = match
  const ms = Date.UTC(Number(year), Number(month) - 1, Number(day))
  if (Number.isNaN(ms)) return null
  return Math.round(ms / 86400000)
}

export function addDaysToDateKey(dateKey, days) {
  const dayNumber = dateKeyToDayNumber(dateKey)
  if (dayNumber === null) return ''
  const date = new Date((dayNumber + days) * 86400000)
  return date.toISOString().slice(0, 10)
}

export function getPreviousDateKey(dateKey) {
  return addDaysToDateKey(dateKey, -1)
}

/**
 * Classify a shift against "now".
 *
 * @param {{dateKey?: string, startMinutes?: number|null, endMinutes?: number|null}} shift
 * @param {{todayKey: string, nowMinutes: number}} now
 *   todayKey is the CALENDAR date of now (not the service day), nowMinutes
 *   is minutes since calendar midnight in the venue timezone.
 * @returns {'active'|'upcoming'|'finished'|'other-day'}
 */
export function classifyShiftNow(shift, { todayKey = '', nowMinutes = null } = {}) {
  const dateKey = normalizeShiftDateKey(shift?.dateKey ?? shift?.date ?? '')
  const startMinutes = shift?.startMinutes ?? null
  const endMinutes = shift?.endMinutes ?? null
  if (!dateKey || startMinutes === null || endMinutes === null) return 'other-day'
  if (startMinutes === endMinutes) return 'other-day'
  if (!Number.isFinite(nowMinutes)) return 'other-day'

  const shiftDay = dateKeyToDayNumber(dateKey)
  const todayDay = dateKeyToDayNumber(todayKey)
  if (shiftDay === null || todayDay === null) return 'other-day'

  const dayOffset = shiftDay - todayDay
  const startAbs = dayOffset * DAY_MINUTES + startMinutes
  const endAbs = dayOffset * DAY_MINUTES + endMinutes
    + (isOvernightShiftTimes(startMinutes, endMinutes) ? DAY_MINUTES : 0)

  if (nowMinutes >= startAbs && nowMinutes < endAbs) return 'active'
  if (nowMinutes < startAbs) return dayOffset <= 1 ? 'upcoming' : 'other-day'
  return dayOffset >= -1 ? 'finished' : 'other-day'
}

export function classifyShiftObjectNow(shift, now) {
  return classifyShiftNow({
    dateKey: shiftDateKeyOf(shift),
    startMinutes: shiftStartMinutesOf(shift),
    endMinutes: shiftEndMinutesOf(shift),
  }, now)
}

export function isShiftActiveNow(shift, now) {
  return classifyShiftObjectNow(shift, now) === 'active'
}

/**
 * Shifts that belong to a service day: everything dated that day, plus
 * previous-day overnight shifts that are still running (carryover), so the
 * night crew does not vanish at midnight.
 */
export function selectServiceDayShifts(shifts = [], { serviceDayKey = '', todayKey = '', nowMinutes = null } = {}) {
  const previousKey = getPreviousDateKey(serviceDayKey)
  return (shifts ?? []).filter((shift) => {
    const dateKey = shiftDateKeyOf(shift)
    if (dateKey === serviceDayKey) return true
    if (dateKey !== previousKey) return false
    return isShiftActiveNow(shift, { todayKey: todayKey || serviceDayKey, nowMinutes })
  })
}

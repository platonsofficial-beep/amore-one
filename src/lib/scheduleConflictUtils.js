import { isEmployeeUnavailable } from './scheduleDropUtils'
import { parseTimeToMinutes } from './shiftHoursUtils'
import { normalizeTimeValue } from './timeFormatUtils'

function normalizeShiftDate(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

const MINUTES_PER_DAY = 1440

function dateKeyToDayNumber(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizeShiftDate(dateKey))
  if (!match) return null
  const [, year, month, day] = match.map(Number)
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000)
}

/**
 * Absolute interval for a shift, in minutes since the epoch day.
 * An end at or before the start means the shift runs past midnight into
 * the next calendar day (18:00-02:00 ends the following morning), so
 * overnight shifts compare correctly against next-day early shifts and
 * never against same-day early-morning ones. Equal start/end is invalid
 * and returns null, matching the rest of the schedule code.
 */
export function shiftAbsoluteInterval({ date, startTime, endTime } = {}) {
  const dayNumber = dateKeyToDayNumber(date)
  const startMinutes = parseTimeToMinutes(normalizeTimeValue(startTime))
  const endMinutes = parseTimeToMinutes(normalizeTimeValue(endTime))
  if (dayNumber === null || startMinutes === null || endMinutes === null) return null
  if (startMinutes === endMinutes) return null

  const start = dayNumber * MINUTES_PER_DAY + startMinutes
  const end = dayNumber * MINUTES_PER_DAY + endMinutes
    + (endMinutes < startMinutes ? MINUTES_PER_DAY : 0)
  return { start, end }
}

export function shiftIntervalsOverlap(intervalA, intervalB) {
  if (!intervalA || !intervalB) return false
  return intervalA.start < intervalB.end && intervalA.end > intervalB.start
}

/** True when two dated shifts overlap in absolute time (overnight aware). */
export function shiftsOverlapAbsolute(shiftA, shiftB) {
  return shiftIntervalsOverlap(
    shiftAbsoluteInterval({
      date: shiftA?.date ?? shiftA?.shift_date,
      startTime: shiftA?.startTime ?? shiftA?.start_time,
      endTime: shiftA?.endTime ?? shiftA?.end_time,
    }),
    shiftAbsoluteInterval({
      date: shiftB?.date ?? shiftB?.shift_date,
      startTime: shiftB?.startTime ?? shiftB?.start_time,
      endTime: shiftB?.endTime ?? shiftB?.end_time,
    }),
  )
}

/**
 * Returns a scheduling conflict type for display logic.
 * Capacity issues (overstaffed cells) are intentionally excluded.
 * `dayShifts` may hold more than one day (the loaded week): overlap is
 * checked in absolute time, so an overnight shift conflicts with an
 * early shift on the following day when both are in the list.
 */
export function getShiftSchedulingConflictType(shift, {
  employees = [],
  dayShifts = [],
  excludeShiftId = null,
} = {}) {
  if (!shift) return null

  const employee = (employees ?? []).find((entry) => String(entry.id) === String(shift.employeeId))
  if (isEmployeeUnavailable(employee)) {
    return 'unavailable'
  }

  const shiftDate = normalizeShiftDate(shift.date)
  const startTime = normalizeTimeValue(shift.startTime)
  const endTime = normalizeTimeValue(shift.endTime)
  const role = `${shift.role ?? ''}`.trim()
  const area = `${shift.area ?? ''}`.trim()

  if (!shift.employeeId || !shiftDate || !startTime || !endTime || !role || !area) {
    return 'invalid'
  }

  const interval = shiftAbsoluteInterval({ date: shiftDate, startTime, endTime })
  if (!interval) {
    return 'invalid'
  }

  const hasOverlap = (dayShifts ?? []).some((entry) => {
    if (excludeShiftId && String(entry.id) === String(excludeShiftId)) return false
    if (shift.id && String(entry.id) === String(shift.id)) return false
    if (String(entry.employeeId ?? entry.employee_id ?? '') !== String(shift.employeeId)) return false

    return shiftIntervalsOverlap(interval, shiftAbsoluteInterval({
      date: entry.date ?? entry.shift_date,
      startTime: entry.startTime ?? entry.start_time,
      endTime: entry.endTime ?? entry.end_time,
    }))
  })

  if (hasOverlap) {
    return 'overlap'
  }

  return null
}

export function shiftHasSchedulingConflict(shift, options = {}) {
  return Boolean(getShiftSchedulingConflictType(shift, options))
}

export function getRestOfWeekDateKeys(shiftDate, weekDateKeys = []) {
  const normalizedShiftDate = normalizeShiftDate(shiftDate)
  const normalizedWeekKeys = (weekDateKeys ?? []).map((key) => normalizeShiftDate(key)).filter(Boolean)
  const sourceIndex = normalizedWeekKeys.indexOf(normalizedShiftDate)

  if (sourceIndex < 0) {
    return []
  }

  return normalizedWeekKeys.slice(sourceIndex + 1)
}

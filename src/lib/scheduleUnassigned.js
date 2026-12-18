import { getLocale, t } from '../i18n/i18n'
import { validateShiftTemplateReference } from './shiftIntegrity'
import { normalizeTimeValue } from './timeFormatUtils'

/** A shift nobody is assigned to yet (employee deleted, or template load
 *  / auto-fill without employees). It blocks publishing until a manager
 *  assigns someone or deletes it, so it must stay visible. */
export function isUnassignedShift(shift) {
  return !`${shift?.employeeId ?? shift?.employee_id ?? ''}`.trim()
}

export function collectUnassignedShifts(shifts = []) {
  return (shifts ?? [])
    .filter((shift) => isUnassignedShift(shift))
    .sort((a, b) => {
      const dateA = `${a.date ?? a.shift_date ?? ''}`.slice(0, 10)
      const dateB = `${b.date ?? b.shift_date ?? ''}`.slice(0, 10)
      if (dateA !== dateB) return dateA.localeCompare(dateB)
      return `${a.startTime ?? a.start_time ?? ''}`.localeCompare(`${b.startTime ?? b.start_time ?? ''}`)
    })
}

/**
 * Shifts that would make the server reject the whole week on publish,
 * with the reason for each: no employee, missing/equal times, or a
 * template reference that matches no active template. Mirrors the
 * server-side validation so the manager hears about it, by name,
 * before anything is sent.
 */
export function collectPublishBlockingShifts(shifts = [], { knownTemplateIds = null } = {}) {
  const blocking = []
  ;(shifts ?? []).forEach((shift) => {
    const startTime = normalizeTimeValue(shift?.startTime ?? shift?.start_time)
    const endTime = normalizeTimeValue(shift?.endTime ?? shift?.end_time)
    if (isUnassignedShift(shift)) {
      blocking.push({ shift, reason: 'unassigned' })
      return
    }
    if (!startTime || !endTime || startTime === endTime) {
      blocking.push({ shift, reason: 'invalid-time' })
      return
    }
    try {
      validateShiftTemplateReference({
        shiftTemplateId: shift.shiftTemplateId ?? shift.shift_template_id,
        knownTemplateIds,
        requireTemplateId: false,
      })
    } catch {
      blocking.push({ shift, reason: 'unknown-template' })
    }
  })
  return blocking
}

function formatShiftDayLabel(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(`${dateKey ?? ''}`.slice(0, 10))
  if (!match) return `${dateKey ?? ''}`
  const [, year, month, day] = match.map(Number)
  // Noon UTC keeps the calendar day stable in every timezone.
  const date = new Date(Date.UTC(year, month - 1, day, 12))
  return new Intl.DateTimeFormat(getLocale() === 'el' ? 'el-GR' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date)
}

export function describeBlockingShift({ shift, reason }) {
  const dayLabel = formatShiftDayLabel(shift?.date ?? shift?.shift_date)
  const startTime = normalizeTimeValue(shift?.startTime ?? shift?.start_time)
  const endTime = normalizeTimeValue(shift?.endTime ?? shift?.end_time)
  const timeLabel = startTime && endTime ? `${startTime}–${endTime}` : t('no time set')
  const reasonLabel = reason === 'unassigned'
    ? t('no employee assigned')
    : reason === 'invalid-time'
      ? t('invalid start/end time')
      : t('unknown shift template')
  return `${dayLabel}, ${timeLabel} (${reasonLabel})`
}

const MAX_NAMED_BLOCKING_SHIFTS = 8

/** Publish error naming the offending shifts, in the app language. */
export function formatPublishBlockingMessage(blocking = []) {
  const named = blocking.slice(0, MAX_NAMED_BLOCKING_SHIFTS).map(describeBlockingShift)
  const rest = blocking.length - named.length
  const list = rest > 0
    ? `${named.join('; ')}; ${t('and {{count}} more', { count: rest })}`
    : named.join('; ')
  return t('Cannot publish yet: {{count}} shift(s) need attention first: {{list}}. Assign an employee or delete each one, then publish again.', {
    count: blocking.length,
    list,
  })
}

import { EMPLOYEE_AVAILABILITY_STATUS, summarizeAvailabilityWeek } from './employeeAvailabilityUtils'
import { t, liveLabels } from '../i18n/i18n'

export const SCHEDULE_AVAILABILITY_INDICATORS = liveLabels(() => (Object.freeze({
  available: Object.freeze({
    tone: 'available',
    label: 'Available',
  }),
  preferred: Object.freeze({
    tone: 'preferred',
    label: 'Preferred',
  }),
  unavailable: Object.freeze({
    tone: 'unavailable',
    label: 'Unavailable',
  }),
  leave: Object.freeze({
    tone: 'leave',
    label: 'Leave',
  }),
  empty: Object.freeze({
    tone: 'empty',
    label: t("No availability submitted"),
  }),
  loading: Object.freeze({
    tone: 'loading',
    label: t("Loading availability"),
  }),
})))

const DAY_OF_WEEK_BY_INDEX = Object.freeze([
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
])

export function getAvailabilityDayOfWeekFromDateKey(dateKey) {
  const match = `${dateKey ?? ''}`.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null

  const date = new Date(year, month - 1, day)
  return DAY_OF_WEEK_BY_INDEX[date.getDay()] ?? null
}

export function mapAvailabilityStatusToIndicator(status) {
  switch (`${status ?? ''}`.trim().toUpperCase()) {
    case EMPLOYEE_AVAILABILITY_STATUS.UNAVAILABLE.key:
      return SCHEDULE_AVAILABILITY_INDICATORS.unavailable
    case EMPLOYEE_AVAILABILITY_STATUS.PREFERRED.key:
      return SCHEDULE_AVAILABILITY_INDICATORS.preferred
    case EMPLOYEE_AVAILABILITY_STATUS.AVAILABLE.key:
    default:
      return SCHEDULE_AVAILABILITY_INDICATORS.available
  }
}

export function resolveScheduleAvailabilityDayIndicator({
  dayOfWeek,
  employeeAvailability = null,
  isLoading = false,
  loadFailed = false,
}) {
  if (isLoading) {
    return SCHEDULE_AVAILABILITY_INDICATORS.loading
  }

  if (loadFailed || !employeeAvailability?.hasSubmitted) {
    return SCHEDULE_AVAILABILITY_INDICATORS.empty
  }

  const entry = employeeAvailability?.week?.days?.find((day) => day.dayOfWeek === dayOfWeek) ?? null
  return mapAvailabilityStatusToIndicator(entry?.status)
}

function readLeaveDateKey(value) {
  return `${value ?? ''}`.trim().slice(0, 10)
}

export function findApprovedLeaveForDate(approvedLeaveRecords = [], employeeId, dateKey) {
  const normalizedEmployeeId = `${employeeId ?? ''}`.trim()
  const normalizedDateKey = readLeaveDateKey(dateKey)
  if (!normalizedEmployeeId || !normalizedDateKey) return null

  return (approvedLeaveRecords ?? []).find((record) => {
    const recordEmployeeId = `${record?.employeeId ?? record?.employee_id ?? ''}`.trim()
    if (recordEmployeeId !== normalizedEmployeeId) return false
    const status = `${record?.status ?? ''}`.trim().toLowerCase()
    if (status && status !== 'approved') return false
    const startDate = readLeaveDateKey(record?.startDate ?? record?.start_date)
    const endDate = readLeaveDateKey(record?.endDate ?? record?.end_date) || startDate
    return Boolean(startDate) && startDate <= normalizedDateKey && normalizedDateKey <= endDate
  }) ?? null
}

function formatAvailabilityHours(entry) {
  const startTime = `${entry?.startTime ?? ''}`.trim().slice(0, 5)
  const endTime = `${entry?.endTime ?? ''}`.trim().slice(0, 5)
  if (startTime && endTime) return `${startTime}–${endTime}`
  return startTime || endTime || ''
}

/**
 * Compact text marker for one employee-day in the manager schedule.
 * Returns null when there is nothing worth showing in the cell
 * (plain available with no hours, or no submission yet).
 * Approved leave wins over the weekly availability declaration.
 */
export function resolveScheduleDayMarker({
  dateKey,
  employeeId = '',
  employeeAvailability = null,
  approvedLeaveRecords = [],
  isLoading = false,
  loadFailed = false,
} = {}) {
  if (findApprovedLeaveForDate(approvedLeaveRecords, employeeId, dateKey)) {
    return { tone: 'leave', label: t("Leave"), hoursLabel: '' }
  }

  if (isLoading || loadFailed || !employeeAvailability?.hasSubmitted) return null

  const dayOfWeek = getAvailabilityDayOfWeekFromDateKey(dateKey)
  const entry = employeeAvailability?.week?.days?.find((day) => day.dayOfWeek === dayOfWeek) ?? null
  if (!entry) return null

  const status = `${entry.status ?? ''}`.trim().toUpperCase()
  const hoursLabel = formatAvailabilityHours(entry)

  if (status === EMPLOYEE_AVAILABILITY_STATUS.UNAVAILABLE.key) {
    return { tone: 'unavailable', label: t("Day off"), hoursLabel: '' }
  }
  if (status === EMPLOYEE_AVAILABILITY_STATUS.PREFERRED.key) {
    return { tone: 'preferred', label: t("Preferred"), hoursLabel }
  }
  if (hoursLabel) {
    return { tone: 'available', label: t("Available"), hoursLabel }
  }
  return null
}

/**
 * Warning check before a manager assigns a shift: returns a conflict when
 * the employee has approved leave on that date, or declared that weekday
 * as a day off (UNAVAILABLE) for that week. Approved leave wins when both
 * apply. Returns null when there is nothing to warn about (available,
 * preferred, or no availability submitted for that week).
 */
export function resolveShiftDayOffConflict({
  dateKey,
  employeeId = '',
  employeeAvailability = null,
  approvedLeaveRecords = [],
} = {}) {
  const normalizedDateKey = readLeaveDateKey(dateKey)
  if (!normalizedDateKey || !`${employeeId ?? ''}`.trim()) return null

  if (findApprovedLeaveForDate(approvedLeaveRecords, employeeId, normalizedDateKey)) {
    return { type: 'leave', dateKey: normalizedDateKey, employeeId: `${employeeId}`.trim() }
  }

  if (!employeeAvailability?.hasSubmitted) return null

  const dayOfWeek = getAvailabilityDayOfWeekFromDateKey(normalizedDateKey)
  const entry = employeeAvailability?.week?.days?.find((day) => day.dayOfWeek === dayOfWeek) ?? null
  if (`${entry?.status ?? ''}`.trim().toUpperCase() === EMPLOYEE_AVAILABILITY_STATUS.UNAVAILABLE.key) {
    return { type: 'day-off', dateKey: normalizedDateKey, employeeId: `${employeeId}`.trim() }
  }

  return null
}

export function formatScheduleDayMarkerLabel(marker) {
  if (!marker) return ''
  return marker.hoursLabel ? `${marker.label} ${marker.hoursLabel}` : marker.label
}

export function buildScheduleAvailabilityDayIndicators({
  weekDays = [],
  employeeId = '',
  employeeAvailability = null,
  approvedLeaveRecords = [],
  isLoading = false,
  loadFailed = false,
}) {
  return weekDays.map((day) => {
    const dayOfWeek = getAvailabilityDayOfWeekFromDateKey(day.key)
    const marker = resolveScheduleDayMarker({
      dateKey: day.key,
      employeeId,
      employeeAvailability,
      approvedLeaveRecords,
      isLoading,
      loadFailed,
    })
    const indicator = marker?.tone === 'leave'
      ? SCHEDULE_AVAILABILITY_INDICATORS.leave
      : resolveScheduleAvailabilityDayIndicator({
        dayOfWeek,
        employeeAvailability,
        isLoading,
        loadFailed,
      })

    return {
      dateKey: day.key,
      dayLabel: day.label,
      dayOfWeek,
      indicator,
      marker,
    }
  })
}

export function formatScheduleAvailabilityChipLabel(employeeAvailability, {
  isLoading = false,
  loadFailed = false,
} = {}) {
  if (isLoading) return t("Loading availability")
  if (loadFailed) return t("Availability unavailable")
  if (!employeeAvailability?.hasSubmitted) return t("No availability")
  return summarizeAvailabilityWeek(employeeAvailability.week)
}

export function buildScheduleAvailabilityLookupKey(workspaceId, weekStartDate, employeeIds = []) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedWeekStartDate = `${weekStartDate ?? ''}`.trim().slice(0, 10)
  const normalizedEmployeeIds = [...new Set(
    (employeeIds ?? []).map((employeeId) => `${employeeId ?? ''}`.trim()).filter(Boolean),
  )].sort().join('|')

  return `${normalizedWorkspaceId}|${normalizedWeekStartDate}|${normalizedEmployeeIds}`
}

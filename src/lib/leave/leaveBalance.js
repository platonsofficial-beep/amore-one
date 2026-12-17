import { LEAVE_STATUS, LEAVE_TYPE } from './leaveConstants'
import {
  readLeaveEndDate,
  readLeaveStartDate,
  readLeaveStatus,
} from './leaveDateUtils'

/**
 * Leave balance for one calendar year.
 *
 * Only approved vacation days count as "used"; pending vacation days are
 * reported separately so staff can see what is awaiting a decision.
 * Ranges that cross the year boundary are clamped to the year.
 * A null/unknown entitlement yields remainingDays = null (unknown),
 * never a guessed number.
 */

export function normalizeAnnualLeaveDays(value) {
  if (value === null || value === undefined || `${value}`.trim() === '') return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return parsed
}

function readLeaveType(leave) {
  return `${leave?.leaveType ?? leave?.leave_type ?? ''}`.trim().toLowerCase()
}

function inclusiveDaysBetween(startKey, endKey) {
  const [startYear, startMonth, startDay] = startKey.split('-').map(Number)
  const [endYear, endMonth, endDay] = endKey.split('-').map(Number)
  const startUtc = Date.UTC(startYear, startMonth - 1, startDay)
  const endUtc = Date.UTC(endYear, endMonth - 1, endDay)
  return Math.round((endUtc - startUtc) / 86400000) + 1
}

export function countLeaveDaysInYear(leave, year) {
  const startDate = readLeaveStartDate(leave)
  const endDate = readLeaveEndDate(leave)
  if (!startDate || !endDate || endDate < startDate) return 0

  const yearStart = `${year}-01-01`
  const yearEnd = `${year}-12-31`
  const clampedStart = [startDate, yearStart].sort().at(-1)
  const clampedEnd = [endDate, yearEnd].sort().at(0)
  if (clampedEnd < clampedStart) return 0

  return inclusiveDaysBetween(clampedStart, clampedEnd)
}

export function computeLeaveBalance({
  entitlementDays = null,
  leaveRequests = [],
  year = new Date().getFullYear(),
} = {}) {
  const entitlement = normalizeAnnualLeaveDays(entitlementDays)
  const records = Array.isArray(leaveRequests) ? leaveRequests : []

  let usedDays = 0
  let pendingDays = 0

  records.forEach((leave) => {
    if (readLeaveType(leave) !== LEAVE_TYPE.VACATION) return
    const status = readLeaveStatus(leave)
    if (status === LEAVE_STATUS.APPROVED) {
      usedDays += countLeaveDaysInYear(leave, year)
    } else if (status === LEAVE_STATUS.PENDING) {
      pendingDays += countLeaveDaysInYear(leave, year)
    }
  })

  return {
    year,
    entitlementDays: entitlement,
    usedDays,
    pendingDays,
    remainingDays: entitlement === null ? null : entitlement - usedDays,
  }
}

export function isValidAnnualLeaveDaysInput(value) {
  if (value === null || value === undefined || `${value}`.trim() === '') return true
  const parsed = Number(`${value}`.trim())
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 366
}

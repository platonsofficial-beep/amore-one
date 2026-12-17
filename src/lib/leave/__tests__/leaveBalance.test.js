// @vitest-environment node

import { describe, expect, it } from 'vitest'
import {
  computeLeaveBalance,
  countLeaveDaysInYear,
  isValidAnnualLeaveDaysInput,
  normalizeAnnualLeaveDays,
} from '../leaveBalance'

const vacation = (status, startDate, endDate) => ({
  leaveType: 'vacation',
  status,
  startDate,
  endDate,
})

describe('leaveBalance', () => {
  it('counts approved vacation days inclusively', () => {
    const balance = computeLeaveBalance({
      entitlementDays: 25,
      year: 2026,
      leaveRequests: [vacation('approved', '2026-07-10', '2026-07-14')],
    })
    expect(balance.usedDays).toBe(5)
    expect(balance.remainingDays).toBe(20)
    expect(balance.pendingDays).toBe(0)
  })

  it('reports pending vacation separately and ignores other types/statuses', () => {
    const balance = computeLeaveBalance({
      entitlementDays: 20,
      year: 2026,
      leaveRequests: [
        vacation('pending', '2026-08-01', '2026-08-03'),
        vacation('rejected', '2026-08-10', '2026-08-12'),
        vacation('cancelled', '2026-09-01', '2026-09-02'),
        { leaveType: 'sick', status: 'approved', startDate: '2026-05-01', endDate: '2026-05-04' },
      ],
    })
    expect(balance.usedDays).toBe(0)
    expect(balance.pendingDays).toBe(3)
    expect(balance.remainingDays).toBe(20)
  })

  it('clamps ranges to the calendar year bounds', () => {
    expect(countLeaveDaysInYear(vacation('approved', '2025-12-29', '2026-01-03'), 2026)).toBe(3)
    expect(countLeaveDaysInYear(vacation('approved', '2026-12-30', '2027-01-04'), 2026)).toBe(2)
    expect(countLeaveDaysInYear(vacation('approved', '2025-06-01', '2025-06-05'), 2026)).toBe(0)
  })

  it('returns unknown remaining when entitlement is not set', () => {
    const balance = computeLeaveBalance({
      entitlementDays: null,
      year: 2026,
      leaveRequests: [vacation('approved', '2026-07-10', '2026-07-11')],
    })
    expect(balance.entitlementDays).toBeNull()
    expect(balance.usedDays).toBe(2)
    expect(balance.remainingDays).toBeNull()
  })

  it('supports half-day entitlements and snake_case records', () => {
    const balance = computeLeaveBalance({
      entitlementDays: '22.5',
      year: 2026,
      leaveRequests: [
        { leave_type: 'vacation', status: 'approved', start_date: '2026-07-10', end_date: '2026-07-10' },
      ],
    })
    expect(balance.remainingDays).toBe(21.5)
  })

  it('normalizes and validates entitlement input', () => {
    expect(normalizeAnnualLeaveDays('')).toBeNull()
    expect(normalizeAnnualLeaveDays('abc')).toBeNull()
    expect(normalizeAnnualLeaveDays(-1)).toBeNull()
    expect(normalizeAnnualLeaveDays(0)).toBe(0)
    expect(isValidAnnualLeaveDaysInput('')).toBe(true)
    expect(isValidAnnualLeaveDaysInput('25')).toBe(true)
    expect(isValidAnnualLeaveDaysInput('366')).toBe(true)
    expect(isValidAnnualLeaveDaysInput('367')).toBe(false)
    expect(isValidAnnualLeaveDaysInput('-2')).toBe(false)
    expect(isValidAnnualLeaveDaysInput('many')).toBe(false)
  })
})

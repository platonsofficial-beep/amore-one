// @vitest-environment node

import { describe, expect, it } from 'vitest'
import { setAvailabilityForDay, createEmptyAvailabilityWeek } from './employeeAvailabilityUtils'
import {
  buildScheduleAvailabilityDayIndicators,
  buildScheduleAvailabilityLookupKey,
  findApprovedLeaveForDate,
  formatScheduleDayMarkerLabel,
  getAvailabilityDayOfWeekFromDateKey,
  mapAvailabilityStatusToIndicator,
  formatScheduleAvailabilityChipLabel,
  resolveScheduleAvailabilityDayIndicator,
  resolveScheduleDayMarker,
  resolveShiftDayOffConflict,
  SCHEDULE_AVAILABILITY_INDICATORS,
} from './scheduleAvailabilityPresentation'

const WEEK_DAYS = [
  { key: '2026-07-13', label: 'Mon', shortDate: 'Jul 13' },
  { key: '2026-07-14', label: 'Tue', shortDate: 'Jul 14' },
  { key: '2026-07-15', label: 'Wed', shortDate: 'Jul 15' },
]

describe('scheduleAvailabilityPresentation', () => {
  it('maps availability statuses to schedule indicators', () => {
    expect(mapAvailabilityStatusToIndicator('AVAILABLE')).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.available)
    expect(mapAvailabilityStatusToIndicator('PREFERRED')).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.preferred)
    expect(mapAvailabilityStatusToIndicator('UNAVAILABLE')).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.unavailable)
  })

  it('resolves day indicators for available, preferred, and unavailable days', () => {
    let week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'tuesday', {
      status: 'PREFERRED',
    })
    week = setAvailabilityForDay(week, 'wednesday', { status: 'UNAVAILABLE' })

    const employeeAvailability = {
      hasSubmitted: true,
      week,
    }

    expect(resolveScheduleAvailabilityDayIndicator({
      dayOfWeek: 'monday',
      employeeAvailability,
    })).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.available)

    expect(resolveScheduleAvailabilityDayIndicator({
      dayOfWeek: 'tuesday',
      employeeAvailability,
    })).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.preferred)

    expect(resolveScheduleAvailabilityDayIndicator({
      dayOfWeek: 'wednesday',
      employeeAvailability,
    })).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.unavailable)
  })

  it('shows empty availability when an employee has never submitted', () => {
    expect(resolveScheduleAvailabilityDayIndicator({
      dayOfWeek: 'monday',
      employeeAvailability: { hasSubmitted: false, week: null },
    })).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.empty)
  })

  it('shows loading and error fallback indicators', () => {
    expect(resolveScheduleAvailabilityDayIndicator({
      dayOfWeek: 'monday',
      isLoading: true,
    })).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.loading)

    expect(resolveScheduleAvailabilityDayIndicator({
      dayOfWeek: 'monday',
      loadFailed: true,
    })).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.empty)
  })

  it('builds per-day indicators from schedule week days', () => {
    const week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'tuesday', {
      status: 'UNAVAILABLE',
    })

    const indicators = buildScheduleAvailabilityDayIndicators({
      weekDays: WEEK_DAYS,
      employeeAvailability: { hasSubmitted: true, week },
    })

    expect(indicators).toHaveLength(3)
    expect(indicators[0].indicator).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.available)
    expect(indicators[1].indicator).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.unavailable)
    expect(getAvailabilityDayOfWeekFromDateKey(WEEK_DAYS[0].key)).toBe('monday')
  })

  it('builds stable memoization keys for employee/week lookups', () => {
    const first = buildScheduleAvailabilityLookupKey('ws-1', '2026-07-13', ['b', 'a'])
    const second = buildScheduleAvailabilityLookupKey('ws-1', '2026-07-13', ['a', 'b'])

    expect(first).toBe(second)
    expect(first).toBe('ws-1|2026-07-13|a|b')
  })

  it('resolves text day markers for day off, preferred and available hours', () => {
    let week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'monday', {
      status: 'AVAILABLE', startTime: '09:00', endTime: '17:00',
    })
    week = setAvailabilityForDay(week, 'tuesday', { status: 'UNAVAILABLE' })
    week = setAvailabilityForDay(week, 'wednesday', {
      status: 'PREFERRED', startTime: '17:00', endTime: '23:00',
    })
    const employeeAvailability = { hasSubmitted: true, week }

    expect(formatScheduleDayMarkerLabel(resolveScheduleDayMarker({
      dateKey: '2026-07-13', employeeId: 'emp-1', employeeAvailability,
    }))).toBe('Available 09:00–17:00')
    expect(resolveScheduleDayMarker({
      dateKey: '2026-07-14', employeeId: 'emp-1', employeeAvailability,
    })).toEqual({ tone: 'unavailable', label: 'Day off', hoursLabel: '' })
    expect(formatScheduleDayMarkerLabel(resolveScheduleDayMarker({
      dateKey: '2026-07-15', employeeId: 'emp-1', employeeAvailability,
    }))).toBe('Preferred 17:00–23:00')
  })

  it('shows no marker for plain available days or unsubmitted weeks', () => {
    const employeeAvailability = { hasSubmitted: true, week: createEmptyAvailabilityWeek() }
    expect(resolveScheduleDayMarker({
      dateKey: '2026-07-13', employeeId: 'emp-1', employeeAvailability,
    })).toBeNull()
    expect(resolveScheduleDayMarker({
      dateKey: '2026-07-13', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: false, week: null },
    })).toBeNull()
  })

  it('approved leave wins over the availability declaration', () => {
    const week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'tuesday', {
      status: 'PREFERRED', startTime: '17:00', endTime: '23:00',
    })
    const approvedLeaveRecords = [{
      employeeId: 'emp-1', status: 'approved',
      startDate: '2026-07-14', endDate: '2026-07-15',
    }]

    expect(findApprovedLeaveForDate(approvedLeaveRecords, 'emp-1', '2026-07-14')).not.toBeNull()
    expect(findApprovedLeaveForDate(approvedLeaveRecords, 'emp-2', '2026-07-14')).toBeNull()
    expect(findApprovedLeaveForDate(
      [{ ...approvedLeaveRecords[0], status: 'pending' }], 'emp-1', '2026-07-14',
    )).toBeNull()

    expect(resolveScheduleDayMarker({
      dateKey: '2026-07-14', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: true, week },
      approvedLeaveRecords,
    })).toEqual({ tone: 'leave', label: 'Leave', hoursLabel: '' })

    const indicators = buildScheduleAvailabilityDayIndicators({
      weekDays: WEEK_DAYS,
      employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: true, week },
      approvedLeaveRecords,
    })
    expect(indicators[1].indicator).toEqual(SCHEDULE_AVAILABILITY_INDICATORS.leave)
    expect(indicators[1].marker.tone).toBe('leave')
    expect(indicators[2].marker.tone).toBe('leave')
  })

  it('warns when assigning on a declared day off', () => {
    const week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'tuesday', {
      status: 'UNAVAILABLE',
    })
    const employeeAvailability = { hasSubmitted: true, week }

    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-14', employeeId: 'emp-1', employeeAvailability,
    })).toEqual({ type: 'day-off', dateKey: '2026-07-14', employeeId: 'emp-1' })
    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-13', employeeId: 'emp-1', employeeAvailability,
    })).toBeNull()
  })

  it('warns on approved leave, and leave wins over a day-off declaration', () => {
    const week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'tuesday', {
      status: 'UNAVAILABLE',
    })
    const approvedLeaveRecords = [{
      employeeId: 'emp-1', status: 'approved',
      startDate: '2026-07-14', endDate: '2026-07-16',
    }]

    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-14', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: true, week },
      approvedLeaveRecords,
    })).toEqual({ type: 'leave', dateKey: '2026-07-14', employeeId: 'emp-1' })
    // Leave alone (no availability submitted) still warns.
    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-15', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: false, week: null },
      approvedLeaveRecords,
    })?.type).toBe('leave')
    // Another employee's leave does not warn.
    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-15', employeeId: 'emp-2',
      employeeAvailability: { hasSubmitted: false, week: null },
      approvedLeaveRecords,
    })).toBeNull()
  })

  it('does not warn for available, preferred, or unsubmitted weeks', () => {
    let week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'monday', {
      status: 'AVAILABLE', startTime: '09:00', endTime: '17:00',
    })
    week = setAvailabilityForDay(week, 'wednesday', { status: 'PREFERRED' })

    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-13', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: true, week },
    })).toBeNull()
    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-15', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: true, week },
    })).toBeNull()
    expect(resolveShiftDayOffConflict({
      dateKey: '2026-07-14', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: false, week: null },
    })).toBeNull()
    expect(resolveShiftDayOffConflict({
      dateKey: '', employeeId: 'emp-1',
      employeeAvailability: { hasSubmitted: true, week },
    })).toBeNull()
  })

  it('does not label an unsubmitted week as Available', () => {
    expect(formatScheduleAvailabilityChipLabel({ hasSubmitted: false, week: null })).toBe('No availability')

    const week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'monday', {
      status: 'UNAVAILABLE',
    })
    expect(formatScheduleAvailabilityChipLabel({ hasSubmitted: true, week })).toBe('Unavailable Monday')
  })
})

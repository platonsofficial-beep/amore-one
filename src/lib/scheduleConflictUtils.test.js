import { describe, expect, it } from 'vitest'
import {
  getShiftSchedulingConflictType,
  shiftAbsoluteInterval,
  shiftsOverlapAbsolute,
} from './scheduleConflictUtils'

const mon = '2026-12-21'
const tue = '2026-12-22'
const base = { employeeId: 'e1', role: 'Server', area: 'Floor' }

describe('overnight overlap (absolute intervals)', () => {
  it('flags Mon 18:00-02:00 against Tue 00:00-06:00', () => {
    const night = { ...base, id: 'a', date: mon, startTime: '18:00', endTime: '02:00' }
    const early = { ...base, id: 'b', date: tue, startTime: '00:00', endTime: '06:00' }
    expect(shiftsOverlapAbsolute(night, early)).toBe(true)
    expect(getShiftSchedulingConflictType(night, { dayShifts: [night, early] })).toBe('overlap')
    expect(getShiftSchedulingConflictType(early, { dayShifts: [night, early] })).toBe('overlap')
  })

  it('does not flag Mon 18:00-02:00 against Mon 01:00-05:00 (previous night)', () => {
    const night = { ...base, id: 'a', date: mon, startTime: '18:00', endTime: '02:00' }
    const earlySameDay = { ...base, id: 'b', date: mon, startTime: '01:00', endTime: '05:00' }
    expect(shiftsOverlapAbsolute(night, earlySameDay)).toBe(false)
    expect(getShiftSchedulingConflictType(night, { dayShifts: [night, earlySameDay] })).toBeNull()
  })

  it('touching endpoints do not overlap (02:00 end, 02:00 start next day)', () => {
    const night = { ...base, id: 'a', date: mon, startTime: '18:00', endTime: '02:00' }
    const after = { ...base, id: 'b', date: tue, startTime: '02:00', endTime: '06:00' }
    expect(shiftsOverlapAbsolute(night, after)).toBe(false)
  })

  it('same-day overlap still flags; different employee does not', () => {
    const a = { ...base, id: 'a', date: mon, startTime: '10:00', endTime: '18:00' }
    const b = { ...base, id: 'b', date: mon, startTime: '17:00', endTime: '23:00' }
    const other = { ...b, id: 'c', employeeId: 'e2' }
    expect(getShiftSchedulingConflictType(a, { dayShifts: [a, b] })).toBe('overlap')
    expect(getShiftSchedulingConflictType(a, { dayShifts: [a, other] })).toBeNull()
  })

  it('equal start/end is invalid, unassigned is invalid', () => {
    expect(shiftAbsoluteInterval({ date: mon, startTime: '10:00', endTime: '10:00' })).toBeNull()
    const unassigned = { ...base, id: 'u', employeeId: null, date: mon, startTime: '10:00', endTime: '18:00' }
    expect(getShiftSchedulingConflictType(unassigned, { dayShifts: [unassigned] })).toBe('invalid')
  })

  it('excludeShiftId ignores the shift being edited', () => {
    const a = { ...base, id: 'a', date: mon, startTime: '18:00', endTime: '02:00' }
    const edited = { ...base, id: 'a', date: mon, startTime: '19:00', endTime: '03:00' }
    expect(getShiftSchedulingConflictType(edited, { dayShifts: [a], excludeShiftId: 'a' })).toBeNull()
  })
})

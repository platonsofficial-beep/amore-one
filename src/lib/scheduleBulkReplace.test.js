import { describe, expect, it, vi } from 'vitest'
import { replaceShiftsCreateFirst, validateBulkShiftPayloads } from './scheduleBulkReplace'

const payload = (overrides = {}) => ({
  employee_id: 'e1',
  date: '2026-12-21',
  startTime: '10:00',
  endTime: '18:00',
  role: 'Server',
  area: 'Floor',
  ...overrides,
})

describe('validateBulkShiftPayloads', () => {
  it('accepts unassigned payloads (template load without employees)', () => {
    expect(() => validateBulkShiftPayloads(
      [payload({ employee_id: null })],
      { knownEmployeeIds: new Set(['e1']) },
    )).not.toThrow()
  })

  it('rejects an employee who no longer exists', () => {
    expect(() => validateBulkShiftPayloads(
      [payload({ employee_id: 'gone' })],
      { knownEmployeeIds: new Set(['e1']) },
    )).toThrow(/no longer exists/)
  })

  it('skips the employee check when the known set is not loaded', () => {
    expect(() => validateBulkShiftPayloads(
      [payload({ employee_id: 'gone' })],
      { knownEmployeeIds: new Set() },
    )).not.toThrow()
  })

  it('rejects missing or equal times', () => {
    expect(() => validateBulkShiftPayloads([payload({ endTime: '10:00' })])).toThrow(/invalid date or time/)
    expect(() => validateBulkShiftPayloads([payload({ startTime: '' })])).toThrow(/invalid date or time/)
  })

  it('rejects overlap with a staying shift, overnight aware', () => {
    const staying = [{ id: 's1', employeeId: 'e1', date: '2026-12-21', startTime: '18:00', endTime: '02:00' }]
    const earlyNextDay = payload({ date: '2026-12-22', startTime: '00:00', endTime: '06:00' })
    expect(() => validateBulkShiftPayloads([earlyNextDay], { stayingShifts: staying }))
      .toThrow(/overlaps an existing shift/)
    const earlySameDay = payload({ date: '2026-12-21', startTime: '01:00', endTime: '05:00' })
    expect(() => validateBulkShiftPayloads([earlySameDay], { stayingShifts: staying })).not.toThrow()
  })
})

describe('replaceShiftsCreateFirst', () => {
  it('creates everything before deleting anything', async () => {
    const order = []
    const createShift = vi.fn(async (p) => { order.push(`create:${p.date}`); return { id: `new-${order.length}` } })
    const deleteShift = vi.fn(async (id) => { order.push(`delete:${id}`) })

    const result = await replaceShiftsCreateFirst({
      payloads: [payload(), payload({ date: '2026-12-22' })],
      existingShifts: [{ id: 'old-1' }, { id: 'old-2' }],
      createShift,
      deleteShift,
    })

    expect(order).toEqual(['create:2026-12-21', 'create:2026-12-22', 'delete:old-1', 'delete:old-2'])
    expect(result.created).toHaveLength(2)
    expect(result.deletedCount).toBe(2)
  })

  it('rolls back created shifts and keeps the old week when a create fails midway', async () => {
    const deleted = []
    let calls = 0
    const createShift = vi.fn(async () => {
      calls += 1
      if (calls === 3) throw new Error('network down')
      return { id: `new-${calls}` }
    })
    const deleteShift = vi.fn(async (id) => { deleted.push(id) })

    await expect(replaceShiftsCreateFirst({
      payloads: [payload(), payload(), payload()],
      existingShifts: [{ id: 'old-1' }],
      createShift,
      deleteShift,
    })).rejects.toThrow('network down')

    // Only the two created shifts were rolled back; old-1 was never touched.
    expect(deleted.sort()).toEqual(['new-1', 'new-2'])
  })

  it('validation failure touches nothing', async () => {
    const createShift = vi.fn()
    const deleteShift = vi.fn()
    await expect(replaceShiftsCreateFirst({
      payloads: [payload({ employee_id: 'gone' })],
      existingShifts: [{ id: 'old-1' }],
      createShift,
      deleteShift,
      validate: () => validateBulkShiftPayloads(
        [payload({ employee_id: 'gone' })],
        { knownEmployeeIds: new Set(['e1']) },
      ),
    })).rejects.toThrow(/no longer exists/)
    expect(createShift).not.toHaveBeenCalled()
    expect(deleteShift).not.toHaveBeenCalled()
  })

  it('keeps created shifts when deleting the old week fails', async () => {
    const createShift = vi.fn(async () => ({ id: 'new-1' }))
    const deleteShift = vi.fn(async () => { throw new Error('delete failed') })
    await expect(replaceShiftsCreateFirst({
      payloads: [payload()],
      existingShifts: [{ id: 'old-1' }],
      createShift,
      deleteShift,
    })).rejects.toThrow('delete failed')
    // deleteShift was only called for the old shift, never to roll back new-1.
    expect(deleteShift).toHaveBeenCalledTimes(1)
    expect(deleteShift).toHaveBeenCalledWith('old-1')
  })
})

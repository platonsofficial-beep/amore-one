import { t } from '../i18n/i18n'
import { shiftsOverlapAbsolute } from './scheduleConflictUtils'
import { normalizeTimeValue } from './timeFormatUtils'

function payloadEmployeeId(payload) {
  return `${payload?.employee_id ?? payload?.employeeId ?? ''}`.trim()
}

function payloadDate(payload) {
  return `${payload?.date ?? payload?.shift_date ?? ''}`.slice(0, 10)
}

/**
 * Checks that must pass BEFORE any shift is created or deleted, so a bad
 * bulk operation (copy week, load template, auto-fill, copy historical
 * week) fails with the existing week untouched:
 * - every payload has a date and distinct start/end times
 * - an employee named on a payload still exists (when the known set is
 *   loaded; an empty set means "not loaded", so the check is skipped
 *   and create-first rollback remains the safety net)
 * - optionally, no payload overlaps an existing shift of the same
 *   employee that is staying (auto-fill without replace). Overlaps
 *   inside the payload set itself are left alone: copying a week must
 *   reproduce it as the manager confirmed it.
 */
export function validateBulkShiftPayloads(payloads = [], {
  knownEmployeeIds = null,
  stayingShifts = [],
} = {}) {
  const known = knownEmployeeIds instanceof Set && knownEmployeeIds.size > 0
    ? knownEmployeeIds
    : null

  for (const payload of payloads ?? []) {
    const startTime = normalizeTimeValue(payload?.startTime ?? payload?.start_time)
    const endTime = normalizeTimeValue(payload?.endTime ?? payload?.end_time)
    if (!payloadDate(payload) || !startTime || !endTime || startTime === endTime) {
      throw new Error(t('A shift in this operation has a missing or invalid date or time. Nothing was changed.'))
    }
    const employeeId = payloadEmployeeId(payload)
    if (employeeId && known && !known.has(employeeId)) {
      throw new Error(t('A shift in this operation belongs to an employee who no longer exists. Nothing was changed.'))
    }
  }

  if ((stayingShifts ?? []).length > 0) {
    for (const payload of payloads ?? []) {
      const employeeId = payloadEmployeeId(payload)
      if (!employeeId) continue
      const clash = stayingShifts.find((shift) => (
        `${shift?.employeeId ?? shift?.employee_id ?? ''}`.trim() === employeeId
        && shiftsOverlapAbsolute(payload, shift)
      ))
      if (clash) {
        throw new Error(t('A shift in this operation overlaps an existing shift of the same employee. Nothing was changed.'))
      }
    }
  }
}

/**
 * Create-first replacement, the pattern copy-day already used, shared by
 * every bulk schedule operation:
 * 1. validate (optional) before touching anything
 * 2. create every new shift; on failure delete the ones already created
 *    and rethrow, leaving the existing week exactly as it was
 * 3. only then delete the shifts being replaced. If a delete fails, the
 *    new shifts stay (the week content is the new one, possibly with a
 *    few duplicates) and the error tells the caller to refresh.
 */
export async function replaceShiftsCreateFirst({
  payloads = [],
  existingShifts = [],
  createShift,
  deleteShift,
  validate = null,
} = {}) {
  validate?.()

  const created = []
  try {
    for (const payload of payloads ?? []) {
      created.push(await createShift(payload))
    }
  } catch (error) {
    const rolledBack = await Promise.all(created.map((shift) => (
      deleteShift(shift.id).then(() => true).catch(() => false)
    )))
    if (error && typeof error === 'object') {
      error.bulkRollbackIncomplete = rolledBack.some((ok) => !ok)
    }
    throw error
  }

  const replacedIds = [...new Set(
    (existingShifts ?? []).map((shift) => shift?.id).filter((id) => id !== null && id !== undefined && `${id}`.trim()),
  )]
  for (const id of replacedIds) {
    await deleteShift(id)
  }

  return { created, deletedCount: replacedIds.length }
}

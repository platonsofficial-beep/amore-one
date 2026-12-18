import { supabase } from '../lib/supabaseClient'
import { normalizeShiftTemplateId } from '../lib/shiftIntegrity'
import { collectPublishBlockingShifts, formatPublishBlockingMessage } from '../lib/scheduleUnassigned'
import { mapPublishedShift, normalizeShiftForComparison } from './publishedShiftService'
import { filterRemovedEmployeeShifts, isRemovedEmployeeShift } from '../lib/removedEmployeeShifts'
import { getShifts } from './scheduleService'

function mapPublication(record) {
  return {
    id: record.id,
    weekStartDate: `${record.week_start_date}`.slice(0, 10),
    status: record.status,
    publishedAt: record.published_at ?? null,
    unpublishedAt: record.unpublished_at ?? null,
    publishedBy: record.published_by ?? null,
    createdAt: record.created_at ?? null,
    revision: Number(record.revision ?? 0),
  }
}

function mapSnapshot(data) {
  if (!data?.publication || !Array.isArray(data.published_shifts)) {
    throw new Error('The published schedule could not be verified. Refresh before trying again.')
  }
  return { publication: mapPublication(data.publication), publishedShifts: filterRemovedEmployeeShifts(data.published_shifts.map(mapPublishedShift)) }
}

function publicationError(error) {
  const message = `${error?.message ?? ''}`
  if (message.includes('stale_revision') || message.includes('draft_changed')) {
    return new Error('The schedule changed since you opened it. Refresh the week and review it before publishing again.')
  }
  if (message.includes('single_workspace_required')) {
    return new Error('Publishing requires a single-venue database. Multi-workspace scheduling must be migrated first.')
  }
  if (message.includes('invalid_assignment')) {
    return new Error('Every shift needs a valid employee and distinct start and end times. A template, when set, must match an active template. Custom shifts stay blocked until the publication database update is applied.')
  }
  if (message.includes('forbidden')) return new Error('You do not have permission to access or publish this schedule.')
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    return new Error('Schedule publishing is not ready. Apply the schedule publication database update.')
  }
  return new Error(message || 'Unable to update the schedule. Retry the same action or refresh to check its status.')
}

function requireContext(workspaceId, weekStartDate) {
  if (!`${workspaceId ?? ''}`.trim()) throw new Error('Workspace is required.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate ?? '')) throw new Error('A valid week start date is required.')
}

function unpublishedWeekSnapshot(weekStartDate) {
  return {
    publication: {
      id: null,
      weekStartDate,
      status: 'draft',
      publishedAt: null,
      unpublishedAt: null,
      publishedBy: null,
      createdAt: null,
      revision: 0,
    },
    publishedShifts: [],
  }
}

/** The snapshot RPC refuses to run once a second venue exists, and a missing
 * publication is not a failed Today load. Both mean "nothing is published". */
export function isUnpublishedScheduleRead(error) {
  const message = `${error?.message ?? ''}`
  return message.includes('single_workspace')
    || message.includes('single-venue')
    || message.includes('could not be verified')
}

export async function getWeekSchedulePublicationState(weekStartDate, workspaceId) {
  requireContext(workspaceId, weekStartDate)
  const { data, error } = await supabase.rpc('get_week_schedule_snapshot', {
    p_workspace_id: workspaceId, p_week_start_date: weekStartDate,
  })
  if (error) {
    const wrapped = publicationError(error)
    if (isUnpublishedScheduleRead(error) || isUnpublishedScheduleRead(wrapped)) {
      return unpublishedWeekSnapshot(weekStartDate)
    }
    throw wrapped
  }
  try {
    return mapSnapshot(data)
  } catch (mapError) {
    if (isUnpublishedScheduleRead(mapError)) return unpublishedWeekSnapshot(weekStartDate)
    throw mapError
  }
}

export function serializePublicationDraftShift(shift) {
  const value = normalizeShiftForComparison(shift)
  return {
    id: shift.id,
    employee_id: value.employeeId,
    shift_template_id: normalizeShiftTemplateId(value.shiftTemplateId),
    shift_date: value.date, start_time: value.startTime, end_time: value.endTime,
    role: value.role, area: value.area, status: value.status, notes: value.notes,
  }
}

async function setPublication({ workspaceId, weekStartDate, expectedRevision, requestId, status, shifts = [] }) {
  requireContext(workspaceId, weekStartDate)
  if (!requestId || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new Error('Refresh the schedule before publishing.')
  }
  const { data, error } = await supabase.rpc('set_week_schedule_publication', {
    p_workspace_id: workspaceId, p_week_start_date: weekStartDate, p_status: status,
    p_expected_revision: expectedRevision, p_request_id: requestId, p_draft_shifts: shifts,
  })
  if (error) throw publicationError(error)
  return mapSnapshot(data)
}

export async function publishWeekSchedule({ workspaceId, weekStartDate, draftShifts = [], knownTemplateIds = null, expectedRevision, requestId }) {
  requireContext(workspaceId, weekStartDate)
  const weekEnd = new Date(`${weekStartDate}T00:00:00Z`)
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7)
  const endKey = weekEnd.toISOString().slice(0, 10)
  const weekShifts = draftShifts.filter((shift) => {
    const date = `${shift.date ?? shift.shift_date ?? ''}`.slice(0, 10)
    return date >= weekStartDate && date < endKey
  })
  // Client-side pre-check naming the offending shifts (day/time), so an
  // unassigned shift never turns into a generic server rejection.
  const blocking = collectPublishBlockingShifts(weekShifts, { knownTemplateIds })
  if (blocking.length > 0) {
    throw new Error(formatPublishBlockingMessage(blocking))
  }
  // The server checks the sent draft against every draft row of the week.
  // Shifts hidden for removed (disabled) people are still draft rows, so
  // send them along unchanged; they stay hidden in every view.
  const lastDay = new Date(`${endKey}T00:00:00Z`)
  lastDay.setUTCDate(lastDay.getUTCDate() - 1)
  const rawWeek = await getShifts(workspaceId, {
    startDate: weekStartDate,
    endDate: lastDay.toISOString().slice(0, 10),
    includeRemoved: true,
  })
  // The re-read week is the server's truth: a blocking shift that is not
  // in the caller's draft (stale view) must also be named, not sent.
  const rawBlocking = collectPublishBlockingShifts(
    rawWeek.filter((shift) => !isRemovedEmployeeShift(shift)),
    { knownTemplateIds },
  )
  if (rawBlocking.length > 0) {
    throw new Error(formatPublishBlockingMessage(rawBlocking))
  }
  const visibleIds = new Set(weekShifts.map((shift) => `${shift.id}`))
  const hiddenShifts = rawWeek.filter((shift) => !visibleIds.has(`${shift.id}`) && isRemovedEmployeeShift(shift))
  const payloadShifts = [...weekShifts, ...hiddenShifts]
  return setPublication({ workspaceId, weekStartDate, expectedRevision, requestId,
    status: 'published', shifts: payloadShifts.map(serializePublicationDraftShift).sort((a, b) => a.id.localeCompare(b.id)) })
}

export async function unpublishWeekSchedule({ workspaceId, weekStartDate, expectedRevision, requestId }) {
  return setPublication({ workspaceId, weekStartDate, expectedRevision, requestId, status: 'draft' })
}

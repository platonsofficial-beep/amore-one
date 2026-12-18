import { supabase } from '../lib/supabaseClient'
import {
  DEFAULT_LATE_GRACE_MINUTES,
  DEFAULT_RADIUS_M,
  addDaysToDateKey,
  venueLocationIsSet,
  weekDateKeys,
} from '../lib/attendance'
import { getWeekStartDate } from '../lib/weekUtils'
import { getWeekSchedulePublicationState } from './schedulePublicationService'

const SETTINGS_TABLE = 'workspace_attendance_settings'
const ENTRIES_TABLE = 'attendance_entries'
const BREAKS_TABLE = 'attendance_breaks'
const EXCEPTIONS_TABLE = 'attendance_exceptions'
const AUDIT_TABLE = 'attendance_audit'

function requireWorkspaceId(workspaceId) {
  const normalized = `${workspaceId ?? ''}`.trim()
  if (!normalized) throw new Error('Workspace is required.')
  return normalized
}

function requireClient() {
  if (!supabase) throw new Error('Needs internet connection.')
  return supabase
}

function unwrap(result) {
  if (result?.error) {
    const error = new Error(result.error.message || 'Time clock request failed.')
    error.code = result.error.code
    throw error
  }
  return result?.data
}

export async function loadAttendanceSettings(workspaceId) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  return unwrap(await client
    .from(SETTINGS_TABLE)
    .select('workspace_id, venue_lat, venue_lng, radius_m, late_grace_minutes, require_location, timezone, updated_at')
    .eq('workspace_id', id)
    .maybeSingle())
}

const ENTRY_COLUMNS = 'id, workspace_id, member_id, employee_id, shift_id, work_date, clock_in_at, clock_out_at, in_distance_m, in_accuracy_m, in_inside, out_distance_m, out_accuracy_m, out_inside, scheduled_start_at, late_minutes, is_late, status, auto_closed, created_at, member:workspace_members!attendance_entries_member_id_fkey(display_name)'
const ENTRY_REVIEW_COLUMNS = `${ENTRY_COLUMNS}, review_status, is_unscheduled, reviewed_by, reviewed_at, review_note`

async function selectEntries(workspaceId, { fromDate = '', toDate = '', memberId = '' } = {}, columns) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  let query = client.from(ENTRIES_TABLE).select(columns).eq('workspace_id', id)
  if (fromDate && toDate) {
    query = query.or(`clock_out_at.is.null,and(work_date.gte.${fromDate},work_date.lte.${toDate})`)
  } else if (fromDate) {
    query = query.gte('work_date', fromDate)
  }
  if (`${memberId ?? ''}`.trim()) query = query.eq('member_id', `${memberId}`.trim())
  return unwrap(await query.order('clock_in_at', { ascending: false })) ?? []
}

export async function loadAttendanceEntries(workspaceId, options = {}) {
  try {
    return await selectEntries(workspaceId, options, ENTRY_REVIEW_COLUMNS)
  } catch (error) {
    if (!isMissingReviewColumn(error)) throw error
    return selectEntries(workspaceId, options, ENTRY_COLUMNS)
  }
}

export async function loadAttendanceBreaks(entryIds) {
  const ids = [...new Set((entryIds ?? []).map((id) => `${id ?? ''}`.trim()).filter(Boolean))]
  if (ids.length === 0) return []
  const client = requireClient()
  return unwrap(await client
    .from(BREAKS_TABLE)
    .select('id, entry_id, workspace_id, start_at, end_at')
    .in('entry_id', ids)) ?? []
}

export async function loadAttendanceExceptions(workspaceId, { status = 'pending', memberId = '' } = {}) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  let query = client
    .from(EXCEPTIONS_TABLE)
    .select('id, workspace_id, entry_id, member_id, kind, distance_m, accuracy_m, proposed_clock_in_at, proposed_clock_out_at, reason, status, decided_by, decided_at, decision_note, created_at')
    .eq('workspace_id', id)
  if (status) query = query.eq('status', status)
  if (`${memberId ?? ''}`.trim()) query = query.eq('member_id', `${memberId}`.trim())
  const exceptions = unwrap(await query.order('created_at', { ascending: true })) ?? []
  if (exceptions.length === 0) return exceptions

  // Requests used to show as anonymous "Team member": the exception row has
  // no name, so resolve member display names (and the linked employee)
  // in one extra read instead of guessing a foreign-key join name.
  const memberIds = [...new Set(exceptions.map((row) => `${row.member_id ?? ''}`).filter(Boolean))]
  let membersById = new Map()
  if (memberIds.length > 0) {
    const { data: members } = await client
      .from('workspace_members')
      .select('id, display_name, employee_id')
      .eq('workspace_id', id)
      .in('id', memberIds)
    membersById = new Map((members ?? []).map((member) => [`${member.id}`, member]))
  }
  return exceptions.map((row) => {
    const member = membersById.get(`${row.member_id ?? ''}`)
    return {
      ...row,
      employee_id: row.employee_id ?? member?.employee_id ?? null,
      member: member ? { display_name: member.display_name ?? '' } : row.member ?? null,
    }
  })
}

export async function loadAttendanceAudit(entryId) {
  const id = `${entryId ?? ''}`.trim()
  if (!id) return []
  const client = requireClient()
  return unwrap(await client
    .from(AUDIT_TABLE)
    .select('id, workspace_id, entry_id, changed_by, changed_at, field, old_value, new_value, note')
    .eq('entry_id', id)
    .order('changed_at', { ascending: false })) ?? []
}

/**
 * Scheduled shifts for attendance come from the PUBLISHED schedule only.
 * Draft shifts (the editable `shifts` table) must not mark anyone late or
 * no-show before the manager publishes the week.
 */
export async function loadAttendanceShifts(workspaceId, fromDate, toDate) {
  const id = requireWorkspaceId(workspaceId)
  const from = `${fromDate ?? ''}`.slice(0, 10)
  const to = `${toDate ?? ''}`.slice(0, 10)
  if (!from || !to) return []

  const weekStarts = []
  let cursor = getWeekStartDate(from)
  while (cursor <= to) {
    weekStarts.push(cursor)
    cursor = addDaysToDateKey(cursor, 7)
  }

  const snapshots = await Promise.all(
    weekStarts.map((weekStart) => getWeekSchedulePublicationState(weekStart, id)
      .catch(() => ({ publication: null, publishedShifts: [] }))),
  )

  return snapshots.flatMap((snapshot) => {
    if (snapshot?.publication?.status !== 'published') return []
    return (snapshot.publishedShifts ?? [])
      .map((shift) => ({
        id: shift.id,
        workspace_id: id,
        employee_id: shift.employeeId ?? shift.employee_id ?? null,
        role: shift.role ?? '',
        area: shift.area ?? '',
        shift_date: `${shift.date ?? shift.shift_date ?? ''}`.slice(0, 10),
        start_time: shift.startTime ?? shift.start_time ?? '',
        end_time: shift.endTime ?? shift.end_time ?? '',
        status: shift.status ?? 'Scheduled',
      }))
      .filter((shift) => shift.shift_date >= from && shift.shift_date <= to)
  })
}

export function attendanceRange(now = new Date(), timeZone = '') {
  const { weekStart, dates } = weekDateKeys(now, timeZone)
  const fromDate = addDaysToDateKey(weekStart, -1)
  const toDate = dates[dates.length - 1]
  return { weekStart, dates, fromDate, toDate }
}

export async function clockIn({ workspaceId, lat = null, lng = null, accuracy = null, note = null }) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  return unwrap(await client.rpc('attendance_clock_in', {
    p_workspace_id: id,
    p_lat: lat,
    p_lng: lng,
    p_accuracy: accuracy,
    p_note: note,
  }))
}

export async function clockOut({ workspaceId, lat = null, lng = null, accuracy = null, note = null }) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  return unwrap(await client.rpc('attendance_clock_out', {
    p_workspace_id: id,
    p_lat: lat,
    p_lng: lng,
    p_accuracy: accuracy,
    p_note: note,
  }))
}

export async function startBreak(workspaceId) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  return unwrap(await client.rpc('attendance_break_start', { p_workspace_id: id }))
}

export async function endBreak(workspaceId) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  return unwrap(await client.rpc('attendance_break_end', { p_workspace_id: id }))
}

export async function requestEdit({ entryId, clockInAt, clockOutAt, reason }) {
  const client = requireClient()
  const id = `${entryId ?? ''}`.trim()
  if (!id) throw new Error('A time entry is required.')
  return unwrap(await client.rpc('attendance_request_edit', {
    p_entry_id: id,
    p_clock_in_at: clockInAt,
    p_clock_out_at: clockOutAt,
    p_reason: reason,
  }))
}

export async function decideException({ exceptionId, approve, note = null }) {
  const client = requireClient()
  const id = `${exceptionId ?? ''}`.trim()
  if (!id) throw new Error('A request is required.')
  return unwrap(await client.rpc('attendance_decide_exception', {
    p_exception_id: id,
    p_approve: Boolean(approve),
    p_note: note,
  }))
}

export async function editEntry({ entryId, clockInAt, clockOutAt, note }) {
  const client = requireClient()
  const id = `${entryId ?? ''}`.trim()
  if (!id) throw new Error('A time entry is required.')
  return unwrap(await client.rpc('attendance_edit_entry', {
    p_entry_id: id,
    p_clock_in_at: clockInAt,
    p_clock_out_at: clockOutAt,
    p_note: note,
  }))
}

/** Copy a saved business-profile pin into the clock geofence when that row is still empty. */
export async function syncProfileLocationToClock({
  workspaceId,
  lat = null,
  lng = null,
  timezone = null,
} = {}) {
  if (!venueLocationIsSet({ venue_lat: lat, venue_lng: lng })) return false
  const current = await loadAttendanceSettings(workspaceId).catch(() => null)
  if (
    venueLocationIsSet(current)
    && Number(current.venue_lat) === Number(lat)
    && Number(current.venue_lng) === Number(lng)
  ) {
    return false
  }
  await setAttendanceSettings({
    workspaceId,
    lat: Number(lat),
    lng: Number(lng),
    radiusM: current?.radius_m ?? DEFAULT_RADIUS_M,
    lateGraceMinutes: current?.late_grace_minutes ?? DEFAULT_LATE_GRACE_MINUTES,
    requireLocation: current ? current.require_location !== false : true,
    timezone: timezone || current?.timezone || null,
  })
  return true
}

function isMissingReviewColumn(error) {
  const message = `${error?.message ?? ''}`.toLowerCase()
  return message.includes('review_status') || message.includes('is_unscheduled') || message.includes('reviewed_at')
}

export async function reviewEntry({ entryId, approve, note = '' }) {
  const client = requireClient()
  const id = `${entryId ?? ''}`.trim()
  if (!id) throw new Error('A time entry is required.')
  return unwrap(await client.rpc('attendance_review_entry', {
    p_entry: id,
    p_approve: Boolean(approve),
    p_note: note || null,
  }))
}

export async function reviewBulkApprove({ workspaceId, entryIds = [], includeUnscheduled = false }) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  return unwrap(await client.rpc('attendance_review_bulk_approve', {
    p_workspace_id: id,
    p_entry_ids: entryIds,
    p_include_unscheduled: Boolean(includeUnscheduled),
  }))
}

export async function reviewReopen({ entryId, note }) {
  const client = requireClient()
  const id = `${entryId ?? ''}`.trim()
  if (!id) throw new Error('A time entry is required.')
  return unwrap(await client.rpc('attendance_review_reopen', {
    p_entry: id,
    p_note: note || null,
  }))
}

export { isMissingReviewColumn }

export async function setAttendanceSettings({
  workspaceId,
  lat = null,
  lng = null,
  radiusM = 50,
  lateGraceMinutes = 10,
  requireLocation = true,
  timezone = null,
}) {
  const client = requireClient()
  const id = requireWorkspaceId(workspaceId)
  return unwrap(await client.rpc('attendance_set_settings', {
    p_workspace_id: id,
    p_lat: lat,
    p_lng: lng,
    p_radius_m: radiusM,
    p_late_grace_minutes: lateGraceMinutes,
    p_require_location: requireLocation,
    p_timezone: timezone,
  }))
}

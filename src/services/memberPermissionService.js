import {
  buildEmployeePendingPermissionUpsertRows,
  buildMemberPermissionUpsertRows,
} from '../lib/memberAccess'
import { supabase } from '../lib/supabaseClient'

const TABLE = 'workspace_member_permissions'
const PENDING_TABLE = 'employee_pending_permissions'

function assertClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }
}

async function fetchPermissionRows(table, workspaceId, ownerColumn, ownerId) {
  assertClient()
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedOwnerId = `${ownerId ?? ''}`.trim()
  if (!normalizedWorkspaceId || !normalizedOwnerId) return []

  const { data, error } = await supabase
    .from(table)
    .select('module, level')
    .eq('workspace_id', normalizedWorkspaceId)
    .eq(ownerColumn, normalizedOwnerId)

  if (error) {
    throw new Error(error.message || 'Unable to load access right now.')
  }

  return Array.isArray(data) ? data : []
}

export async function fetchMemberPermissionRows(workspaceId, memberId) {
  return fetchPermissionRows(TABLE, workspaceId, 'member_id', memberId)
}

export async function fetchEmployeePendingPermissionRows(workspaceId, employeeId) {
  return fetchPermissionRows(PENDING_TABLE, workspaceId, 'employee_id', employeeId)
}

export async function saveMemberPermissionLevels({
  workspaceId,
  memberId,
  levels,
  updatedBy = null,
  updatedAt = new Date().toISOString(),
} = {}) {
  assertClient()
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedMemberId = `${memberId ?? ''}`.trim()
  if (!normalizedWorkspaceId || !normalizedMemberId) {
    throw new Error('A workspace member is required.')
  }

  const rows = buildMemberPermissionUpsertRows({
    workspaceId: normalizedWorkspaceId,
    memberId: normalizedMemberId,
    levels,
    updatedBy,
    updatedAt,
  })

  const { error } = await supabase
    .from(TABLE)
    .upsert(rows, { onConflict: 'workspace_id,member_id,module' })

  if (error) {
    throw new Error(error.message || 'Unable to save access right now.')
  }

  return rows
}

// Access chosen before the person has a ONE account. Stored against the
// employee; a database trigger copies it onto the membership the moment an
// invite is accepted (or the employee is linked another way).
export async function saveEmployeePendingPermissionLevels({
  workspaceId,
  employeeId,
  levels,
  updatedBy = null,
  updatedAt = new Date().toISOString(),
} = {}) {
  assertClient()
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedEmployeeId = `${employeeId ?? ''}`.trim()
  if (!normalizedWorkspaceId || !normalizedEmployeeId) {
    throw new Error('An employee is required.')
  }

  const rows = buildEmployeePendingPermissionUpsertRows({
    workspaceId: normalizedWorkspaceId,
    employeeId: normalizedEmployeeId,
    levels,
    updatedBy,
    updatedAt,
  })

  const { error } = await supabase
    .from(PENDING_TABLE)
    .upsert(rows, { onConflict: 'workspace_id,employee_id,module' })

  if (error) {
    throw new Error(error.message || 'Unable to save access right now.')
  }

  return rows
}

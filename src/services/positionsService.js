import { supabase } from '../lib/supabaseClient'
import { t } from '../i18n/i18n'

const POSITIONS_TABLE = 'positions'

function isTableUnavailableError(error) {
  const message = error?.message?.toLowerCase() ?? ''
  return message.includes('does not exist') || message.includes('relation') || message.includes('could not find the table')
}

function requireWorkspaceId(workspaceId) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  if (!normalizedWorkspaceId) {
    throw new Error('Workspace is required for positions.')
  }
  return normalizedWorkspaceId
}

function mapPosition(record) {
  return {
    id: record.id,
    workspaceId: record.workspace_id ?? record.workspaceId ?? '',
    name: record.name ?? record.position_name ?? '',
    department: record.department ?? 'Other',
    sortOrder: record.sort_order ?? record.sortOrder ?? 0,
  }
}

/** Trim + collapse inner whitespace so "Bar  Tender " and "Bar Tender" are one position. */
export function normalizePositionLabel(value) {
  return `${value ?? ''}`.trim().replace(/\s+/g, ' ')
}

function positionIdentityKey(name, department) {
  return `${normalizePositionLabel(name).toLowerCase()}::${normalizePositionLabel(department || 'Other').toLowerCase()}`
}

export function findDuplicatePosition(positions = [], candidate, { excludeId = null } = {}) {
  const key = positionIdentityKey(
    candidate?.name ?? candidate?.position_name,
    candidate?.department,
  )
  if (!normalizePositionLabel(candidate?.name ?? candidate?.position_name)) return null
  return (positions ?? []).find((position) => (
    String(position?.id ?? '') !== String(excludeId ?? '')
    && positionIdentityKey(position?.name, position?.department) === key
  )) ?? null
}

function duplicatePositionError() {
  return new Error(t('A position with this name already exists in this department.'))
}

function mapPositionWriteError(error, fallbackMessage) {
  const code = `${error?.code ?? ''}`
  const message = `${error?.message ?? ''}`
  if (code === '23505' || message.toLowerCase().includes('duplicate')) {
    return duplicatePositionError()
  }
  return new Error(message || fallbackMessage)
}

function serializePosition(position, workspaceId) {
  return {
    workspace_id: workspaceId,
    name: normalizePositionLabel(position.name ?? position.position_name ?? ''),
    department: normalizePositionLabel(position.department ?? 'Other') || 'Other',
    sort_order: position.sortOrder ?? position.sort_order ?? 0,
  }
}

export async function getPositions(workspaceId) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)

  const { data, error } = await supabase
    .from(POSITIONS_TABLE)
    .select('*')
    .eq('workspace_id', normalizedWorkspaceId)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })

  if (error) {
    console.warn('[positionsService] getPositions error:', error)

    if (isTableUnavailableError(error)) {
      return []
    }

    return []
  }

  return (data ?? [])
    .map(mapPosition)
    .sort((a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name))
}

export async function createPosition(workspaceId, position) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)
  const serialized = serializePosition(position, normalizedWorkspaceId)
  if (!serialized.name) throw new Error('Position name is required.')

  // Same identity the DB unique index enforces (workspace + name + department),
  // checked first so the manager gets a clear message, not a raw DB error.
  const existing = await getPositions(normalizedWorkspaceId)
  if (findDuplicatePosition(existing, serialized)) throw duplicatePositionError()

  const { data, error } = await supabase
    .from(POSITIONS_TABLE)
    .insert([serialized])
    .select('*')
    .single()

  if (error) {
    console.error('[positionsService] createPosition error:', error)
    throw mapPositionWriteError(error, 'Unable to create position right now.')
  }

  return mapPosition(data)
}

export async function updatePosition(workspaceId, id, position) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)
  const serialized = serializePosition(position, normalizedWorkspaceId)
  if (!serialized.name) throw new Error('Position name is required.')

  const existing = await getPositions(normalizedWorkspaceId)
  if (findDuplicatePosition(existing, serialized, { excludeId: id })) {
    throw duplicatePositionError()
  }

  const { data, error } = await supabase
    .from(POSITIONS_TABLE)
    .update(serialized)
    .eq('id', id)
    .eq('workspace_id', normalizedWorkspaceId)
    .select('*')
    .single()

  if (error) {
    console.error('[positionsService] updatePosition error:', error)
    throw mapPositionWriteError(error, 'Unable to update position right now.')
  }

  return mapPosition(data)
}

export async function deletePosition(workspaceId, id) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)

  const { error } = await supabase
    .from(POSITIONS_TABLE)
    .delete()
    .eq('id', id)
    .eq('workspace_id', normalizedWorkspaceId)

  if (error) {
    console.error('[positionsService] deletePosition error:', error)
    throw new Error(error.message || 'Unable to delete position right now.')
  }
}

export async function reorderPositions(workspaceId, orderedPositions) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)
  const updates = orderedPositions.map((position, index) => ({
    id: position.id,
    sort_order: index + 1,
  }))

  for (const item of updates) {
    const { error } = await supabase
      .from(POSITIONS_TABLE)
      .update({ sort_order: item.sort_order })
      .eq('id', item.id)
      .eq('workspace_id', normalizedWorkspaceId)

    if (error) {
      console.error('[positionsService] reorderPositions error:', error)
      throw new Error(error.message || 'Unable to reorder positions right now.')
    }
  }
}

export async function ensurePositionByName(workspaceId, name, department = 'Other', sortOrder = 0) {
  const trimmedName = `${name ?? ''}`.trim()
  if (!trimmedName) {
    throw new Error('Position name is required.')
  }

  const catalog = await getPositions(workspaceId)
  // Identity is name + department everywhere: a Bar "Runner" must not
  // silently stand in for a Kitchen "Runner".
  const existing = findDuplicatePosition(catalog, { name: trimmedName, department })

  if (existing) {
    return existing
  }

  return createPosition(workspaceId, {
    name: trimmedName,
    department,
    sortOrder,
  })
}

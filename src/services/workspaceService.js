import { supabase } from '../lib/supabaseClient'
import { localizedPlanCapMessage } from '../lib/localizedErrorMessage'

const WORKSPACES_TABLE = 'workspaces'

const WORKSPACE_SELECT_COLUMNS = [
  'id',
  'name',
  'slug',
  'created_at',
  'updated_at',
  'closed_at',
  'purge_after',
].join(', ')

function isTableUnavailableError(error) {
  const message = error?.message?.toLowerCase() ?? ''
  return message.includes('does not exist')
    || message.includes('relation')
    || message.includes('could not find the table')
}

export function mapWorkspace(record) {
  if (!record) return null

  const id = record.id ?? record.workspace_id ?? record.workspaceId ?? null
  const name = `${record.name ?? ''}`.trim()
  const slug = `${record.slug ?? ''}`.trim()

  if (!id && !name) return null

  return {
    id,
    name,
    slug,
    createdAt: record.created_at ?? record.createdAt ?? null,
    updatedAt: record.updated_at ?? record.updatedAt ?? null,
    closedAt: record.closed_at ?? record.closedAt ?? null,
    purgeAfter: record.purge_after ?? record.purgeAfter ?? null,
  }
}

export function isCompleteWorkspace(workspace) {
  return Boolean(
    workspace
    && `${workspace.id ?? ''}`.trim()
    && `${workspace.name ?? ''}`.trim(),
  )
}

export function resolveActiveWorkspaceId({ workspace = null, membership = null } = {}) {
  const workspaceId = `${workspace?.id ?? ''}`.trim()
  if (workspaceId) return workspaceId

  return `${membership?.workspaceId ?? membership?.workspace_id ?? ''}`.trim()
}

export function normalizeAuthWorkspace({
  membership = null,
  joinedWorkspace = null,
  fetchedWorkspace = null,
} = {}) {
  const membershipWorkspaceId = `${membership?.workspaceId ?? membership?.workspace_id ?? ''}`.trim()
  const candidates = [joinedWorkspace, fetchedWorkspace]

  for (const candidate of candidates) {
    const normalized = mapWorkspace(
      Array.isArray(candidate) ? candidate[0] : candidate,
    )

    if (isCompleteWorkspace(normalized)) {
      return normalized
    }

    if (normalized?.id && membershipWorkspaceId && normalized.id === membershipWorkspaceId && normalized.name) {
      return normalized
    }
  }

  for (const candidate of candidates) {
    const normalized = mapWorkspace(
      Array.isArray(candidate) ? candidate[0] : candidate,
    )

    if (normalized?.id) {
      return {
        ...normalized,
        id: normalized.id || membershipWorkspaceId,
      }
    }
  }

  if (membershipWorkspaceId) {
    return {
      id: membershipWorkspaceId,
      name: '',
      slug: '',
      createdAt: null,
      updatedAt: null,
    }
  }

  return null
}

export async function getDefaultWorkspace() {
  const { data, error } = await supabase
    .from(WORKSPACES_TABLE)
    .select(WORKSPACE_SELECT_COLUMNS)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('[workspaceService] getDefaultWorkspace error:', error)

    if (isTableUnavailableError(error)) {
      throw new Error('Workspaces table is not ready yet.')
    }

    return null
  }

  return mapWorkspace(data)
}

export async function getCurrentWorkspace() {
  return getDefaultWorkspace()
}

export async function getWorkspaceById(workspaceId) {
  const normalizedId = `${workspaceId ?? ''}`.trim()
  if (!normalizedId) return null

  const { data, error } = await supabase
    .from(WORKSPACES_TABLE)
    .select(WORKSPACE_SELECT_COLUMNS)
    .eq('id', normalizedId)
    .maybeSingle()

  if (error) {
    console.error('[workspaceService] getWorkspaceById error:', error)

    if (isTableUnavailableError(error)) {
      throw new Error('Workspaces table is not ready yet.')
    }

    return null
  }

  return mapWorkspace(data)
}

export async function resolveWorkspaceForMembership(workspaceId) {
  const normalizedId = `${workspaceId ?? ''}`.trim()

  if (normalizedId) {
    const workspaceById = await getWorkspaceById(normalizedId)
    if (workspaceById) {
      return workspaceById
    }
  }

  return getDefaultWorkspace()
}

const CREATE_VENUE_ERRORS = {
  not_allowed: 'Only owners or general managers can create a venue.',
  invalid_venue_name: 'The name must be 2–80 characters.',
  invalid_timezone: 'That time zone is not valid.',
  not_authenticated: 'Sign in again and try once more.',
}

export function buildCreateVenueParams(input = {}) {
  return {
    p_name: `${input.name ?? ''}`.trim(),
    p_timezone: `${input.timezone ?? ''}`.trim() || 'Europe/Nicosia',
    p_currency: `${input.currency ?? ''}`.trim().toUpperCase() || 'EUR',
    p_city: `${input.city ?? ''}`.trim(),
    p_country_code: `${input.countryCode ?? ''}`.trim().toUpperCase(),
    p_country_name: `${input.countryName ?? ''}`.trim(),
  }
}

export function formatCreateVenueError(error) {
  const planCap = localizedPlanCapMessage(error)
  if (planCap) return planCap
  const message = `${error?.message ?? ''}`
  const key = Object.keys(CREATE_VENUE_ERRORS).find((code) => message.includes(code))
  return key ? CREATE_VENUE_ERRORS[key] : (message || 'The venue could not be created.')
}

/** Creates a venue via the create_workspace_venue RPC; the caller becomes its owner. */
export async function createVenue(input = {}) {
  const params = buildCreateVenueParams(input)
  if (params.p_name.length < 2) {
    throw new Error(CREATE_VENUE_ERRORS.invalid_venue_name)
  }
  const { data, error } = await supabase.rpc('create_workspace_venue', params)
  if (error) {
    console.error('[workspaceService] createVenue error:', error)
    throw new Error(formatCreateVenueError(error))
  }
  const id = `${data ?? ''}`.trim()
  if (!id) throw new Error('Δεν ήταν δυνατή η δημιουργία venue.')
  return id
}

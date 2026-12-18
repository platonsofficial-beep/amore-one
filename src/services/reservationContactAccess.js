import { supabase } from '../lib/supabaseClient'

/**
 * Guest contact details (phone / email) are reservation-manager data
 * (owner / general_manager / manager / host, matching
 * can_manage_workspace_reservations in SQL). The confirm token is never
 * client data at all.
 *
 * General reservation reads select explicit columns WITHOUT phone,
 * guest_email or confirm_token, so contacts never travel to staff devices.
 * Hosts/managers get contacts merged back through the gated RPC in
 * supabase/reservation_guest_pii_access.sql.
 *
 * Deploy order: client first, then SQL. Before the SQL is applied the RPC
 * does not exist, so we fall back to a direct contact select (today's
 * behaviour, contacts still work for everyone). After the SQL, the RPC
 * answers for reservation managers and returns nothing for other staff,
 * and the direct select is revoked at column level. Either way the app
 * never blanks: worst case contacts show as empty.
 */

function isMissingRpcError(error) {
  const code = `${error?.code ?? ''}`
  const message = `${error?.message ?? ''}`.toLowerCase()
  return code === 'PGRST202'
    || code === '42883'
    || message.includes('could not find the function')
    || message.includes('does not exist')
}

async function rpcRows(name, args) {
  if (typeof supabase.rpc !== 'function') return { rows: null, missing: true }
  const { data, error } = await supabase.rpc(name, args)
  if (!error) return { rows: Array.isArray(data) ? data : [], missing: false }
  if (isMissingRpcError(error)) return { rows: null, missing: true }
  console.warn(`[reservationContactAccess] ${name} error:`, error)
  return { rows: [], missing: false }
}

/**
 * Map of reservation id -> { phone, guestEmail }.
 * Empty for staff without reservation access / when unavailable.
 */
export async function fetchReservationContacts(workspaceId) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  if (!normalizedWorkspaceId) return new Map()

  const { rows, missing } = await rpcRows('get_reservation_contacts', {
    p_workspace_id: normalizedWorkspaceId,
  })
  if (!missing) {
    return new Map((rows ?? []).map((row) => [String(row.id), {
      phone: row.phone ?? '',
      guestEmail: row.guest_email ?? '',
    }]))
  }

  // Pre-migration fallback: direct select (revoked by the SQL once applied).
  try {
    const { data, error } = await supabase
      .from('reservations')
      .select('id, phone, guest_email')
      .eq('workspace_id', normalizedWorkspaceId)
    if (error) {
      console.warn('[reservationContactAccess] direct contact select error:', error)
      return new Map()
    }
    return new Map((data ?? []).map((row) => [String(row.id), {
      phone: row.phone ?? '',
      guestEmail: row.guest_email ?? '',
    }]))
  } catch (error) {
    console.warn('[reservationContactAccess] direct contact select error:', error)
    return new Map()
  }
}

import { normalizeReservationStatus } from '../lib/reservationHostStatus'
import { isMissingAutoClosedColumnError, resolveAutoCloseUndoStatus } from '../lib/reservationAutoClose'
import { supabase } from '../lib/supabaseClient'
import {
  buildSeatingAssignment,
  encodeSeatingAssignmentInNotes,
  enrichReservationWithSeatingAssignment,
  formatSeatingAssignmentLabels,
  getReservationSeatingAssignment,
  parseSeatingAssignmentFromNotes,
  stripSeatingAssignmentFromNotes,
} from '../lib/seatingAssignment'
import { ensureWalkInNotesMarker } from '../lib/hostQuickCreateForm'
import {
  encodeCustomerTypeInNotes,
  normalizeStoredCustomerType,
  parseCustomerTypeFromNotes,
  stripCustomerTypeFromNotes,
} from '../lib/reservationCustomerType'
import {
  encodePurposeInNotes,
  normalizeStoredReservationPurpose,
  parsePurposeFromNotes,
  stripPurposeFromNotes,
} from '../lib/reservationPurpose'
import { getReservationEditableNotesText } from '../lib/hostQueueNoteBadges'
import { fetchReservationContacts } from './reservationContactAccess'
import { reservationConflictMessage } from '../lib/reservationConflict'

// Explicit columns only: phone/guest_email come via the gated contacts RPC
// (reservationContactAccess.js); confirm_token never reaches any client.
const RESERVATION_COLUMNS = [
  'id', 'workspace_id', 'guest_name', 'reservation_date', 'reservation_time',
  'guests', 'party_size', 'table_number', 'area', 'status', 'notes',
  'created_at', 'created_by', 'updated_at', 'seating_id', 'auto_closed_at',
  'auto_closed_from_status', 'seated_at', 'seated_guests', 'source',
  'confirmation_method', 'email_confirm_hours', 'online_area_id',
  'guest_consent_at', 'guest_locale', 'booking_email_sent_at',
  'email_reminder_sent_at',
].join(', ')

function withContacts(record, contacts) {
  const contact = contacts?.get(String(record.id))
  return contact ? { ...record, phone: contact.phone, guest_email: contact.guestEmail } : record
}

function readSeatedGuests(record) {
  if (record && Object.hasOwn(record, 'seated_guests')) return normalizeSeatedGuests(record.seated_guests)
  if (record && Object.hasOwn(record, 'seatedGuests')) return record.seatedGuests === undefined ? undefined : normalizeSeatedGuests(record.seatedGuests)
  return undefined
}

function normalizeSeatedGuests(value) {
  if (value === null || value === undefined || value === '') return null
  const count = Math.trunc(Number(value))
  return Number.isFinite(count) && count >= 0 ? count : null
}

export function isMissingSeatedGuestsColumnError(error) {
  const message = `${error?.message ?? error ?? ''}`.toLowerCase()
  return message.includes('seated_guests')
    && (message.includes('schema cache') || message.includes('column') || message.includes('does not exist'))
}

function mapReservation(record) {
  const rawNotes = record.notes ?? ''
  const mapped = {
    id: record.id,
    workspaceId: record.workspace_id ?? record.workspaceId ?? '',
    guestName: record.guest_name ?? record.guestName ?? '',
    phone: record.phone ?? '',
    guestEmail: record.guest_email ?? record.guestEmail ?? '',
    date: record.reservation_date ?? record.date ?? '',
    time: record.reservation_time ?? record.time ?? '',
    guests: record.party_size ?? record.guests ?? 0,
    tableNumber: record.table_number ?? record.tableNumber ?? '',
    area: record.area ?? '',
    status: normalizeReservationStatus(record.status ?? 'Pending'),
    notes: rawNotes,
    seatingId: record.seating_id ?? record.seatingId ?? null,
    updatedAt: record.updated_at ?? record.updatedAt ?? null,
    createdAt: record.created_at ?? record.createdAt ?? null,
    autoClosedAt: record.auto_closed_at ?? record.autoClosedAt ?? null,
    autoClosedFromStatus: record.auto_closed_from_status ?? record.autoClosedFromStatus ?? null,
    seatedAt: record.seated_at ?? record.seatedAt ?? null,
    // undefined = column not there yet (SQL not applied); null = no count.
    seatedGuests: readSeatedGuests(record),
    source: `${record.source ?? 'staff'}`.trim().toLowerCase() === 'online' ? 'online' : 'staff',
    confirmationMethod: record.confirmation_method ?? record.confirmationMethod ?? null,
    emailConfirmHours: record.email_confirm_hours ?? record.emailConfirmHours ?? null,
  }

  return enrichReservationWithSeatingAssignment({
    ...mapped,
    customerType: parseCustomerTypeFromNotes(rawNotes),
    reservationPurpose: parsePurposeFromNotes(rawNotes),
  })
}

function resolveSeatingAssignmentForSerialize(reservation) {
  if (reservation.seatingAssignment != null) {
    return buildSeatingAssignment({
      assignedUnits: reservation.seatingAssignment.assignedUnits ?? [],
      extraChairs: reservation.seatingAssignment.extraChairs ?? 0,
      standingGuests: reservation.seatingAssignment.standingGuests ?? 0,
      partySize: reservation.guests,
    })
  }

  return parseSeatingAssignmentFromNotes(reservation.notes ?? '')
}

function resolveTableNumberForSerialize(seatingAssignment, reservation) {
  if (seatingAssignment.assignedUnits.length > 0) {
    return formatSeatingAssignmentLabels(seatingAssignment)
  }

  if (reservation.seatingAssignment != null) {
    return ''
  }

  return `${reservation.tableNumber ?? ''}`.trim()
}

function buildPersistedReservationNotes(reservation, {
  customerType = reservation.customerType,
  reservationPurpose = reservation.reservationPurpose,
  userNotes = getReservationEditableNotesText(reservation.notes),
  status = reservation.status,
  seatingAssignment = resolveSeatingAssignmentForSerialize(reservation),
} = {}) {
  const normalizedStatus = normalizeReservationStatus(status ?? 'Pending')
  let editableNotes = `${userNotes ?? ''}`.trim()
  if (normalizedStatus === 'Walk In') {
    editableNotes = ensureWalkInNotesMarker(editableNotes)
  }

  const normalizedCustomerType = normalizeStoredCustomerType(
    customerType ?? parseCustomerTypeFromNotes(reservation.notes),
  )
  const normalizedPurpose = normalizeStoredReservationPurpose(
    reservationPurpose ?? parsePurposeFromNotes(reservation.notes),
  )
  const notesWithCustomer = encodeCustomerTypeInNotes(editableNotes, normalizedCustomerType)
  const notesWithPurpose = encodePurposeInNotes(notesWithCustomer, normalizedPurpose)
  return encodeSeatingAssignmentInNotes(
    notesWithPurpose,
    seatingAssignment.assignedUnits.length > 0 ? seatingAssignment : null,
  )
}

function serializeReservation(reservation) {
  const seatingAssignment = resolveSeatingAssignmentForSerialize(reservation)
  const tableNumber = resolveTableNumberForSerialize(seatingAssignment, reservation)
  const notes = buildPersistedReservationNotes(reservation, { seatingAssignment })

  // The table has a legacy "guests" column (default 2) next to party_size.
  // The app reads party_size, but auto-close and reports select guests too,
  // so both are written with the same number.
  const partySize = Number(reservation.guests ?? reservation.party_size) || 2

  return {
    guest_name: `${reservation.guestName ?? reservation.guest_name ?? ''}`.trim(),
    phone: `${reservation.phone ?? ''}`.trim(),
    reservation_date: reservation.date ?? reservation.reservation_date ?? '',
    reservation_time: reservation.time ?? reservation.reservation_time ?? '',
    party_size: partySize,
    guests: partySize,
    table_number: tableNumber,
    area: `${reservation.area ?? ''}`.trim(),
    status: normalizeReservationStatus(reservation.status ?? 'Pending'),
    seating_id: reservation.seatingId ?? reservation.seating_id ?? null,
    notes,
    // Only sent when known, so saves keep working before the column exists.
    ...(reservation.seatedGuests !== undefined
      ? { seated_guests: normalizeSeatedGuests(reservation.seatedGuests) }
      : {}),
    ...(reservation.source ? { source: reservation.source === 'online' ? 'online' : 'staff' } : {}),
    ...(reservation.confirmationMethod || reservation.confirmation_method
      ? { confirmation_method: reservation.confirmationMethod ?? reservation.confirmation_method }
      : {}),
    // confirm_token is server-only: never sent back by the client, so an
    // edit can neither leak nor overwrite a guest's confirmation link.
    ...(reservation.emailConfirmHours || reservation.email_confirm_hours
      ? { email_confirm_hours: reservation.emailConfirmHours ?? reservation.email_confirm_hours }
      : {}),
  }
}

export function serializeReservationForPersistence(reservation) {
  return serializeReservation(reservation)
}

export function buildUndoAutoClosePayload(reservation) {
  const priorStatus = reservation?.autoClosedFromStatus ?? reservation?.auto_closed_from_status ?? null
  const payload = {
    ...serializeReservation({
      ...reservation,
      status: resolveAutoCloseUndoStatus(reservation),
    }),
    auto_closed_at: null,
  }

  if (priorStatus) {
    payload.auto_closed_from_status = null
  }

  return payload
}

export function mapReservationRecord(record) {
  return mapReservation(record)
}

export function createSeatingAssignmentPayload(reservation, assignmentInput, { markSeated = false } = {}) {
  const seatingAssignment = buildSeatingAssignment({
    assignedUnits: assignmentInput?.assignedUnits ?? [],
    extraChairs: assignmentInput?.extraChairs ?? 0,
    standingGuests: assignmentInput?.standingGuests ?? 0,
    partySize: reservation.guests,
  })

  const userNotes = stripPurposeFromNotes(
    stripCustomerTypeFromNotes(
      stripSeatingAssignmentFromNotes(reservation.notes),
    ),
  )
  const currentStatus = normalizeReservationStatus(reservation.status ?? 'Pending')
  const reservationPurpose = reservation.reservationPurpose ?? parsePurposeFromNotes(reservation.notes)

  return {
    guestName: reservation.guestName,
    phone: reservation.phone,
    date: reservation.date,
    time: reservation.time,
    guests: reservation.guests,
    tableNumber: formatSeatingAssignmentLabels(seatingAssignment),
    area: reservation.area,
    status: markSeated ? 'Checked In' : currentStatus,
    customerType: reservation.customerType ?? parseCustomerTypeFromNotes(reservation.notes),
    reservationPurpose,
    notes: encodeSeatingAssignmentInNotes(
      encodePurposeInNotes(
        encodeCustomerTypeInNotes(userNotes, reservation.customerType ?? 'Regular'),
        reservationPurpose,
      ),
      seatingAssignment,
    ),
    seatingAssignment,
    seatingId: assignmentInput?.seatingId ?? reservation.seatingId ?? reservation.seating_id ?? null,
  }
}

/** Host/table assignment that preserves the reservation's current status. */
export function assignReservationTablesPayload(reservation, assignmentInput) {
  return createSeatingAssignmentPayload(reservation, assignmentInput, { markSeated: false })
}

export function buildReservationUpdatePayload(reservation, patch) {
  const existingAssignment = getReservationSeatingAssignment(reservation)
  const assignedUnits = Object.hasOwn(patch, 'assignedUnits')
    ? (patch.assignedUnits ?? [])
    : (existingAssignment.assignedUnits ?? [])
  const extraChairs = Object.hasOwn(patch, 'extraChairs')
    ? (patch.extraChairs ?? 0)
    : (existingAssignment.extraChairs ?? 0)
  const standingGuests = Object.hasOwn(patch, 'standingGuests')
    ? (patch.standingGuests ?? 0)
    : (existingAssignment.standingGuests ?? 0)
  const seatingAssignment = buildSeatingAssignment({
    assignedUnits,
    extraChairs,
    standingGuests,
    partySize: patch.guests ?? reservation.guests,
  })

  const status = normalizeReservationStatus(patch.status ?? reservation.status ?? 'Pending')
  const customerType = Object.hasOwn(patch, 'customerType')
    ? normalizeStoredCustomerType(patch.customerType)
    : normalizeStoredCustomerType(
      reservation.customerType ?? parseCustomerTypeFromNotes(reservation.notes),
    )
  const reservationPurpose = Object.hasOwn(patch, 'reservationPurpose')
    ? normalizeStoredReservationPurpose(patch.reservationPurpose)
    : normalizeStoredReservationPurpose(
      reservation.reservationPurpose ?? parsePurposeFromNotes(reservation.notes),
    )
  const userNotes = getReservationEditableNotesText(
    Object.hasOwn(patch, 'notes') ? patch.notes : reservation.notes,
  )
  const tableNumber = seatingAssignment.assignedUnits.length > 0
    ? formatSeatingAssignmentLabels(seatingAssignment)
    : Object.hasOwn(patch, 'assignedUnits') || Object.hasOwn(patch, 'tableNumber')
      ? `${patch.tableNumber ?? ''}`.trim()
      : `${reservation.tableNumber ?? ''}`.trim()

  return {
    guestName: patch.guestName ?? reservation.guestName,
    phone: patch.phone ?? reservation.phone,
    date: patch.date ?? reservation.date,
    time: patch.time ?? reservation.time,
    guests: Number(patch.guests ?? reservation.guests) || reservation.guests,
    tableNumber,
    area: patch.area ?? reservation.area,
    status: normalizeReservationStatus(patch.status ?? reservation.status ?? 'Pending'),
    seatingId: Object.hasOwn(patch, 'seatingId')
      ? (patch.seatingId ?? null)
      : (reservation.seatingId ?? reservation.seating_id ?? null),
    customerType,
    reservationPurpose,
    notes: buildPersistedReservationNotes(reservation, {
      customerType,
      reservationPurpose,
      userNotes,
      status,
      seatingAssignment,
    }),
    seatingAssignment,
    ...resolvePatchedSeatedGuests(reservation, patch, status),
  }
}

// Partial seat count (Platon t453u): kept while the status stays
// "Checked In (Partial)", cleared when it moves to any other status.
function resolvePatchedSeatedGuests(reservation, patch, status) {
  if (Object.hasOwn(patch, 'seatedGuests')) {
    return patch.seatedGuests === undefined ? {} : { seatedGuests: normalizeSeatedGuests(patch.seatedGuests) }
  }
  if (reservation.seatedGuests === undefined) return {}
  if (status !== 'Checked In (Partial)') return { seatedGuests: null }
  // Party made smaller than the seated count: drop the count (matches the SQL check).
  const party = Number(patch.guests ?? reservation.guests) || 0
  const seated = normalizeSeatedGuests(reservation.seatedGuests)
  return { seatedGuests: seated !== null && seated > party ? null : seated }
}

function isTableUnavailableError(error) {
  const message = error?.message?.toLowerCase() ?? ''
  return message.includes('does not exist') || message.includes('relation') || message.includes('could not find the table')
}

function throwReservationWriteError(error, fallback) {
  const conflict = reservationConflictMessage(error)
  if (conflict) {
    const wrapped = new Error(conflict)
    wrapped.code = 'reservation_table_conflict'
    throw wrapped
  }
  if (isTableUnavailableError(error)) {
    throw new Error('Reservations table is not ready yet.')
  }
  throw new Error(error.message || fallback)
}

function requireWorkspaceId(workspaceId) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  if (!normalizedWorkspaceId) {
    throw new Error('Workspace is required for reservations.')
  }
  return normalizedWorkspaceId
}

export async function getReservations(workspaceId) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)

  const { data, error } = await supabase
    .from('reservations')
    .select(RESERVATION_COLUMNS)
    .eq('workspace_id', normalizedWorkspaceId)
    .order('reservation_date', { ascending: true })
    .order('reservation_time', { ascending: true })

  if (error) {
    console.error('[reservationService] getReservations error:', error)

    if (isTableUnavailableError(error)) {
      throw new Error('Reservations table is not ready yet.')
    }

    throw new Error(error.message || 'Unable to load reservations right now.')
  }

  const contacts = await fetchReservationContacts(normalizedWorkspaceId)
  return (data ?? []).map((record) => mapReservation(withContacts(record, contacts)))
}

export async function createReservation(workspaceId, reservation, createdBy = null) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)
  const payload = {
    ...serializeReservation(reservation),
    workspace_id: normalizedWorkspaceId,
    created_by: createdBy ?? reservation.createdBy ?? reservation.created_by ?? null,
  }

  const { data, error } = await supabase
    .from('reservations')
    .insert([payload])
    .select(RESERVATION_COLUMNS)
    .single()

  if (error) {
    console.error('[reservationService] createReservation error:', error)

    throwReservationWriteError(error, 'Unable to create reservation right now.')
  }

  const contacts = await fetchReservationContacts(normalizedWorkspaceId)
  // The form's own phone wins if the contacts read is unavailable (staff
  // without reservation access never reach these writes anyway).
  const merged = withContacts(data, contacts)
  if (!merged.phone && reservation?.phone) merged.phone = reservation.phone
  return mapReservation(merged)
}

export async function updateReservation(workspaceId, id, reservation) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)
  const normalizedId = `${id ?? ''}`.trim()
  if (!normalizedId) {
    throw new Error('Reservation is required.')
  }

  const payload = serializeReservation(reservation)
  const runUpdate = (body) => supabase
    .from('reservations')
    .update(body)
    .eq('workspace_id', normalizedWorkspaceId)
    .eq('id', normalizedId)
    .select(RESERVATION_COLUMNS)
    .single()

  let { data, error } = await runUpdate(payload)

  // seated_guests SQL not applied yet: save the status without the count.
  // The card then shows "Seated · partly" (Platon t453u).
  if (error && Object.hasOwn(payload, 'seated_guests') && isMissingSeatedGuestsColumnError(error)) {
    const { seated_guests: _skipped, ...withoutCount } = payload
    ;({ data, error } = await runUpdate(withoutCount))
  }

  if (error) {
    console.error('[reservationService] updateReservation error:', error)

    throwReservationWriteError(error, 'Unable to update reservation right now.')
  }

  const contacts = await fetchReservationContacts(normalizedWorkspaceId)
  // The form's own phone wins if the contacts read is unavailable (staff
  // without reservation access never reach these writes anyway).
  const merged = withContacts(data, contacts)
  if (!merged.phone && reservation?.phone) merged.phone = reservation.phone
  return mapReservation(merged)
}

export async function undoAutoClosedReservation(workspaceId, reservation) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)
  const normalizedId = `${reservation?.id ?? ''}`.trim()
  if (!normalizedId) {
    throw new Error('Reservation is required.')
  }

  const { data, error } = await supabase
    .from('reservations')
    .update(buildUndoAutoClosePayload(reservation))
    .eq('workspace_id', normalizedWorkspaceId)
    .eq('id', normalizedId)
    .select(RESERVATION_COLUMNS)
    .single()

  if (error) {
    console.error('[reservationService] undoAutoClosedReservation error:', error)

    if (isMissingAutoClosedColumnError(error)) {
      throw new Error('Auto-close is not available until the database update is applied.')
    }

    if (isTableUnavailableError(error)) {
      throw new Error('Reservations table is not ready yet.')
    }

    throw new Error(error.message || 'Unable to undo the auto-close right now.')
  }

  const contacts = await fetchReservationContacts(normalizedWorkspaceId)
  // The form's own phone wins if the contacts read is unavailable (staff
  // without reservation access never reach these writes anyway).
  const merged = withContacts(data, contacts)
  if (!merged.phone && reservation?.phone) merged.phone = reservation.phone
  return mapReservation(merged)
}

export async function deleteReservation(workspaceId, id) {
  const normalizedWorkspaceId = requireWorkspaceId(workspaceId)
  const normalizedId = `${id ?? ''}`.trim()
  if (!normalizedId) {
    throw new Error('Reservation is required.')
  }

  const { error } = await supabase
    .from('reservations')
    .delete()
    .eq('workspace_id', normalizedWorkspaceId)
    .eq('id', normalizedId)

  if (error) {
    console.error('[reservationService] deleteReservation error:', error)

    if (isTableUnavailableError(error)) {
      throw new Error('Reservations table is not ready yet.')
    }

    throw new Error(error.message || 'Unable to delete reservation right now.')
  }
}

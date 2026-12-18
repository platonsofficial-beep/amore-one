import { t } from '../i18n/i18n'

/**
 * Server double-booking guard contract
 * (supabase/reservations_table_conflict_guard.sql):
 * SQLSTATE P0001, message 'reservation_table_conflict',
 * DETAIL = JSON {table, time, date, guestName} of the existing booking.
 */
export function parseReservationConflictError(error) {
  const message = `${error?.message ?? ''}`
  if (!message.includes('reservation_table_conflict')) return null

  let detail = {}
  try {
    detail = JSON.parse(`${error?.details ?? error?.detail ?? ''}`) || {}
  } catch {
    detail = {}
  }
  return {
    table: `${detail.table ?? ''}`.trim(),
    time: `${detail.time ?? ''}`.trim().slice(0, 5),
    date: `${detail.date ?? ''}`.trim().slice(0, 10),
    guestName: `${detail.guestName ?? ''}`.trim(),
  }
}

export function reservationConflictMessage(error) {
  const conflict = parseReservationConflictError(error)
  if (!conflict) return null
  const table = conflict.table || t('That table')
  if (conflict.time && conflict.guestName) {
    return t('Table {{table}} is already booked at {{time}} for {{guest}}. Choose another table or time.', {
      table,
      time: conflict.time,
      guest: conflict.guestName,
    })
  }
  if (conflict.time) {
    return t('Table {{table}} is already booked at {{time}}. Choose another table or time.', {
      table,
      time: conflict.time,
    })
  }
  return t('Table {{table}} is already booked then. Choose another table or time.', { table })
}

export function isReservationConflictNotice(notice) {
  const text = `${notice ?? ''}`
  return text.includes('already booked') || text.includes('είναι ήδη κρατημένο')
}

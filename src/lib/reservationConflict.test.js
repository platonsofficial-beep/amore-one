import { describe, expect, it } from 'vitest'
import {
  isReservationConflictNotice,
  parseReservationConflictError,
  reservationConflictMessage,
} from './reservationConflict'

const conflictError = {
  message: 'reservation_table_conflict',
  code: 'P0001',
  details: JSON.stringify({
    table: 'T5', time: '19:00', date: '2026-12-24', guestName: 'Maria',
  }),
}

describe('reservation conflict error', () => {
  it('parses the server detail', () => {
    expect(parseReservationConflictError(conflictError)).toEqual({
      table: 'T5', time: '19:00', date: '2026-12-24', guestName: 'Maria',
    })
  })

  it('names the table, time and guest', () => {
    const message = reservationConflictMessage(conflictError)
    expect(message).toContain('T5')
    expect(message).toContain('19:00')
    expect(message).toContain('Maria')
    expect(isReservationConflictNotice(message)).toBe(true)
  })

  it('ignores other errors', () => {
    expect(parseReservationConflictError(new Error('boom'))).toBeNull()
    expect(reservationConflictMessage(new Error('boom'))).toBeNull()
  })

  it('still explains when detail is missing', () => {
    const message = reservationConflictMessage({ message: 'reservation_table_conflict' })
    expect(message).toBeTruthy()
    expect(isReservationConflictNotice(message)).toBe(true)
  })
})

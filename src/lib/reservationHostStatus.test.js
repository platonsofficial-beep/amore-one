import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '../i18n/i18n'
import {
  canCompleteReservation,
  canMarkReservationArrived,
  canMarkReservationNoShow,
  canSeatReservation,
  getHostReservationQuickActions,
  getHostStationStatusMenuOptions,
  getHostStatusMeta,
} from './reservationHostStatus'

const TODAY = '2026-07-08'

function reservation(overrides = {}) {
  return {
    id: 'r1',
    date: TODAY,
    time: '19:00',
    status: 'Confirmed',
    guests: 2,
    ...overrides,
  }
}

describe('reservationHostStatus quick actions', () => {
  it('allows arrived for confirmed reservations at or past service time', () => {
    expect(canMarkReservationArrived(reservation(), 18 * 60, TODAY)).toBe(true)
    expect(canMarkReservationArrived(reservation({ status: 'Waiting' }), 18 * 60, TODAY)).toBe(false)
  })

  it('allows seat for upcoming and waiting reservations', () => {
    expect(canSeatReservation(reservation())).toBe(true)
    expect(canSeatReservation(reservation({ status: 'Waiting' }))).toBe(true)
    expect(canSeatReservation(reservation({ status: 'Checked In' }))).toBe(false)
  })

  it('allows no-show for upcoming reservations not in house', () => {
    expect(canMarkReservationNoShow(reservation())).toBe(true)
    expect(canMarkReservationNoShow(reservation({ status: 'Checked In' }))).toBe(false)
    expect(canMarkReservationNoShow(reservation({ status: 'Not Shown' }))).toBe(false)
  })

  it('allows complete only for in-house reservations', () => {
    expect(canCompleteReservation(reservation({ status: 'Checked In' }))).toBe(true)
    expect(canCompleteReservation(reservation())).toBe(false)
  })

  it('puts confirm and call ahead of the service actions for a venue call', () => {
    const actions = getHostReservationQuickActions(reservation({
      source: 'online',
      confirmationMethod: 'venue_call',
      status: 'Pending',
      phone: '+30 210 000 0000',
    }), { nowMinutes: 18 * 60, todayKey: TODAY })
    expect(actions.map((action) => action.id).slice(0, 2)).toEqual(['confirm-online', 'call-guest'])
    expect(actions.find((action) => action.id === 'call-guest')?.href).toBe('tel:+302100000000')
  })

  it('builds upcoming quick actions in host-friendly order', () => {
    const actions = getHostReservationQuickActions(reservation(), { nowMinutes: 18 * 60, todayKey: TODAY })
    expect(actions.map((action) => action.id)).toEqual(['arrived', 'seat', 'no-show'])
  })

  it('builds in-house complete action only', () => {
    const actions = getHostReservationQuickActions(
      reservation({ status: 'Checked In' }),
      { nowMinutes: 18 * 60, todayKey: TODAY },
    )
    expect(actions).toEqual([
      { id: 'complete', label: 'Complete', status: 'Checked Out', variant: 'primary' },
    ])
  })
})

describe('getHostStationStatusMenuOptions', () => {
  it('returns simplified host-station status labels mapped to canonical status ids', () => {
    const options = getHostStationStatusMenuOptions()
    expect(options.map((entry) => entry.menuLabel)).toEqual([
      'Pending',
      'Confirmed',
      'Arrived',
      'Seated',
      'Finished',
      'No-show',
      'Cancelled',
    ])
    expect(options.find((entry) => entry.menuLabel === 'Arrived')?.status).toBe('Waiting')
    expect(options.find((entry) => entry.menuLabel === 'Seated')?.status).toBe('Checked In')
  })
})

describe('host status labels', () => {
  afterEach(() => setLocale('en'))

  it('localizes the Pending label in Greek UI, keeping the stored id English', () => {
    setLocale('el')
    const meta = getHostStatusMeta('Pending')
    expect(meta.id).toBe('Pending')
    expect(meta.label).toBe('Εκκρεμεί')
    setLocale('en')
    expect(getHostStatusMeta('Pending').label).toBe('Pending')
  })
})

/**
 * @vitest-environment jsdom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/PublishedFloorPlanContext', () => ({
  usePublishedFloorPlan: () => ({ layout: { tables: [{ id: 't1', label: 'T1', zoneId: 'main' }] } }),
}))

import {
  MobileManagerReservationsView,
  summarizePortraitDay,
} from './MobileManagerReservationsView'
import { findDuplicateReservationSeating, getActiveSeatingsForDate } from '../../lib/reservationSeatings'
import { setLocale } from '../../i18n/i18n'

const DUPLICATE_SEATINGS = [
  { id: 'dinner-1a', name: 'Dinner 1', startTime: '19:00', durationMinutes: 120, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], isActive: true, sortOrder: 0 },
  { id: 'dinner-1b', name: 'Dinner 1', startTime: '19:00', durationMinutes: 120, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], isActive: true, sortOrder: 1 },
  { id: 'dinner-2', name: 'Dinner 2', startTime: '21:30', durationMinutes: 120, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], isActive: true, sortOrder: 2 },
]

const RESERVATIONS = [
  { id: 'r1', date: '2026-12-20', time: '19:30', guestName: 'Maria', guests: 4, status: 'Confirmed', seatingId: 'dinner-1a' },
  { id: 'r2', date: '2026-12-20', time: '20:00', guestName: 'Giorgos', guests: 2, status: 'Pending', seatingId: 'dinner-1b' },
  { id: 'r3', date: '2026-12-20', time: '22:00', guestName: 'Elena', guests: 3, status: 'Confirmed', seatingId: 'dinner-2' },
]

describe('Package F visible fixes (portrait reservations)', () => {
  let container
  let root

  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    setLocale('en')
  })

  function render(props = {}) {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root.render(createElement(MobileManagerReservationsView, {
        reservations: RESERVATIONS,
        seatings: DUPLICATE_SEATINGS,
        dateKey: '2026-12-20',
        todayKey: '2026-12-18',
        canManage: true,
        ...props,
      }))
    })
  }

  // Platon 2026-12-19: «Δεν θέλω να υπάρχει κάποιο φίλτρο. Θέλω να
  // φαίνονται τα seating που έχω δημιουργήσει» — no hiding filter; if the
  // data holds two same-name seatings, both chips show, exactly as created.
  it('shows both chips for duplicate «Dinner 1 19:00» seatings (no hiding filter)', () => {
    render()
    const chips = [...container.querySelectorAll('[data-testid="portrait-seatings"] button')]
      .map((node) => node.textContent.replace(/\s+/g, ' ').trim())
    expect(chips.filter((chip) => chip.includes('Dinner 1'))).toHaveLength(2)
    expect(chips.join(' ')).toContain('Dinner 2')
  })

  it('portrait list is the raw active seatings, identical to the landscape source', () => {
    // Landscape/floor tabs render getActiveSeatingsForDate(...) directly;
    // portrait now renders the same list untouched, so both orientations
    // always show the same seatings from the same data.
    expect(getActiveSeatingsForDate(DUPLICATE_SEATINGS, '2026-12-20').map((seating) => seating.id))
      .toEqual(['dinner-1a', 'dinner-1b', 'dinner-2'])
    render()
    const chips = [...container.querySelectorAll('[data-testid="portrait-seatings"] button')]
      .map((node) => node.textContent.replace(/\s+/g, ' ').trim())
    expect(chips).toHaveLength(1 + DUPLICATE_SEATINGS.length) // «All» + every seating
  })

  it('findDuplicateReservationSeating blocks a second same name+time at creation', () => {
    expect(findDuplicateReservationSeating(DUPLICATE_SEATINGS, { name: ' dinner 1 ', startTime: '19:00' })?.id)
      .toBe('dinner-1a')
    // Same name at another time, or another name at the same time, is fine.
    expect(findDuplicateReservationSeating(DUPLICATE_SEATINGS, { name: 'Dinner 1', startTime: '20:00' }))
      .toBeNull()
    expect(findDuplicateReservationSeating(DUPLICATE_SEATINGS, { name: 'Dinner 3', startTime: '19:00' }))
      .toBeNull()
    // Editing the seating itself is not a duplicate of itself.
    expect(findDuplicateReservationSeating(
      [DUPLICATE_SEATINGS[0]],
      { name: 'Dinner 1', startTime: '19:00' },
      { excludeId: 'dinner-1a' },
    )).toBeNull()
  })

  it('other-day header names the date instead of saying guests today', () => {
    render()
    const summary = container.querySelector('.manager-portrait-day-summary')?.textContent
    expect(summary).toContain('guests on 20 Dec')
    expect(summary).not.toContain('today')
  })

  it('today header still says guests today', () => {
    render({ dateKey: '2026-12-18', reservations: RESERVATIONS.map((r) => ({ ...r, date: '2026-12-18' })) })
    expect(container.querySelector('.manager-portrait-day-summary')?.textContent)
      .toContain('guests today')
  })

  it('summarizePortraitDay is date-aware in Greek too', () => {
    setLocale('el')
    const day = [{ guests: 4, status: 'Confirmed' }, { guests: 2, status: 'Pending' }]
    expect(summarizePortraitDay(day, { isToday: false, dateLabel: '20 Δεκ' }))
      .toContain('6 άτομα στις 20 Δεκ')
    expect(summarizePortraitDay(day, { isToday: true })).toContain('6 άτομα σήμερα')
  })

  it('explains what the Problems filter shows', () => {
    render()
    const hint = container.querySelector('.manager-portrait-problems-hint')
    expect(hint?.textContent).toContain('cancelled or no-show')
    const button = container.querySelector('.manager-portrait-problems')
    expect(button?.getAttribute('aria-describedby')).toBe('manager-portrait-problems-hint')
    expect(button?.getAttribute('title')).toContain('waiting too long')
  })
})

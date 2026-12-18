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

import { MobileManagerReservationsView } from './MobileManagerReservationsView'

const RESERVATIONS = [
  {
    id: 'r1',
    date: '2026-12-18',
    time: '20:30',
    guestName: 'Αλεξάνδρα Παπαδοπούλου',
    guests: 4,
    status: 'Confirmed',
    tableNumber: 'T12',
    phone: '+357 99 123456',
    guestEmail: 'alex@example.com',
    notes: 'Allergy: nuts',
  },
]

describe('staff read-only reservations list', () => {
  let container
  let root

  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
  })

  it('shows bookings without create/edit/status affordances or guest contacts', () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const onQuickStatusUpdate = vi.fn()
    act(() => {
      root.render(createElement(MobileManagerReservationsView, {
        reservations: RESERVATIONS,
        seatings: [],
        dateKey: '2026-12-18',
        todayKey: '2026-12-18',
        canManage: false,
        onQuickStatusUpdate,
        onCreateReservation: vi.fn(),
        onEditReservation: vi.fn(),
        role: 'staff',
      }))
    })

    const text = container.textContent
    expect(text).toContain('Αλεξάνδρα Παπαδοπούλου')
    expect(text).toContain('20:30')
    // No guest contact details for staff.
    expect(text).not.toContain('+357 99 123456')
    expect(text).not.toContain('alex@example.com')
    // No create / walk-in / guests buttons.
    expect(container.querySelector('.manager-portrait-create-actions')).toBeNull()
    expect(text).not.toContain('Walk-in')
    // Row is disabled (tap cannot open the editor) and status is a plain
    // label, not a picker button.
    const row = container.querySelector('.manager-portrait-reservation')
    expect(row?.disabled).toBe(true)
    const status = container.querySelector('.manager-portrait-reservation-status')
    expect(status?.tagName).toBe('SPAN')
    expect(onQuickStatusUpdate).not.toHaveBeenCalled()
    // Search + date navigation stay available for preparing the room.
    expect(container.querySelector('[data-testid="portrait-reservation-search"]')).not.toBeNull()
    expect(container.querySelector('.manager-portrait-date-nav')).not.toBeNull()
  })
})

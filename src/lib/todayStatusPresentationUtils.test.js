import { describe, expect, it } from 'vitest'
import {
  buildTodayStatusCardsFromSummary,
  shouldShowAnnouncementPreviewToggle,
} from './todayStatusPresentationUtils'

describe('buildTodayStatusCardsFromSummary', () => {
  it('builds premium cards from counts, not English sentences', () => {
    const cards = buildTodayStatusCardsFromSummary({
      onShiftScheduledCount: 12,
      scheduledStaff: 18,
      reservationBookings: 7,
      reservationCovers: 37,
      tasksOpen: 3,
      tasksOverdue: 3,
      stockSummaryLine: 'Stock levels OK',
      stockOut: 0,
      stockLow: 0,
    }, { showStock: true })

    expect(cards).toHaveLength(4)
    // One Team today card: on-shift and scheduled together, number first.
    expect(cards[0]).toMatchObject({
      id: 'team',
      primary: '12 on shift',
      secondary: '18 scheduled today',
      tone: 'live',
    })
    expect(cards[1]).toMatchObject({
      id: 'reservations',
      primary: '7 bookings · 37 guests',
      secondary: 'No upcoming reservations',
    })
    expect(cards[2]).toMatchObject({
      id: 'tasks',
      primary: '3 open tasks',
      tone: 'warning',
    })
    expect(cards[3]).toMatchObject({
      id: 'stock',
      primary: 'Stock levels OK',
    })
  })

  it('handles empty schedule states without parsing summary sentences', () => {
    const cards = buildTodayStatusCardsFromSummary({
      onShiftScheduledCount: 0,
      scheduledStaff: 0,
      reservationBookings: 0,
      tasksOpen: 0,
    })

    expect(cards[0].primary).toBe('No one on shift now')
    expect(cards[1].primary).toBe('0 bookings')
    expect(cards[2].primary).toBe('No open tasks today')
    expect(cards.find((card) => card.id === 'team')?.primary).toBe('No one on shift now')
  })
})

describe('shouldShowAnnouncementPreviewToggle', () => {
  it('shows toggle for long or multiline messages', () => {
    expect(shouldShowAnnouncementPreviewToggle('Short note')).toBe(false)
    expect(shouldShowAnnouncementPreviewToggle('x'.repeat(140))).toBe(true)
    expect(shouldShowAnnouncementPreviewToggle('Line one\nLine two\nLine three')).toBe(true)
  })
})

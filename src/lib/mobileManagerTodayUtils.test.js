import { describe, expect, it } from 'vitest'
import {
  buildTodayCommandCenterAttentionItems,
  isTodayAllQuiet,
} from './mobileManagerTodayUtils'
import { countForgottenClockOuts } from './attendance'

describe('«Χρειάζεται εσένα» leave + forgotten clock-out counts', () => {
  it('shows a leave-approval row when requests are pending', () => {
    const items = buildTodayCommandCenterAttentionItems({ pendingLeaveCount: 2 })
    const leave = items.find((item) => item.key === 'leave:pending')
    expect(leave).toMatchObject({ count: 2, category: 'schedule' })
    expect(leave.label).toContain('2')
    expect(leave.actionLabel).toBeTruthy()
  })

  it('shows a forgotten clock-out row when entries await a fix', () => {
    const items = buildTodayCommandCenterAttentionItems({ forgottenClockOutCount: 1 })
    const clock = items.find((item) => item.key === 'clock:forgotten')
    expect(clock).toMatchObject({ count: 1, tone: 'critical', priority: 'urgent' })
    expect(clock.actionLabel).toBeTruthy()
  })

  it('shows no row for a known zero, and invents none while unknown', () => {
    for (const counts of [
      { pendingLeaveCount: 0, forgottenClockOutCount: 0 },
      { pendingLeaveCount: null, forgottenClockOutCount: null },
      {},
    ]) {
      const keys = buildTodayCommandCenterAttentionItems(counts).map((item) => item.key)
      expect(keys).not.toContain('leave:pending')
      expect(keys).not.toContain('clock:forgotten')
    }
  })

  it('is not all-quiet when a count is above zero', () => {
    const items = buildTodayCommandCenterAttentionItems({
      pendingLeaveCount: 1,
      forgottenClockOutCount: 0,
    })
    expect(items.length).toBeGreaterThan(0)
    expect(isTodayAllQuiet(items, 'ready')).toBe(false)
  })

  it('is not all-quiet while a source is unknown, only when loaded and empty', () => {
    expect(isTodayAllQuiet([], 'loading')).toBe(false)
    expect(isTodayAllQuiet([], 'error')).toBe(false)
    expect(isTodayAllQuiet([], 'ready')).toBe(true)
    expect(isTodayAllQuiet([{ key: 'leave:pending' }], 'ready')).toBe(false)
  })
})

describe('countForgottenClockOuts (16h rule)', () => {
  const now = new Date('2026-12-21T09:00:00Z')

  it('counts open entries older than 16h and server-flagged ones only', () => {
    const entries = [
      // Open 17h: forgotten.
      { id: 'a', clock_in_at: '2026-12-20T16:00:00Z', clock_out_at: null, status: 'open' },
      // Open 15h: still a long shift, not forgotten yet.
      { id: 'b', clock_in_at: '2026-12-20T18:00:00Z', clock_out_at: null, status: 'open' },
      // Flagged by the server job: forgotten even when recent.
      { id: 'c', clock_in_at: '2026-12-21T08:00:00Z', clock_out_at: null, status: 'needs_review' },
      // Closed long entry: already fixed.
      { id: 'd', clock_in_at: '2026-12-19T16:00:00Z', clock_out_at: '2026-12-20T04:00:00Z', status: 'open' },
    ]
    expect(countForgottenClockOuts(entries, now)).toBe(2)
    expect(countForgottenClockOuts([], now)).toBe(0)
    expect(countForgottenClockOuts(null, now)).toBe(0)
  })
})

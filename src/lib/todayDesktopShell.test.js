import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const app = readFileSync('src/App.jsx', 'utf8')
const css = readFileSync('src/App.css', 'utf8')

describe('Today desktop shell composition', () => {
  it('header shows the service-day label and phase, not the calendar day', () => {
    expect(app).toContain('dateLabel={serviceDayLabel ? `${serviceDayLabel} · ${todayPhaseLabel}` : dashboardHeroDateLabel}')
  })

  it('four cards including stock come before Needs you; detail and reminder below', () => {
    const commandCenter = app.slice(app.indexOf('function CommandCenterView'), app.indexOf('function toDateInputValue'))
    expect(commandCenter).toContain('showStock={showStockStatus}')
    expect(commandCenter).not.toContain('showStockStatus && !stockLive')
    const cardsAt = commandCenter.indexOf('<TodayStatusCards')
    const layoutAt = commandCenter.indexOf('today-layout today-layout-redesign')
    const stockDetailAt = commandCenter.indexOf('<StockLiveCard')
    const reminderAt = commandCenter.indexOf('{reminderCard}')
    const quickAt = commandCenter.indexOf('<TodayQuickActions')
    expect(cardsAt).toBeGreaterThan(-1)
    expect(layoutAt).toBeGreaterThan(cardsAt)
    expect(stockDetailAt).toBeGreaterThan(layoutAt)
    expect(reminderAt).toBeGreaterThan(layoutAt)
    expect(quickAt).toBeGreaterThan(reminderAt)
  })

  it('today page uses the full available width with no empty card column', () => {
    expect(css).toContain('.main-panel-dashboard .today-page-redesign')
    expect(css).toContain('.today-status-premium-grid.today-status-count-3')
  })

  it('a stale reservations read cannot flip the day to failed', () => {
    expect(app).not.toContain("requestId === reservationLoadSeqRef.current ? 'success' : 'failure'")
    expect(app).toContain('shouldAutoRetryToday(todayDataStatus.attention')
  })
})

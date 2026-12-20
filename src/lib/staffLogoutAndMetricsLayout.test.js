/**
 * @vitest-environment node
 *
 * Package B chunk 3 wiring: staff logout in the landscape desktop-shell
 * rail, and busy-night reservation metrics that wrap instead of clipping.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appSource = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8')
const appCss = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')

describe('staff sign out in the landscape rail', () => {
  it('renders a sidebar sign out for staff/host accounts wired to sign out', () => {
    expect(appSource).toContain('className="nav-link sidebar-signout-btn"')
    expect(appSource).toContain('isStaffHostAccount ? (')
    expect(appSource).toMatch(/sidebar-signout-btn[\s\S]{0,300}onClick=\{handleMobileSignOut\}/)
    expect(appSource).toContain('aria-label={t("Sign out")}')
  })

  it('keeps the sign out at the sidebar foot while the nav scrolls inside', () => {
    expect(appCss).toMatch(/\.sidebar-signout-btn\s*\{[^}]*margin-top:\s*auto;/)
    expect(appCss).toMatch(
      /\.app-shell\.is-staff-account:not\(\.is-mobile-shell\) \.nav-links\s*\{[^}]*overflow-y:\s*auto;/,
    )
  })

  it('keeps the sign-out word visible under the icon in the short landscape rail', () => {
    expect(appCss).toContain(
      '.app-shell.is-staff-account:not(.is-mobile-shell) .sidebar-signout-btn > span:last-child',
    )
    expect(appCss).toMatch(
      /\.sidebar-signout-btn > span:last-child,\s*\n\s*\.app-shell\.is-staff-account:not\(\.is-mobile-shell\) \.sidebar-signout-btn > span:last-child\s*\{[^}]*position:\s*static;/,
    )
  })
})

describe('busy-night reservation metrics row', () => {
  it('wraps instead of clipping the last metric in portrait', () => {
    const rule = appCss.match(
      /\.manager-portrait-reservations \.manager-portrait-day-metrics\.host-queue-service-summary\s*\{([^}]*)\}/,
    )
    expect(rule).not.toBeNull()
    expect(rule[1]).toContain('flex-wrap: wrap;')
    expect(rule[1]).not.toContain('flex-wrap: nowrap;')
    expect(rule[1]).not.toContain('white-space: nowrap;')
  })

  it('outranks the floating-button right-padding reserve on this header', () => {
    // helpMode.css reserves 156px right padding for chat/?/bell; on the
    // reservations header that squeezed metrics + create buttons to ~218px.
    expect(appCss).toContain(
      '.app-shell.is-mobile-shell.has-header-chat .manager-portrait-reservations .manager-portrait-screen-header,',
    )
    expect(appCss).toMatch(
      /\.app-shell\.is-mobile-shell\.has-header-chat \.manager-portrait-reservations \.manager-portrait-screen-header,[\s\S]{0,320}padding-right:\s*0;/,
    )
  })

  it('keeps each metric whole with no mid-word breaks', () => {
    expect(appCss).toMatch(
      /\.manager-portrait-reservations \.manager-portrait-day-metrics \.host-queue-metric\s*\{[^}]*white-space:\s*nowrap;/,
    )
    expect(appCss).toMatch(
      /\.manager-portrait-reservations \.manager-portrait-day-metrics \.host-queue-metric-label\s*\{[^}]*word-break:\s*normal;/,
    )
    expect(appCss).toMatch(
      /\.manager-portrait-reservations \.manager-portrait-day-metrics \.host-queue-metric-label\s*\{[^}]*color:\s*var\(--one-text-muted\);/,
    )
  })
})

describe('staff draft banner wiring', () => {
  it('gates both draft banners on canEditSchedule', () => {
    expect(appSource).toContain('shouldShowScheduleDraftBanner({ canEditSchedule, isWeekPublished })')
    expect(appSource).toMatch(
      /shouldShowScheduleDraftChangesBanner\(\{\s*\n\s*canEditSchedule,/,
    )
    expect(appSource).not.toContain('{!isWeekPublished ? (\n        <div className="staff-status-banner schedule-draft-banner')
  })

  it('feeds staff only published shifts into the schedule grid', () => {
    expect(appSource).toContain('shifts={canEditScheduleRole ? shifts : (publishedShifts ?? [])}')
  })
})

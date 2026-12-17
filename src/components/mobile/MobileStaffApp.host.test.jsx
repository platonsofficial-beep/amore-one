/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const appCss = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { MobileStaffApp } from './MobileStaffApp'

function renderHostApp(props = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)

  act(() => {
    root.render(createElement(MobileStaffApp, {
      shellVariant: 'host',
      activeTab: 'reservations',
      hostStationContent: createElement('div', { 'data-testid': 'host-station' }, 'Floor'),
      homeProps: { greeting: 'Hello host' },
      scheduleProps: {},
      tasksProps: { taskGroups: {}, needsEmployeeLink: true },
      menuProps: { screen: 'main', profileName: 'Host' },
      ...props,
    }))
  })

  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

function navLabels(container) {
  return Array.from(container.querySelectorAll('.mobile-bottom-nav-label')).map((node) => node.textContent)
}

describe('MobileStaffApp host shell', () => {
  it('renders Shifts, My week and Leave for the short-landscape rail', () => {
    const { container, unmount } = renderHostApp({
      embeddedSchedule: true,
      activeTab: 'schedule',
    })

    expect(container.querySelector('.mobile-app-embedded-schedule')).toBeTruthy()
    expect(container.querySelector('.mobile-bottom-nav')).toBeNull()
    const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map((node) => node.textContent)
    expect(tabs).toEqual(['Shifts', 'My week', 'Leave'])

    const week = Array.from(container.querySelectorAll('[role="tab"]'))
      .find((node) => node.textContent === 'My week')
    act(() => {
      week.click()
    })
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('My week')
    unmount()

    const staff = renderHostApp({
      embeddedSchedule: true,
      activeTab: 'schedule',
      shellVariant: 'staff',
    })
    expect(Array.from(staff.container.querySelectorAll('[role="tab"]')).map((node) => node.textContent)).toEqual(['Shifts', 'My week', 'Leave'])
    staff.unmount()
    expect(appCss).toMatch(/\.app-shell:not\(\.is-mobile-shell\) \.mobile-app\.mobile-app-embedded-schedule\s*\{[^}]*display:\s*flex/)
    expect(appCss).toMatch(/\.mobile-app\.mobile-app-embedded-schedule\s*\{[^}]*height:\s*auto/)
    expect(appCss).toMatch(/\.mobile-app\.mobile-app-embedded-schedule\s*\{[^}]*flex:\s*1 1 auto/)
    expect(appCss).not.toMatch(/\.mobile-app\.mobile-app-embedded-schedule\s*\{[^}]*height:\s*100%/)
    expect(appCss).toContain('.app-shell.is-mobile-shell .mobile-schedule-segments')
    expect(appCss).toContain('padding-right: 52px')
  })

  it('shows staff tabs plus reservations and keeps the host station on that tab', () => {
    const { container, unmount } = renderHostApp()

    expect(navLabels(container)).toEqual([
      'Today',
      'Schedule',
      'Chat',
      'Bookings',
      'Profile',
    ])
    expect(container.querySelector('.mobile-bottom-nav-item[aria-label="Reservations"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="host-station"]')).toBeTruthy()
    expect(container.querySelector('.mobile-app-host-station')).toBeTruthy()
    expect(container.querySelector('.mobile-bottom-nav')).toBeTruthy()
    expect(container.querySelector('.is-host-only-station')).toBeNull()
    unmount()
  })

  it('leaves the host station for staff screens and keeps My week as a route', () => {
    const onTabChange = vi.fn()
    const { container, unmount } = renderHostApp({ onTabChange })

    const home = Array.from(container.querySelectorAll('.mobile-bottom-nav-item'))
      .find((node) => node.textContent.includes('Today'))
    act(() => {
      home.click()
    })

    expect(onTabChange).toHaveBeenCalledWith('home')
    expect(container.querySelector('[data-testid="host-station"]')).toBeNull()
    expect(container.textContent).toContain('Hello host')
    expect(container.querySelector('.mobile-app-host-station')).toBeNull()

    const profile = Array.from(container.querySelectorAll('.mobile-bottom-nav-item'))
      .find((node) => node.textContent.includes('Profile'))
    act(() => {
      profile.click()
    })

    // Availability lives only under Schedule now — no duplicate in Profile.
    const availability = Array.from(container.querySelectorAll('.mobile-menu-btn'))
      .find((node) => node.textContent.includes('My Availability'))
    expect(availability).toBeUndefined()

    const schedule = Array.from(container.querySelectorAll('.mobile-bottom-nav-item'))
      .find((node) => node.textContent.includes('Schedule'))
    act(() => {
      schedule.click()
    })
    const myWeek = Array.from(container.querySelectorAll('.mobile-schedule-segments button'))
      .find((node) => node.textContent === 'My week')
    expect(myWeek).toBeTruthy()
    act(() => {
      myWeek.click()
    })

    expect(onTabChange).toHaveBeenCalledTimes(4)
    expect(onTabChange).toHaveBeenNthCalledWith(1, 'home')
    expect(onTabChange).toHaveBeenNthCalledWith(2, 'menu')
    expect(onTabChange).toHaveBeenNthCalledWith(3, 'schedule')
    expect(onTabChange).toHaveBeenNthCalledWith(4, 'availability')
    expect(container.textContent).toContain('Weekly availability')
    expect(container.querySelector('.mobile-availability-leave-dialog')).toBeNull()
    unmount()
  })

  it('keeps My week inside Schedule and puts Chat on the staff bar', () => {
    const { container, unmount } = renderHostApp({
      shellVariant: 'staff',
      activeTab: 'home',
    })

    expect(navLabels(container)).toEqual([
      'Today',
      'Schedule',
      'Chat',
      'Tasks',
      'Profile',
    ])
    expect(container.querySelector('.mobile-bottom-nav-item[aria-label="My week"]')).toBeNull()

    const schedule = Array.from(container.querySelectorAll('.mobile-bottom-nav-item'))
      .find((node) => node.textContent.includes('Schedule'))
    act(() => {
      schedule.click()
    })
    const segments = Array.from(container.querySelectorAll('.mobile-schedule-segments button')).map((node) => node.textContent)
    expect(segments).toEqual(['Shifts', 'My week', 'Leave'])
    const myWeek = container.querySelectorAll('.mobile-schedule-segments button')[1]
    act(() => {
      myWeek.click()
    })
    expect(container.textContent).toContain('Weekly availability')
    expect(container.querySelector('.mobile-bottom-nav-item.is-active')?.textContent).toContain('Schedule')
    unmount()
  })
})

describe('schedule segments layout', () => {
  it('keeps Shifts / My week / Leave in three columns on one row', () => {
    const chatCss = readFileSync(resolve(process.cwd(), 'src/components/chat/chat.css'), 'utf8')
    const shellCss = readFileSync(resolve(process.cwd(), 'src/mobileShell.css'), 'utf8')
    expect(chatCss).toMatch(/\.mobile-schedule-segments\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/)
    expect(chatCss).not.toMatch(/\.mobile-schedule-segments\s*\{[^}]*repeat\(2,/)
    expect(shellCss).toContain('.mobile-schedule-segments .mobile-segmented-btn')
  })
})

describe('mobile task segment contrast', () => {
  it('paints the selected segment count in navy, including the pending alert state', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/mobileShell.css'), 'utf8')
    expect(css).toContain('.mobile-segmented-btn.is-active .mobile-segmented-count {\n  color: var(--one-navy-900);')
    expect(css).toContain('.mobile-segmented-btn.is-active.has-alert .mobile-segmented-count {\n  color: #6e2430;')
  })
})

/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { MobileMenuView } from './MobileMenuView'

function renderMenu(props = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)

  act(() => {
    root.render(createElement(MobileMenuView, {
      role: 'waiter',
      roleLabel: 'Waiter',
      profileName: 'Alex Staff',
      venueName: 'Amore',
      menuVariant: 'staff',
      onOpenProfile: vi.fn(),
      onSignOut: vi.fn(),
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

describe('MobileMenuView leave/availability duplicates', () => {
  it('does not show Request Leave or My Availability on staff menu (they live under Schedule)', () => {
    const { container, unmount } = renderMenu({
      canRequestLeave: true,
      onOpenRequestLeave: vi.fn(),
      onOpenAvailability: vi.fn(),
    })

    const labels = Array.from(container.querySelectorAll('button.mobile-menu-btn'))
      .map((node) => node.textContent)

    expect(labels).not.toContain('Request Leave')
    expect(labels).not.toContain('My Availability')
    unmount()
  })

  it('does not show My Availability on host menu (it lives under Schedule)', () => {
    const { container, unmount } = renderMenu({
      menuVariant: 'host',
      onOpenAvailability: vi.fn(),
    })

    const labels = Array.from(container.querySelectorAll('button.mobile-menu-btn'))
      .map((node) => node.textContent)

    expect(labels).not.toContain('My Availability')
    unmount()
  })

  it('does not show Request Leave on manager menu', () => {
    const { container, unmount } = renderMenu({
      menuVariant: 'manager',
      canRequestLeave: true,
      onOpenRequestLeave: vi.fn(),
    })

    const labels = Array.from(container.querySelectorAll('button'))
      .map((node) => node.textContent)

    expect(labels.some((text) => text.includes('Request Leave'))).toBe(false)
    unmount()
  })

  it('labels the manager and staff time clock entry Time clock', () => {
    const manager = renderMenu({
      menuVariant: 'manager',
      onOpenAttendance: vi.fn(),
    })
    expect(manager.container.textContent).toContain('Time clock')
    expect(manager.container.textContent).not.toContain('Attendance')
    manager.unmount()

    const staff = renderMenu({
      onOpenAttendance: vi.fn(),
    })
    expect(staff.container.textContent).toContain('Time clock')
    expect(staff.container.textContent).not.toContain('Attendance')
    staff.unmount()
  })
})

describe('MobileMenuView Leave inbox entry', () => {
  it('shows Leave inbox for manager when canViewLeaveInbox is true', () => {
    const onOpenLeaveInbox = vi.fn()
    const { container, unmount } = renderMenu({
      role: 'manager',
      roleLabel: 'Manager',
      menuVariant: 'manager',
      canViewLeaveInbox: true,
      onOpenLeaveInbox,
    })

    const button = Array.from(container.querySelectorAll('button.mobile-manager-menu-nav-card'))
      .find((node) => node.textContent?.includes('Leave inbox'))

    expect(button).toBeTruthy()
    expect(button?.textContent).toContain('Pending leave requests')

    act(() => {
      button.click()
    })

    expect(onOpenLeaveInbox).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('hides Leave inbox when canViewLeaveInbox is false', () => {
    const { container, unmount } = renderMenu({
      role: 'manager',
      roleLabel: 'Manager',
      menuVariant: 'manager',
      canViewLeaveInbox: false,
      onOpenLeaveInbox: vi.fn(),
    })

    const titles = Array.from(container.querySelectorAll('.mobile-manager-menu-nav-title'))
      .map((node) => node.textContent)

    expect(titles).not.toContain('Leave inbox')
    unmount()
  })

  it('does not show Leave inbox on staff menu even when gated true', () => {
    const { container, unmount } = renderMenu({
      menuVariant: 'staff',
      canViewLeaveInbox: true,
      onOpenLeaveInbox: vi.fn(),
    })

    expect(container.textContent).not.toContain('Leave inbox')
    unmount()
  })
})

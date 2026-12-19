/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOCATION_CONSENT_STORAGE_KEY } from '../../lib/attendance'
import { setLocale } from '../../i18n/i18n'
import { AttendanceClockScreen } from './AttendanceClockScreen'

const { clockInMock, settingsMock, entriesMock, syncMock } = vi.hoisted(() => ({
  clockInMock: vi.fn(),
  settingsMock: vi.fn(),
  entriesMock: vi.fn(async () => []),
  syncMock: vi.fn(async () => false),
}))

vi.mock('../../services/attendanceService', () => ({
  loadAttendanceSettings: (...args) => settingsMock(...args),
  syncProfileLocationToClock: (...args) => syncMock(...args),
  loadAttendanceEntries: (...args) => entriesMock(...args),
  loadAttendanceShifts: vi.fn(async () => [{
    employee_id: 'emp-1',
    shift_date: '2026-10-27',
    start_time: '18:00',
    end_time: '02:00',
    area: 'Bar',
  }]),
  loadAttendanceBreaks: vi.fn(async () => []),
  clockIn: (...args) => clockInMock(...args),
  clockOut: vi.fn(),
  startBreak: vi.fn(),
  endBreak: vi.fn(),
  requestEdit: vi.fn(),
  attendanceRange: () => ({
    weekStart: '2026-10-26',
    dates: ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01'],
    fromDate: '2026-10-25',
    toDate: '2026-11-01',
  }),
}))

function renderClock(extraProps = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(AttendanceClockScreen, {
      workspaceId: 'ws-1',
      memberId: 'member-1',
      employeeId: 'emp-1',
      employeeName: 'Alex',
      timeZone: 'UTC',
      ...extraProps,
    }))
  })
  return {
    container,
    async flush() {
      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })
    },
    unmount() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

describe('AttendanceClockScreen', () => {
  beforeEach(() => {
    // The one-time location explanation was already accepted on this device.
    localStorage.setItem('one.permissionNotice.location', 'accepted')
  })

  afterEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    clockInMock.mockReset()
    settingsMock.mockReset()
    syncMock.mockReset()
    syncMock.mockResolvedValue(false)
    entriesMock.mockReset()
    entriesMock.mockResolvedValue([])
    delete navigator.geolocation
    setLocale('en')
  })

  it('shows the shift and a large clock in button', async () => {
    settingsMock.mockResolvedValue({ venue_lat: null, venue_lng: null, radius_m: 50, late_grace_minutes: 10 })
    const view = renderClock()
    await view.flush()

    expect(view.container.textContent).toContain('Clock in')
    expect(view.container.textContent).toContain('Venue location is not set yet')
    expect(view.container.textContent).not.toContain('Set location')
    expect(view.container.querySelector('.attendance-action-in').textContent).toContain('Clock in')
    view.unmount()
  })

  it('lets someone who can edit the venue set the location', async () => {
    settingsMock.mockResolvedValue({ venue_lat: null, venue_lng: null, radius_m: 50, late_grace_minutes: 10 })
    const onSetVenueLocation = vi.fn()
    const view = renderClock({ canSetVenueLocation: true, onSetVenueLocation })
    await view.flush()

    expect(view.container.textContent).toContain('Set your venue location so staff can clock in.')
    expect(view.container.textContent).not.toContain('Ask the owner')
    const button = view.container.querySelector('.attendance-clock-set-location')
    expect(button?.textContent).toContain('Set location')
    act(() => { button.click() })
    expect(onSetVenueLocation).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('treats a saved profile pin as the clock location and copies it into the geofence', async () => {
    settingsMock
      .mockResolvedValueOnce({ venue_lat: null, venue_lng: null, radius_m: null })
      .mockResolvedValueOnce({ venue_lat: 35.15, venue_lng: 33.29, radius_m: 50 })
    syncMock.mockResolvedValue(true)
    const view = renderClock({
      canSetVenueLocation: true,
      venueLat: 35.152668,
      venueLng: 33.29911,
    })
    await view.flush()
    await view.flush()

    expect(syncMock).toHaveBeenCalledWith(expect.objectContaining({
      workspaceId: 'ws-1',
      lat: 35.152668,
      lng: 33.29911,
    }))
    expect(view.container.textContent).not.toContain('Set your venue location')
    expect(view.container.querySelector('.attendance-clock-set-location')).toBeNull()
    view.unmount()
  })

  it('translates the missing-location prompt for the owner', async () => {
    settingsMock.mockResolvedValue({ venue_lat: null, venue_lng: null, radius_m: 50, late_grace_minutes: 10 })
    setLocale('el')
    const view = renderClock({ canSetVenueLocation: true })
    await view.flush()

    expect(view.container.textContent).toContain('Βάλε την τοποθεσία του καταστήματος')
    expect(view.container.textContent).toContain('Ορισμός τοποθεσίας')
    expect(view.container.textContent).not.toContain('Set location')
    view.unmount()
  })

  it('translates the location agreement button', async () => {
    settingsMock.mockResolvedValue({ venue_lat: 35, venue_lng: 33, radius_m: 50, late_grace_minutes: 10 })
    setLocale('el')
    const view = renderClock()
    await view.flush()
    await act(async () => {
      view.container.querySelector('.attendance-action-in').click()
    })

    const agree = [...view.container.querySelectorAll('button')].find((button) => button.textContent.includes('Συμφωνώ'))
    expect(agree?.textContent).toContain('Συμφωνώ')
    expect(view.container.textContent).not.toContain('I agree')
    view.unmount()
  })

  it('asks for agreement, then offers send to manager when outside the radius', async () => {
    settingsMock.mockResolvedValue({ venue_lat: 35, venue_lng: 33, radius_m: 50, late_grace_minutes: 10 })
    clockInMock
      .mockResolvedValueOnce({ ok: false, reason: 'outside', distance_m: 350, radius_m: 50 })
      .mockResolvedValueOnce({ ok: true, is_late: false, pending_approval: true })
    navigator.geolocation = {
      getCurrentPosition(success) {
        success({ coords: { latitude: 35.2, longitude: 33.4, accuracy: 8 } })
      },
    }

    const view = renderClock()
    await view.flush()
    const clockIn = view.container.querySelector('.attendance-action-in')
    await act(async () => {
      clockIn.click()
    })

    expect(view.container.textContent).toContain('I agree')
    const agree = [...view.container.querySelectorAll('button')].find((button) => button.textContent.includes('I agree'))
    await act(async () => {
      agree.click()
      await Promise.resolve()
    })
    await view.flush()

    expect(clockInMock).toHaveBeenCalledWith(expect.objectContaining({
      workspaceId: 'ws-1',
      lat: 35.2,
      lng: 33.4,
      accuracy: 8,
      note: null,
    }))
    expect(view.container.textContent).toContain("You're not at the venue (about 350 m away).")
    const note = view.container.querySelector('textarea')
    const send = [...view.container.querySelectorAll('button')].find((button) => button.textContent.includes('Send to manager'))
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    await act(async () => {
      setValue.call(note, 'GPS is weak inside')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      send.click()
      await Promise.resolve()
    })
    await view.flush()

    expect(clockInMock).toHaveBeenLastCalledWith(expect.objectContaining({
      note: 'GPS is weak inside',
    }))
    expect(localStorage.getItem(LOCATION_CONSENT_STORAGE_KEY)).toBe('agreed')
    view.unmount()
  })

  it('offers a time change to staff for an open entry, never to managers', async () => {
    settingsMock.mockResolvedValue({ venue_lat: null, venue_lng: null, radius_m: 50, late_grace_minutes: 10 })
    entriesMock.mockResolvedValue([{
      id: 'entry-1',
      employee_id: 'emp-1',
      clock_in_at: new Date(Date.now() - 20 * 3600 * 1000).toISOString(),
      clock_out_at: null,
      status: 'open',
    }])
    const staff = renderClock()
    await staff.flush()
    expect(staff.container.textContent).toContain('Request a time change')
    expect(staff.container.textContent).not.toContain('Send to manager')
    staff.unmount()

    const manager = renderClock({ isManager: true })
    await manager.flush()
    expect(manager.container.textContent).not.toContain('Request a time change')
    expect(manager.container.textContent).toContain('correct the hours in Time clock')
    expect(manager.container.querySelector('details.attendance-hours-compact')?.open).toBe(false)
    manager.unmount()
  })

  it('does not offer a time change for an old closed entry', async () => {
    settingsMock.mockResolvedValue({ venue_lat: null, venue_lng: null, radius_m: 50, late_grace_minutes: 10 })
    entriesMock.mockResolvedValue([{
      id: 'entry-old',
      employee_id: 'emp-1',
      clock_in_at: '2020-01-01T08:00:00Z',
      clock_out_at: '2020-01-01T16:00:00Z',
      status: 'closed',
    }])
    const view = renderClock()
    await view.flush()
    expect(view.container.textContent).not.toContain('Request a time change')
    view.unmount()
  })

  it('shows a neutral loading line, not "No shift today" or the venue warning, while loading', async () => {
    settingsMock.mockImplementation(() => new Promise(() => {}))
    const view = renderClock()
    await view.flush()
    expect(view.container.textContent).not.toMatch(/No shift today|Venue location is not set/)
    expect(view.container.querySelector('.data-pending-line')).not.toBeNull()
    view.unmount()
  })

  it('shows the load error with a Retry button that reloads', async () => {
    settingsMock.mockRejectedValueOnce(new Error('timeout'))
    const view = renderClock()
    await view.flush()
    const retry = view.container.querySelector('.data-pending-retry')
    expect(retry).not.toBeNull()
    const calls = settingsMock.mock.calls.length
    await act(async () => { retry.click() })
    expect(settingsMock.mock.calls.length).toBe(calls + 1)
    view.unmount()
  })

  it('routes clock-in to the note request when no venue pin is set', async () => {
    settingsMock.mockResolvedValue({ venue_lat: null, venue_lng: null, radius_m: 50, require_location: true })
    const view = renderClock()
    await view.flush()
    await act(async () => { view.container.querySelector('.attendance-action-in').click() })
    // No silent stamp with empty coordinates: the note form opens instead.
    expect(clockInMock).not.toHaveBeenCalled()
    expect(view.container.querySelector('textarea')).not.toBeNull()
    expect(view.container.textContent).toContain('Send to manager')
    view.unmount()
  })

  it('clocks in directly with no GPS when the location check is off', async () => {
    settingsMock.mockResolvedValue({ venue_lat: 35, venue_lng: 33, radius_m: 50, require_location: false })
    clockInMock.mockResolvedValue({ ok: true, is_late: false, pending_approval: false })
    const getCurrentPosition = vi.fn()
    navigator.geolocation = { getCurrentPosition }
    const view = renderClock()
    await view.flush()
    await act(async () => { view.container.querySelector('.attendance-action-in').click() })
    await view.flush()
    expect(getCurrentPosition).not.toHaveBeenCalled()
    expect(view.container.textContent).not.toContain('I agree')
    expect(clockInMock).toHaveBeenCalledWith(expect.objectContaining({ lat: null, lng: null, note: null }))
    view.unmount()
  })

  it('sends consent "Not now" to the note form instead of a dead end', async () => {
    settingsMock.mockResolvedValue({ venue_lat: 35, venue_lng: 33, radius_m: 50, require_location: true })
    const view = renderClock()
    await view.flush()
    await act(async () => { view.container.querySelector('.attendance-action-in').click() })
    const notNow = [...view.container.querySelectorAll('button')].find((b) => b.textContent.includes('Not now'))
    expect(notNow).toBeTruthy()
    await act(async () => { notNow.click() })
    expect(clockInMock).not.toHaveBeenCalled()
    expect(view.container.querySelector('textarea')).not.toBeNull()
    expect(view.container.textContent).toContain('Send a note to your manager instead')
    view.unmount()
  })
})

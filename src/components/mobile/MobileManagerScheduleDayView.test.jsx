/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileManagerScheduleDayView } from './MobileManagerScheduleDayView'
import { createEmptyAvailabilityWeek, setAvailabilityForDay } from '../../lib/employeeAvailabilityUtils'

vi.mock('../../services/availabilityService', () => ({
  getWorkspaceScheduleAvailabilityByEmployee: vi.fn(async () => ({
    byEmployeeId: {
      'emp-1': {
        hasSubmitted: true,
        week: setAvailabilityForDay(createEmptyAvailabilityWeek(), 'thursday', {
          status: 'UNAVAILABLE',
        }),
      },
      'emp-2': {
        hasSubmitted: true,
        week: setAvailabilityForDay(createEmptyAvailabilityWeek(), 'thursday', {
          status: 'PREFERRED', startTime: '17:00', endTime: '23:00',
        }),
      },
    },
    loadFailed: false,
  })),
}))

vi.mock('../../services/leaveService', () => ({
  fetchApprovedLeaveForWorkspace: vi.fn(async () => [{
    employeeId: 'emp-2', status: 'approved',
    startDate: '2026-11-26', endDate: '2026-11-27',
  }]),
}))

const sections = [
  { id: 'today', label: 'Today' },
  { id: 'members', label: 'People' },
  { id: 'schedule', label: 'Schedule' },
]

function renderDay(props = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const onSectionChange = props.onSectionChange ?? vi.fn()
  act(() => {
    root.render(createElement(MobileManagerScheduleDayView, {
      dateKey: '2026-11-26',
      todayKey: '2026-11-26',
      shifts: [],
      sections,
      activeSection: 'schedule',
      onSectionChange,
      ...props,
    }))
  })
  return {
    container,
    onSectionChange,
    cleanup() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

describe('phone day schedule', () => {
  it('keeps Today and People reachable when the day has no shifts', () => {
    const view = renderDay()
    expect(view.container.textContent).toContain('No shifts on this day.')
    const tabs = [...view.container.querySelectorAll('.module-section-tab')].map((tab) => tab.textContent)
    expect(tabs).toEqual(['Today', 'People', 'Schedule'])
    act(() => {
      view.container.querySelectorAll('.module-section-tab')[1].click()
    })
    expect(view.onSectionChange).toHaveBeenCalledWith('members')
    view.cleanup()
  })

  it('shows day-off and leave markers for the day to managers', async () => {
    const view = renderDay({
      canEdit: true,
      workspaceId: 'ws-1',
      employees: [
        { id: 'emp-1', name: 'Alex Rivera' },
        { id: 'emp-2', name: 'Maria Ioannou' },
      ],
    })
    await act(async () => { await Promise.resolve() })
    await act(async () => { await Promise.resolve() })

    expect(view.container.textContent).toContain('Staff availability')
    expect(view.container.textContent).toContain('Alex Rivera')
    expect(view.container.textContent).toContain('Day off')
    expect(view.container.textContent).toContain('Maria Ioannou')
    expect(view.container.textContent).toContain('Leave')
    view.cleanup()
  })
})

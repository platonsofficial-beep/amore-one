/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { MobileLeaveView } from './MobileLeaveView'

const year = new Date().getFullYear()

vi.mock('../../services/availabilityService', () => ({
  resolveEmployeeWorkspaceId: vi.fn(async () => 'ws-1'),
}))

vi.mock('../../services/leaveService', () => ({
  fetchEmployeeAnnualLeaveDays: vi.fn(async () => 25),
  fetchEmployeeLeaveHistory: vi.fn(async () => [
    {
      id: 'leave-1',
      leaveType: 'vacation',
      status: 'approved',
      startDate: `${year}-07-10`,
      endDate: `${year}-07-14`,
    },
    {
      id: 'leave-2',
      leaveType: 'vacation',
      status: 'pending',
      startDate: `${year}-08-01`,
      endDate: `${year}-08-03`,
    },
  ]),
  withdrawLeaveRequest: vi.fn(async () => ({})),
}))

vi.mock('../team/RequestLeaveModal', () => ({
  RequestLeaveModal: () => null,
  leaveTypeLabel: (type) => (type === 'vacation' ? 'Vacation' : type),
}))

describe('MobileLeaveView', () => {
  it('shows entitlement, used and remaining days plus own requests', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(MobileLeaveView, { employeeId: 'emp-1' }))
    })
    await act(async () => {
      await Promise.resolve()
    })
    await act(async () => {
      await Promise.resolve()
    })

    const values = Array.from(
      container.querySelectorAll('.mobile-leave-balance-value'),
    ).map((node) => node.textContent)
    expect(values).toEqual(['25', '5', '20'])
    expect(container.textContent).toContain('Days entitled')
    expect(container.textContent).toContain('Days remaining')
    expect(container.textContent).toContain('Pending approval: 3 days')
    expect(container.textContent).toContain('Request Leave')
    expect(container.textContent).toContain('Withdraw request')

    act(() => root.unmount())
    container.remove()
  })

  it('asks to link the employee profile when unlinked', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(MobileLeaveView, { employeeId: '', needsEmployeeLink: true }))
    })

    expect(container.textContent).toContain('Link your employee profile to manage leave.')

    act(() => root.unmount())
    container.remove()
  })
})

/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { TeamPeopleView } from './TeamPeopleView'

const year = new Date().getFullYear()

vi.mock('../../services/leaveService', () => ({
  fetchEmployeeLeaveHistory: vi.fn(async () => [
    {
      id: 'leave-1', leaveType: 'vacation', status: 'approved',
      startDate: `${year}-08-10`, endDate: `${year}-08-16`,
    },
    {
      id: 'leave-2', leaveType: 'vacation', status: 'pending',
      startDate: `${year}-12-01`, endDate: `${year}-12-03`,
    },
  ]),
}))

const EMPLOYEE = {
  id: 'emp-1',
  name: 'Alex Rivera',
  department: 'Service',
  primaryPosition: 'Waiter',
  status: 'Working',
  hireDate: '2025-01-10',
  salary: '2000',
  annualLeaveDays: 20,
  weeklyHours: '40',
  phone: '+35700000000',
  email: 'alex@example.com',
  emergencyContact: 'Not provided',
  notes: 'No notes yet.',
}

async function renderDrawer(canViewSalary) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(TeamPeopleView, {
      employees: [EMPLOYEE],
      rosterEmployees: [EMPLOYEE],
      totalEmployeeCount: 1,
      selectedEmployee: EMPLOYEE,
      onSelectEmployee: vi.fn(),
      onOpenAddEmployee: vi.fn(),
      onOpenEditEmployee: vi.fn(),
      onRequestDeleteEmployee: vi.fn(),
      activeFilter: 'All',
      onFilterChange: vi.fn(),
      isLoading: false,
      workspaceId: 'ws-1',
      canViewSalary,
    }))
  })
  await act(async () => { await Promise.resolve() })
  return {
    container,
    cleanup() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

describe('employee profile leave balance', () => {
  it('shows entitled, used, remaining and pending under the salary privacy gate', async () => {
    const view = await renderDrawer(true)
    expect(view.container.textContent).toContain('Leave balance')
    expect(view.container.textContent).toContain('Days entitled: 20')
    expect(view.container.textContent).toContain('Days used: 7')
    expect(view.container.textContent).toContain('Days remaining: 13')
    expect(view.container.textContent).toContain('Pending approval: 3')
    view.cleanup()
  })

  it('hides the balance when salary is not visible', async () => {
    const view = await renderDrawer(false)
    expect(view.container.textContent).not.toContain('Days entitled')
    expect(view.container.textContent).not.toContain('Days remaining')
    view.cleanup()
  })
})

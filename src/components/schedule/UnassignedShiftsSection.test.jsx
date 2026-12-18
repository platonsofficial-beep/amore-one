/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n'
import { UnassignedShiftsSection } from './UnassignedShiftsSection'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root

function render(props) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(createElement(UnassignedShiftsSection, props))
  })
  return container
}

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  setLocale('en')
})

const shifts = [
  { id: 'u1', employeeId: null, date: '2026-12-21', startTime: '18:00', endTime: '02:00', role: 'Bartender', area: 'Bar' },
  { id: 'a1', employeeId: 'e1', date: '2026-12-21', startTime: '10:00', endTime: '18:00', role: 'Server', area: 'Floor' },
]

describe('UnassignedShiftsSection', () => {
  it('lists only unassigned shifts with day, time and remedies', () => {
    const onAssignShift = vi.fn()
    const onDeleteShift = vi.fn()
    const el = render({ shifts, onAssignShift, onDeleteShift })

    expect(el.textContent).toContain('Unassigned shifts')
    expect(el.textContent).toContain('18:00')
    expect(el.textContent).toContain('Bartender')
    expect(el.querySelectorAll('.schedule-unassigned-row')).toHaveLength(1)

    const buttons = [...el.querySelectorAll('button')]
    act(() => buttons.find((button) => button.textContent.includes('Assign employee')).click())
    expect(onAssignShift).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }))
    act(() => buttons.find((button) => button.textContent.includes('Delete Shift')).click())
    expect(onDeleteShift).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }))
  })

  it('renders nothing when every shift has an employee', () => {
    const el = render({ shifts: [shifts[1]] })
    expect(el.textContent).toBe('')
  })

  it('speaks Greek when the app language is Greek', () => {
    setLocale('el')
    const el = render({ shifts })
    expect(el.textContent).toContain('Βάρδιες χωρίς ανάθεση')
    expect(el.textContent).toContain('Ανάθεση υπαλλήλου')
    expect(el.textContent).toContain('Διαγραφή')
  })
})

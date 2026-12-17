/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { createEmptyAvailabilityWeek, setAvailabilityForDay } from '../../lib/employeeAvailabilityUtils'
import { ManagerAvailabilityEditor } from './ManagerAvailabilityEditor'

function renderEditor(week, onChangeDay = vi.fn()) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(ManagerAvailabilityEditor, {
      employeeName: 'Alex',
      weekLabel: '13 – 19 Jul',
      week,
      onChangeDay,
      onSave: vi.fn(),
      onClose: vi.fn(),
    }))
  })
  return {
    container,
    onChangeDay,
    cleanup() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

describe('ManagerAvailabilityEditor time fields', () => {
  it('uses 24-hour selects instead of native time inputs and round-trips 09:00 and 23:00', () => {
    let week = setAvailabilityForDay(createEmptyAvailabilityWeek(), 'monday', {
      status: 'AVAILABLE', startTime: '09:00', endTime: '17:00',
    })
    week = setAvailabilityForDay(week, 'wednesday', {
      status: 'PREFERRED', startTime: '17:00', endTime: '23:00',
    })
    const view = renderEditor(week)

    expect(view.container.querySelector('input[type="time"]')).toBeNull()

    const fields = Array.from(view.container.querySelectorAll('.hour-minute-field'))
    expect(fields).toHaveLength(14)
    const mondayStart = fields[0].querySelectorAll('select')
    expect(mondayStart[0].value).toBe('09')
    expect(mondayStart[1].value).toBe('00')
    const wednesdayEnd = fields[5].querySelectorAll('select')
    expect(wednesdayEnd[0].value).toBe('23')
    expect(wednesdayEnd[1].value).toBe('00')

    view.cleanup()
  })

  it('reports hour changes as HH:MM through onChangeDay', () => {
    const view = renderEditor(createEmptyAvailabilityWeek())
    const fields = Array.from(view.container.querySelectorAll('.hour-minute-field'))
    const mondayStart = fields[0].querySelectorAll('select')

    act(() => {
      mondayStart[0].value = '09'
      mondayStart[0].dispatchEvent(new Event('change', { bubbles: true }))
    })
    act(() => {
      mondayStart[1].value = '00'
      mondayStart[1].dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(view.onChangeDay).toHaveBeenCalledWith('monday', { startTime: '09:00' })
    view.cleanup()
  })

  it('labels the unavailable status as Day off', () => {
    const view = renderEditor(createEmptyAvailabilityWeek())
    expect(view.container.textContent).toContain('Day off')
    view.cleanup()
  })
})

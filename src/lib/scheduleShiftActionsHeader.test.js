import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appSource = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8')
const appCss = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')

describe('shift actions header', () => {
  it('shows whose shift it is: employee, date, time and template', () => {
    // Context captured from the tapped cell (template + day).
    expect(appSource).toContain('handleOpenAssignmentActions(shift, row.template, cell.day)')
    expect(appSource).toContain('setShiftActionsContext({')

    const headerStart = appSource.indexOf('drawer-header shift-actions-header')
    expect(headerStart).toBeGreaterThan(-1)
    const header = appSource.slice(headerStart, headerStart + 2200)
    expect(header).toContain('editingAssignmentShift.employees?.full_name')
    expect(header).toContain('editingAssignmentShift.employeeName')
    expect(header).toContain('formatShiftActionsDate(shiftActionsContext?.dateKey || editingAssignmentShift.date)')
    expect(header).toContain('editingAssignmentShift.startTime || shiftActionsContext?.templateStartTime')
    expect(header).toContain('editingAssignmentShift.endTime || shiftActionsContext?.templateEndTime')
    expect(header).toContain('shiftActionsContext?.templateName')
    expect(header).toContain('formatScheduleShiftDisplayName(')
    // The generic title that hid whose shift it was is gone.
    expect(header).not.toContain('t("Shift actions")')
    expect(appCss).toContain('.shift-actions-meta')
  })
})

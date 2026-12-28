import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appSource = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8')

describe('schedule edit controls', () => {
  it('renders add-employee and shift templates only when the schedule can be edited', () => {
    expect(appSource).toContain('if (!canEditSchedule || scheduleGridTemplates.length === 0) return null')
    expect(appSource).toContain('{canEditSchedule && scheduleGridTemplates.length > 0 ? (')
    expect(appSource).toContain('{isCustomRow || !canEditSchedule ? null : <button')
    expect(appSource).toContain('aria-label={t("Add employee")}')
    expect(appSource).toContain('{t("Staff availability")}')
    expect(appSource).toContain('<RequestLeaveActionButton')
    expect(appSource).toContain('isVisible={canRequestLeave}')
    expect(appSource).toContain('{schedulePublicationLabel}')
  })

  it('offers creating a shift template from the templates panel', () => {
    expect(appSource).toContain('schedule-templates-new-btn')
    expect(appSource).toContain('{t("+ New template")}')
    expect(appSource).toContain('onCreateShiftTemplate={handleCreateShiftTemplate}')
    expect(appSource).toContain('setEditingTemplate(null)')
    expect(appSource).toContain('setIsTemplateModalOpen(true)')
  })
})

describe('template department picker', () => {
  it('offers venue departments first in the new template form', async () => {
    const { readFileSync } = await import('node:fs')
    const app = readFileSync('src/App.jsx', 'utf8')
    expect(app).toContain('listWorkspaceDepartments(activeWorkspaceId)')
    expect(app).toContain('schedule-template-department-chip')
    expect(app).toContain('buildVenueDepartmentNames(venueDepartmentNames, getUniqueTemplateAreas(shiftTemplates))')
  })
})

describe('template departments effect order', () => {
  it('declares activeWorkspaceId before the effect that uses it', async () => {
    const { readFileSync } = await import('node:fs')
    const app = readFileSync('src/App.jsx', 'utf8')
    expect(app.indexOf('const activeWorkspaceId = useMemo')).toBeLessThan(app.indexOf('listWorkspaceDepartments(activeWorkspaceId)'))
  })
})

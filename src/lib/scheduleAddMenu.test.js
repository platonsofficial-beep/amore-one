import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appSource = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8')
const appCss = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')

describe('schedule toolbar + menu', () => {
  it('puts a + button beside More with New template and New shift', () => {
    const addMenu = appSource.indexOf('schedule-add-menu-btn')
    const moreMenu = appSource.indexOf("t('More ▾')")
    expect(addMenu).toBeGreaterThan(-1)
    expect(moreMenu).toBeGreaterThan(addMenu)
    expect(appSource).toContain('handleCreateShiftTemplateFromPanel() }} disabled={isSaving}>{t("New template")}')
    expect(appSource).toContain('handleOpenAddShiftForDate(selectedDate) }} disabled={isSaving}>{t("New shift")}')
  })

  it('keeps week actions in More, not Add Shift', () => {
    expect(appSource).not.toContain('>{t("Add Shift")}</button>')
    expect(appSource).toContain('{t("Copy Week")}')
    expect(appSource).toContain('{t("Clear Week")}')
    expect(appSource).toContain('{t("Save as weekly template")}')
  })

  it('keeps Copy to next day in the cell menu, without a Duplicate shift twin', () => {
    expect(appSource).toContain('{t("Copy to next day")}')
    expect(appSource).toContain('{t("Copy to rest of week")}')
    expect(appSource).not.toMatch(/Duplicate\s+shift/)
    expect(appSource).not.toContain('handleDuplicateCellShifts')
  })

  it('shows Draft schedule as a status pill, not a toolbar button', () => {
    expect(appSource).toContain('className={`schedule-status-badge ${schedulePublicationBadgeState}`} role="status"')
    expect(appSource).not.toContain('schedule-status-badge schedule-header-control-surface')
    expect(appCss).toContain('.schedule-status-badge::before')
    expect(appCss).not.toContain('.schedule-header .schedule-status-badge,\n.app-shell.schedule-focus-mode .schedule-staff-availability-summary')
  })
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appSource = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8')
const appCss = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')

describe('template modal close behaviour', () => {
  it('does not close when tapping the empty backdrop, only from the X', () => {
    expect(appSource).toContain('className="employee-modal-backdrop schedule-template-modal-backdrop"')
    expect(appSource).not.toContain('schedule-template-modal-backdrop" onClick')
    // the X is still wired to the close handler
    expect(appSource).toContain('<button type="button" className="icon-btn" onClick={handleCloseTemplateModal} aria-label={t("Close")}>✕</button>')
  })

  it('keeps the header with the X visible while the modal scrolls', () => {
    expect(appCss).toContain('.schedule-template-modal .schedule-compact-modal-header')
    const headerRule = appCss.slice(appCss.indexOf('.schedule-template-modal .schedule-compact-modal-header {'))
    expect(headerRule).toContain('position: sticky')
    expect(headerRule).toContain('top: 0')
  })
})

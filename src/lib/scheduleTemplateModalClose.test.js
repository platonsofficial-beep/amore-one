import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appSource = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8')
const appCss = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')
const safeOverlayCss = readFileSync(resolve(process.cwd(), 'src/safeOverlay.css'), 'utf8')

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

  it('pins the modal to the visual viewport while the keyboard is open', () => {
    // Platon 2026-12-28 landscape: padding-bottom: var(--kb) shot the
    // form above the visible area and clipped the focused field.
    const backdropRule = safeOverlayCss.slice(
      safeOverlayCss.indexOf('body.is-keyboard-open .employee-modal-backdrop:has(.schedule-compact-modal)'),
    )
    expect(backdropRule).toContain('top: var(--vv-top, 0px)')
    expect(backdropRule).toContain('height: var(--vvh, 100dvh)')
    expect(backdropRule).toContain('padding-bottom: 8px')
    const modalRule = safeOverlayCss.slice(
      safeOverlayCss.indexOf('body.is-keyboard-open .employee-modal.schedule-compact-modal'),
    )
    expect(modalRule).toContain('max-height: calc(var(--vvh, 100dvh) - 16px)')
  })

  it('lets required staff be emptied and retyped instead of snapping to 0', () => {
    expect(appSource).toContain('defaultRequiredCount: String(getTemplateDefaultRequiredCount(template))')
    expect(appSource).toContain("defaultRequiredCount: event.target.value.replace(/\\D/g, '').slice(0, 2)")
    expect(appSource).not.toContain('Number(event.target.value) || 0')
    // an entered 0 (or an emptied field) saves as 0, not silently as 1
    expect(appSource).toContain('Number.parseInt(templateForm.defaultRequiredCount, 10)')
    expect(appSource).not.toContain('Number(templateForm.defaultRequiredCount) || 1')
  })
})

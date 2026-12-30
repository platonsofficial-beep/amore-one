import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Platon 2026-12-30 (third video): typing in a form made the page
// oscillate between the field and the top. His choice: keep the form
// stable with the keyboard — no auto-scroll while typing, anywhere,
// and layout reserves frozen while the keyboard is open.
describe('no auto-scroll while typing', () => {
  it('keyboard inset never reveals/scrolls a focused field', () => {
    const src = readFileSync('src/lib/keyboardInset.js', 'utf8')
    expect(src).not.toContain('scheduleSheetReveal')
    expect(src).not.toMatch(/scrollIntoView/)
    expect(src).toMatch(/export function revealFocusedField\(\) \{\s*return false/)
  })

  it('guide never scrolls its target while typing and keeps its reserve', () => {
    const src = readFileSync('src/setupGuide/SetupGuideUI.jsx', 'utf8')
    expect(src).toContain('if (guideMustNotScroll()) return')
    expect(src).toContain('if (typingWithKeyboard()) return true')
    expect(src).toMatch(/if \(keyboard\) return/)
    expect(src).not.toMatch(/if \(!dock \|\| keyboard\)/)
  })

  it('venue-start does not move layout or reveal on keyboard events', () => {
    const src = readFileSync('src/components/auth/VenueStartChoice.jsx', 'utf8')
    expect(src).not.toContain('watchInviteKeyboard')
    expect(src).not.toContain('--venue-start-keyboard')
  })

})

// Platon 2026-12-30 (fourth video, seating form): opening the start-time
// dropdown yanked the page to the top and left the list floating as a
// ghost. Root cause: guide steps are rebuilt every render, and the
// guide scroll effect was keyed on the step OBJECT, so every render
// (keystroke, dropdown open) re-scrolled to the step target.
describe('guide scrolls once per step, never while working', () => {
  it('guide effects depend on primitive step id/target, not the step object', () => {
    const src = readFileSync('src/setupGuide/SetupGuideUI.jsx', 'utf8')
    expect(src).not.toContain('[docked, step, helpOn')
    expect(src).toContain('[docked, stepId, targetKey, helpOn]')
    expect(src).toContain('guideMustNotScroll')
    // Open menu / focused field / dialog all block guide scrolling.
    expect(src).toContain('[aria-expanded="true"]')
    // Interaction cancels a pending guide scroll.
    expect(src).toContain('cancelOnInteract')
  })

  it('anchored menus close on scroll immediately, no grace ghost window', () => {
    const src = readFileSync('src/lib/anchoredMenu.js', 'utf8')
    expect(src).toContain('graceMs = 0')
  })

  it('tab/chip rows scroll sideways only, never scrollIntoView the page', () => {
    for (const file of [
      'src/components/shell/ModuleSectionTabs.jsx',
      'src/components/floor/FloorSeatingSelector.jsx',
    ]) {
      const src = readFileSync(file, 'utf8')
      expect(src).not.toMatch(/\.scrollIntoView\(/)
      expect(src).toContain('scrollLeft +=')
    }
  })

  it('chrome hide/show never transitions layout reserves', () => {
    const css = readFileSync('src/chromeScroll.css', 'utf8')
    expect(css).not.toContain('transition: padding-top')
    expect(css).not.toContain('transition: margin-bottom')
  })
})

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
    expect(src).toContain('if (typingWithKeyboard()) return')
    expect(src).toMatch(/if \(keyboard\) return/)
    expect(src).not.toMatch(/if \(!dock \|\| keyboard\)/)
  })

  it('venue-start does not move layout or reveal on keyboard events', () => {
    const src = readFileSync('src/components/auth/VenueStartChoice.jsx', 'utf8')
    expect(src).not.toContain('watchInviteKeyboard')
    expect(src).not.toContain('--venue-start-keyboard')
  })
})

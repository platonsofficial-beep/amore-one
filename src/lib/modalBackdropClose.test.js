import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Platon rule (2026-12-27, whole app): modals/sheets close only via
// X/Cancel, never by tapping the empty backdrop. Pure menus, pickers
// and the command palette are exempt — they have no form to lose.
const MENU_PICKER_ALLOWLIST = [
  'command-palette-backdrop',
  'floor-plan-context-backdrop',
  'chat-row-menu-backdrop',
  'host-status-picker-backdrop',
  'phone-country-picker-backdrop',
  'schedule-card-action-menu-backdrop',
  'stock-item-more-menu-backdrop',
  'stock-catalog-more-backdrop',
  'stock-storage-detail-more-backdrop',
  'mobile-host-date-picker-backdrop',
  'mobile-host-status-menu-backdrop',
  'host-quick-create-time-picker-backdrop',
]

function jsxFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return jsxFiles(path)
    return entry.name.endsWith('.jsx') && !entry.name.includes('.test.') ? [path] : []
  })
}

function openingTags(source) {
  const tags = []
  const re = /<(div|button)\b/g
  let match
  while ((match = re.exec(source))) {
    let depth = 0
    let quote = null
    let i = match.index
    for (; i < source.length; i += 1) {
      const c = source[i]
      if (quote) {
        if (c === quote && source[i - 1] !== '\\') quote = null
      } else if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth += 1
      else if (c === '}') depth -= 1
      else if (c === '>' && depth === 0) break
    }
    tags.push(source.slice(match.index, i + 1))
  }
  return tags
}

describe('modal backdrop close rule', () => {
  it('no modal/sheet backdrop closes on tap', () => {
    const offenders = []
    for (const file of jsxFiles(resolve(process.cwd(), 'src'))) {
      const source = readFileSync(file, 'utf8')
      for (const tag of openingTags(source)) {
        if (!tag.includes('backdrop') || !tag.includes('onClick')) continue
        if (MENU_PICKER_ALLOWLIST.some((name) => tag.includes(name))) continue
        offenders.push(`${file}: ${tag.replace(/\s+/g, ' ').slice(0, 120)}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('modal/sheet headers stick so the X stays visible', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')
    expect(css).toContain('.employee-modal .drawer-header')
    expect(css).toContain('.mobile-sheet .mobile-sheet-header')
    const chatCss = readFileSync(resolve(process.cwd(), 'src/components/chat/chat.css'), 'utf8')
    expect(chatCss).toContain('.chat-sheet .chat-sheet-close')
  })
})

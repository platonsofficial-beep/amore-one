/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { TopHeaderIcon } from './TopHeaderIcon'
import { ChatHeaderButton } from '../chat/ChatHeaderButton'
import { HelpModeToggle } from '../../help/HelpMode'

describe('top header icons', () => {
  it('chat, help and bell are design SVGs, not emoji', () => {
    const c=document.createElement('div'); document.body.appendChild(c); const r=createRoot(c)
    act(()=>r.render(createElement('div',null,createElement(ChatHeaderButton,{unread:12}),createElement(HelpModeToggle),createElement(TopHeaderIcon,{name:'bell'}))))
    expect(c.querySelectorAll('svg.top-header-icon')).toHaveLength(3)
    expect(c.textContent).not.toMatch(/💬|🔔/)
    expect(c.querySelector('.notification-bell-badge').textContent).toBe('9+')
    act(()=>r.unmount()); c.remove()
  })
  it('equal circles with 8px gaps and lowered safe top preserved', () => {
    const css=readFileSync(resolve(process.cwd(),'src/App.css'),'utf8')
    const help=readFileSync(resolve(process.cwd(),'src/help/helpMode.css'),'utf8')
    expect(css).toMatch(/\.chat-header-btn,\s*\.notification-bell-btn,\s*\.help-mode-toggle \{[^}]*width: 44px;[^}]*height: 44px;/s)
    expect(css).toContain('right: calc(104px + max(8px,')
    expect(help).toContain('right: calc(52px + max(8px,')
    expect(css).toContain('top: var(--one-top-buttons-top')
    expect(css).toMatch(/\.notification-bell-badge \{[^}]*top: -3px;[^}]*right: -3px;/s)
  })
})

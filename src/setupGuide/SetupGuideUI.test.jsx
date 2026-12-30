/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScreenGuideHost, SetupGuideCoachHost, SetupGuideTodaySlot } from './SetupGuideUI'
import { readSetupProgress, writeSetupProgress } from './setupGuide'
import { readTutorial, setTutorialChoice } from './tutorial'

const USER = 'user-1'
const VENUE = 'venue-1'
const fullProfile = {
  businessName: 'Amore',
  timezone: 'Europe/Nicosia',
  countryCode: 'CY',
  venuePhone: '+357 22000000',
}

let container
let root

function render(element) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(element)
  })
  return container
}

function rerender(element) {
  act(() => {
    root.render(element)
  })
}

function dockTitle() {
  return document.querySelector('.setup-guide-dock h2')?.textContent || ''
}

function buttonByText(text) {
  return [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text)
}

function click(node) {
  act(() => {
    node.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
})

afterEach(() => {
  if (root) {
    act(() => root.unmount())
    root = null
  }
  container?.remove()
  document.body.innerHTML = ''
})

describe('Platon guide walk', () => {
  it('never auto-advances when saved data ticks the step, and Next is always there', () => {
    writeSetupProgress(USER, VENUE, {
      walking: true,
      visitedStepIds: ['welcome'],
    }, localStorage)
    const onOpenStep = vi.fn()
    const host = (profile) => createElement(SetupGuideCoachHost, {
      role: 'owner',
      userId: USER,
      workspaceId: VENUE,
      profile,
      tutorialOn: true,
      onOpenStep,
    })
    render(host({ businessName: 'Amore' }))
    expect(dockTitle()).toBe('First, your venue')
    expect(document.querySelector('.venue-wizard-bar')?.textContent).toContain('2 of 15')
    // Next must be usable before the step is done.
    expect(buttonByText('Next')).toBeTruthy()

    // Saving the venue ticks the step but must not yank the owner onward.
    rerender(host(fullProfile))
    expect(dockTitle()).toBe('First, your venue')

    click(buttonByText('Next'))
    expect(dockTitle()).toBe('Your departments')
    expect(readSetupProgress(USER, VENUE, localStorage).visitedStepIds).toContain('venue')
  })

  it('step 8 card has a direct floor button once seatings are saved', () => {
    writeSetupProgress(USER, VENUE, {
      walking: true,
      visitedStepIds: ['welcome', 'venue', 'team', 'employees', 'roles', 'schedule', 'clock'],
    }, localStorage)
    const onOpenStep = vi.fn()
    render(createElement(SetupGuideCoachHost, {
      role: 'owner',
      userId: USER,
      workspaceId: VENUE,
      profile: fullProfile,
      seatings: [{ id: 'dinner', isActive: true }],
      tutorialOn: true,
      onOpenStep,
    }))
    expect(dockTitle()).toBe('Reservations and online booking')
    const action = buttonByText('Draw your floor')
    expect(action).toBeTruthy()
    onOpenStep.mockClear()
    click(action)
    expect(onOpenStep).toHaveBeenCalledWith(expect.objectContaining({
      id: 'reservations', view: 'reservations', openFloor: true,
    }))
    // Going to the floor does not tick or advance the step.
    expect(dockTitle()).toBe('Reservations and online booking')
    expect(readSetupProgress(USER, VENUE, localStorage).visitedStepIds).not.toContain('reservations')
  })

  it('opens the instructions expanded on every step, even after collapsing', () => {
    // Old "seen once" flag must not keep them closed any more.
    localStorage.setItem('one.setupCoach.detailsSeen', '1')
    writeSetupProgress(USER, VENUE, {
      walking: true,
      visitedStepIds: ['welcome'],
    }, localStorage)
    render(createElement(SetupGuideCoachHost, {
      role: 'owner',
      userId: USER,
      workspaceId: VENUE,
      profile: { businessName: 'Amore' },
      tutorialOn: true,
      onOpenStep: vi.fn(),
    }))
    const info = () => document.querySelector('.setup-guide-dock-info')
    expect(info().getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('.setup-guide-dock p')?.textContent).toBeTruthy()

    click(info())
    expect(info().getAttribute('aria-expanded')).toBe('false')

    click(buttonByText('Next'))
    expect(dockTitle()).toBe('Your departments')
    expect(info().getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('.setup-guide-dock p')?.textContent).toBeTruthy()
  })

  it('stays closed after skip/dismiss on remount, screen guide included', () => {
    writeSetupProgress(USER, VENUE, {
      skipped: true,
      paused: true,
      dismissed: true,
      walking: false,
      visitedStepIds: ['welcome'],
    }, localStorage)
    setTutorialChoice(USER, VENUE, 'yes', localStorage)
    render(createElement('div', null,
      createElement(SetupGuideCoachHost, {
        role: 'owner',
        userId: USER,
        workspaceId: VENUE,
        tutorialOn: true,
        onOpenStep: vi.fn(),
      }),
      createElement(ScreenGuideHost, {
        role: 'owner',
        userId: USER,
        workspaceId: VENUE,
        screenId: 'today',
      }),
    ))
    expect(document.querySelector('.setup-guide-dock')).toBeNull()
    expect(document.querySelector('.setup-guide-coach')).toBeNull()
  })

  it('Continue setup resumes at the first unfinished step and counts x of 15', () => {
    writeSetupProgress(USER, VENUE, {
      paused: true,
      dismissed: true,
      visitedStepIds: ['welcome', 'venue'],
      skippedStepIds: ['team'],
    }, localStorage)
    const onOpenStep = vi.fn()
    render(createElement(SetupGuideTodaySlot, {
      role: 'owner',
      userId: USER,
      workspaceId: VENUE,
      todayKey: '2026-12-28',
      profile: fullProfile,
      tutorialOn: true,
      onOpenStep,
    }))
    expect(document.querySelector('.setup-guide-count')?.textContent).toContain('2 of 15')
    click(buttonByText('Continue setup'))
    expect(onOpenStep).toHaveBeenCalledTimes(1)
    expect(onOpenStep.mock.calls[0][0].id).toBe('employees')
    const progress = readSetupProgress(USER, VENUE, localStorage)
    expect(progress.walking).toBe(true)
    expect(progress.dismissed).toBe(false)
    expect(progress.visitedStepIds).toEqual(['welcome', 'venue'])
  })

  it('skipping the per-screen guide turns it off instead of popping up next screen', () => {
    setTutorialChoice(USER, VENUE, 'yes', localStorage)
    render(createElement(ScreenGuideHost, {
      role: 'staff',
      userId: USER,
      workspaceId: VENUE,
      screenId: 'today',
    }))
    expect(document.querySelector('.setup-guide-coach')).toBeTruthy()
    click(buttonByText('Skip the tour'))
    expect(readTutorial(USER, VENUE, localStorage).choice).toBe('no')
    expect(document.querySelector('.setup-guide-coach')).toBeNull()
  })

  it('shows nothing before the user and venue ids are known', () => {
    render(createElement(SetupGuideCoachHost, {
      role: 'owner',
      userId: '',
      workspaceId: '',
      tutorialOn: true,
      onOpenStep: vi.fn(),
    }))
    expect(document.querySelector('.setup-guide-dock')).toBeNull()
    expect(localStorage.length).toBe(0)
  })
})

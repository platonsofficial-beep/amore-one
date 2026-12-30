import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n/i18n'
import { useHelpModeEnabled } from '../help/HelpMode'
import { usePublishedFloorPlan } from '../lib/PublishedFloorPlanContext'
import {
  localDateKey,
  nextDateKey,
  nextWizardStep,
  readSetupProgress,
  shouldAutoOpenSetupGuide,
  readStaffTourProgress,
  readStockTourProgress,
  shouldShowSetupChecklist,
  shouldShowStaffTour,
  setupGuideAudience,
  setupProgressCounts,
  shouldShowStockTour,
  useSetupCoachStep,
  visibleSetupSteps,
  visibleStaffTourSteps,
  visibleStockTourSteps,
  wizardStepNumber,
  withSetupDone,
  writeSetupProgress,
  writeStaffTourProgress,
  writeStockTourProgress,
} from './setupGuide'
import {
  markScreenSeen,
  readTutorial,
  replayTutorial,
  screenGuide,
  setTutorialChoice,
} from './tutorial'
import './SetupGuide.css'

function storage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

// Guide state is stored per user and venue. Before both ids are known the
// guide must stay closed: anything shown or saved under a placeholder key
// would be forgotten once the real ids arrive, so a skipped tour would
// reappear after reload.
function hasGuideIds(userId, workspaceId) {
  return Boolean(`${userId ?? ''}`.trim() && `${workspaceId ?? ''}`.trim())
}

function saveSetupProgress(userId, workspaceId, next) {
  const merged = { ...readSetupProgress(userId, workspaceId, storage()), ...next }
  const stored = writeSetupProgress(userId, workspaceId, merged, storage())
  window.dispatchEvent(new Event('one-setup-progress'))
  return stored
}

export function PlatonGuide({ compact = false }) {
  return (
    <span className={`platon-guide${compact ? ' is-compact' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 64 64" role="img">
        <circle cx="32" cy="32" r="30" className="platon-guide-bg" />
        <circle cx="32" cy="27" r="13" className="platon-guide-face" />
        <path d="M19 25c2-9 8-13 13-13s11 4 13 13c-4-4-8-6-13-6s-9 2-13 6Z" className="platon-guide-hair" />
        <circle cx="27" cy="28" r="1.8" className="platon-guide-eye" />
        <circle cx="37" cy="28" r="1.8" className="platon-guide-eye" />
        <path d="M26 34c2 2.4 4 3.4 6 3.4s4-1 6-3.4" className="platon-guide-smile" />
        <path d="M14 56c3-8 10-12 18-12s15 4 18 12" className="platon-guide-shirt" />
      </svg>
      <span className="platon-guide-name">{t('Platon')}</span>
    </span>
  )
}

function bottomNavBox() {
  const nav = document.querySelector('.mobile-bottom-nav')
  if (!nav) return null
  const rect = nav.getBoundingClientRect()
  if (rect.width < 8 || rect.height < 8) return null
  return rect
}

function coachWidth() {
  const landscape = window.innerWidth > window.innerHeight
  const max = landscape ? 420 : 360
  return Math.min(max, window.innerWidth - 24)
}

function coachFloor() {
  const viewHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight
  const nav = bottomNavBox()
  const navTop = nav && nav.top > 0 && nav.top < viewHeight ? nav.top : viewHeight
  return Math.min(navTop, viewHeight) - 8
}

function overlapsBox(a, b) {
  const separatedX = a.right <= b.left || b.right <= a.left
  const separatedY = a.bottom <= b.top || b.bottom <= a.top
  return !separatedX && !separatedY
}

function placeCoach(rect) {
  const margin = 12
  const width = coachWidth()
  const landscape = window.innerWidth > window.innerHeight
  const liveCard = document.querySelector('.setup-guide-coach')
  const liveHeight = liveCard ? Math.ceil(Math.max(liveCard.getBoundingClientRect().height, liveCard.scrollHeight)) : 0
  const cardHeight = Math.max(liveHeight + 8, landscape ? 180 : 280)
  const floor = Math.min(coachFloor(), (window.visualViewport ? window.visualViewport.height : window.innerHeight) - 8)
  const target = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
  const spots = []
  const belowTop = rect.bottom + margin
  const aboveTop = rect.top - cardHeight - margin
  if (landscape) spots.push({ left: window.innerWidth - width - margin, top: Math.max(chromeBottom(), floor - cardHeight) })
  if (belowTop + cardHeight <= floor) spots.push({ left: margin, top: belowTop })
  if (aboveTop >= chromeBottom()) spots.push({ left: margin, top: aboveTop })
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i]
    const maxHeight = floor - spot.top
    if (maxHeight < cardHeight) continue
    const card = { left: spot.left, right: spot.left + width, top: spot.top, bottom: spot.top + cardHeight }
    if (card.bottom > floor) continue
    if (overlapsBox(card, target)) continue
    return { left: spot.left, top: spot.top, width, maxHeight }
  }
  const top = chromeBottom()
  return { left: margin, top, width, maxHeight: Math.max(floor - top, 0) }
}

function dockedCoach() {
  const width = coachWidth()
  const live = document.querySelector('.setup-guide-coach')
  const needed = live ? live.scrollHeight + 8 : 200
  const viewHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight
  const floor = Math.min(coachFloor(), viewHeight - 8)
  const top = Math.max(chromeBottom(), floor - needed)
  return {
    left: window.innerWidth > window.innerHeight ? Math.max(12, window.innerWidth - width - 12) : 12,
    top,
    width,
    maxHeight: floor - top,
  }
}

function clippedCoachFix() {
  const coach = document.querySelector('.setup-guide-coach')
  if (!coach || coach.scrollHeight <= coach.clientHeight + 1) return null
  const rect = coach.getBoundingClientRect()
  const viewHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight
  const floor = Math.min(coachFloor(), viewHeight - 8)
  const needed = coach.scrollHeight + 8
  const top = Math.max(chromeBottom(), floor - needed)
  const maxHeight = Math.min(needed, floor - top)
  if (Math.abs(rect.top - top) < 2 && coach.clientHeight + 1 >= maxHeight) return null
  return { top, maxHeight }
}

function usableCoachTarget(node) {
  if (!node || node.closest('.mobile-bottom-nav, .setup-guide-coach, .venue-wizard-bar')) return false
  const rect = node.getBoundingClientRect()
  if (rect.width < 24 || rect.height < 20) return false
  const nav = bottomNavBox()
  if (nav && overlapsBox(rect, nav)) return false
  const viewHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight
  if (rect.top < chromeBottom() - 2 || rect.bottom > viewHeight - 8) return false
  return true
}

function scrollParent(node) {
  let current = node.parentElement
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current)
    const canScroll = (style.overflowY === 'auto' || style.overflowY === 'scroll') && current.scrollHeight > current.clientHeight + 8
    if (canScroll) return current
    current = current.parentElement
  }
  return document.scrollingElement
}

function chromeBottom() {
  let bottom = 8
  const bar = document.querySelector('.venue-wizard-bar')
  if (bar) {
    const rect = bar.getBoundingClientRect()
    if (rect.bottom > bottom) bottom = rect.bottom
  }
  const nav = document.querySelector('.workspace-nav')
  if (nav) {
    const rect = nav.getBoundingClientRect()
    const horizontalStrip = rect.height > 0 && rect.height < 140 && rect.top < 240 && rect.width > 180
    if (horizontalStrip && rect.bottom > bottom) bottom = rect.bottom
  }
  return bottom + 8
}

function viewportBox(node) {
  const rect = node.getBoundingClientRect()
  const vv = window.visualViewport
  const offsetTop = vv ? vv.offsetTop : 0
  const offsetLeft = vv ? vv.offsetLeft : 0
  return {
    top: rect.top - offsetTop,
    left: rect.left - offsetLeft,
    width: rect.width,
    height: rect.height,
    right: rect.right - offsetLeft,
    bottom: rect.bottom - offsetTop,
  }
}

function typingWithKeyboard() {
  const active = document.activeElement
  if (!active || !/^(input|textarea|select)$/i.test(active.tagName || '')) {
    if (!active?.isContentEditable) return false
  }
  return keyboardCoversDock()
}

// The guide may scroll the page ONCE when a step first appears, and
// never while the owner is working: typing, a field focused, or any
// menu/picker/dialog open. Steps are rebuilt on every App render, so
// an effect keyed on the step object re-ran on every keystroke and
// every dropdown open, yanking the page back to the step target at
// the top while the fixed dropdown stayed behind as a ghost
// (Platon 2026-12-30, seating form video).
function guideMustNotScroll() {
  if (typingWithKeyboard()) return true
  const active = document.activeElement
  if (active && (/^(input|textarea|select)$/i.test(active.tagName || '') || active.isContentEditable)) return true
  const open = document.querySelectorAll('[aria-expanded="true"], [role="listbox"], [role="dialog"], [role="menu"]')
  for (let i = 0; i < open.length; i += 1) {
    if (!open[i].closest('.setup-guide-dock, .setup-guide-coach, .venue-wizard-bar')) return true
  }
  return false
}

function revealCoachTarget(node) {
  if (guideMustNotScroll()) return
  const scroller = scrollParent(node)
  if (!scroller) return
  const rect = node.getBoundingClientRect()
  const landscape = window.innerWidth > window.innerHeight
  const desired = Math.max(chromeBottom(), landscape ? 8 : 300)
  const nav = bottomNavBox()
  const limit = (nav ? nav.top : (window.visualViewport ? window.visualViewport.height : window.innerHeight)) - 8
  const tooHigh = rect.top < desired - 2
  const tooLow = rect.bottom > limit
  if (!tooHigh && !tooLow) return
  const horizontal = node.closest('.workspace-nav-links')
  if (horizontal && horizontal.scrollWidth > horizontal.clientWidth + 8) {
    const parentRect = horizontal.getBoundingClientRect()
    horizontal.scrollLeft += rect.left - parentRect.left - 8
  }
  scroller.scrollTop += rect.top - desired
}

export function SetupGuideTodaySlot({
  role = '',
  userId = '',
  workspaceId = '',
  todayKey = '',
  profile = null,
  positions = [],
  seatings = [],
  employees = [],
  shifts = [],
  suppliers = [],
  stockItems = [],
  tasks = [],
  checklists = [],
  announcements = [],
  onOpenStep,
  tutorialOn = false,
}) {
  const floor = usePublishedFloorPlan()
  const [progress, setProgress] = useState(() => readSetupProgress(userId, workspaceId, storage()))
  const steps = withSetupDone(visibleSetupSteps(role), wizardFacts(profile, positions, seatings, floor, {
    employees, shifts, suppliers, stockItems, tasks, checklists, announcements,
  }), progress.visitedStepIds)

  useEffect(() => {
    setProgress(readSetupProgress(userId, workspaceId, storage()))
  }, [userId, workspaceId])

  useEffect(() => {
    const refresh = () => setProgress(readSetupProgress(userId, workspaceId, storage()))
    window.addEventListener('one-setup-progress', refresh)
    return () => window.removeEventListener('one-setup-progress', refresh)
  }, [userId, workspaceId])

  if (!hasGuideIds(userId, workspaceId)) return null
  if (!tutorialOn || !shouldShowSetupChecklist({ steps, progress, todayKey })) return null

  // Same total the wizard bar shows: every step Platon walks, info steps
  // included. Counting only setup tasks here read as x/10 against x/15.
  const { done: doneCount, total: setupTotal } = setupProgressCounts(steps)
  const save = (next) => {
    setProgress(saveSetupProgress(userId, workspaceId, next))
  }
  const openStep = (step) => {
    if (!step) return
    save({ skipped: false, remindAfter: '', replay: false, walking: true, paused: false, dismissed: false })
    window.dispatchEvent(new CustomEvent('one-setup-coach', { detail: step }))
    onOpenStep?.(step)
  }

  return (
    <section className="setup-guide-card" aria-label={t('Set up your venue')}>
      <div className="setup-guide-card-heading">
        <PlatonGuide compact />
        <div>
          <h2>{t('Set up your venue with Platon')}</h2>
          <p>{doneCount === setupTotal
            ? t('You are ready. Finished steps stay ticked.')
            : t('I take you through your real screens, one step at a time.')}
          </p>
        </div>
        <strong className="setup-guide-count">{t('{{done}} of {{total}} done', { done: doneCount, total: setupTotal })}</strong>
      </div>
      {steps.map((step) => (
        <button
          key={step.id}
          type="button"
          className={`setup-guide-step${step.done ? ' is-done' : ''}`}
          onClick={() => openStep(step)}
        >
          <span aria-hidden="true">{step.done ? '✓' : '○'}</span>
          <span>{t(step.titleKey)}</span>
        </button>
      ))}
      <div className="setup-guide-actions">
        <button
          type="button"
          onClick={() => {
            // Resume at the first step that is not done, confirmed or
            // skipped — never back at the welcome step.
            const next = nextWizardStep(steps, '', progress.skippedStepIds, progress.visitedStepIds)
              || steps.find((step) => !step.done && (progress.skippedStepIds || []).includes(step.id))
              || steps[steps.length - 1]
            openStep(next)
          }}
        >
          {t('Continue setup')}
        </button>
        <button
          type="button"
          onClick={() => {
            save({
              skipped: false,
              remindAfter: '',
              replay: false,
              walking: true,
              paused: false,
              dismissed: false,
              skippedStepIds: [],
              visitedStepIds: [],
            })
            const first = steps[0]
            if (!first) return
            window.dispatchEvent(new CustomEvent('one-setup-coach', { detail: first }))
            onOpenStep?.(first)
          }}
        >
          {t('Replay setup')}
        </button>
        <button
          type="button"
          onClick={() => save({
            skipped: true,
            remindAfter: '',
            replay: false,
            walking: false,
            paused: true,
            dismissed: true,
          })}
        >
          {t('Skip setup')}
        </button>
        <button
          type="button"
          onClick={() => save({
            skipped: false,
            remindAfter: nextDateKey(todayKey),
            replay: false,
            walking: false,
            paused: false,
            dismissed: false,
          })}
        >
          {t('Remind me tomorrow')}
        </button>
      </div>
    </section>
  )
}

function wizardFacts(profile, positions, seatings, floor, extra) {
  return {
    profile,
    positions,
    seatings,
    employees: extra.employees,
    shifts: extra.shifts,
    suppliers: extra.suppliers,
    stockItems: extra.stockItems,
    tasks: extra.tasks,
    checklists: extra.checklists,
    announcements: extra.announcements,
    floor: {
      publishedAt: floor?.publishedAt,
      zones: floor?.layout?.zones,
      tables: floor?.layout?.tables,
    },
  }
}

function readWizardPin() {
  if (typeof window === 'undefined') return ''
  if (import.meta.env.VITE_AUTH_DISABLED !== 'true') return ''
  return `${new URLSearchParams(window.location.search).get('setupWizard') ?? ''}`.trim()
}

export function SetupGuideCoachHost({
  role = '',
  userId = '',
  workspaceId = '',
  profile = null,
  positions = [],
  seatings = [],
  employees = [],
  shifts = [],
  suppliers = [],
  stockItems = [],
  tasks = [],
  checklists = [],
  announcements = [],
  tutorialOn = false,
  nameReady = true,
  onOpenStep,
}) {
  const floor = usePublishedFloorPlan()
  const [activeId, setActiveId] = useSetupCoachStep()
  const [progress, setProgress] = useState(() => readSetupProgress(userId, workspaceId, storage()))
  const steps = withSetupDone(visibleSetupSteps(role), wizardFacts(profile, positions, seatings, floor, {
    employees, shifts, suppliers, stockItems, tasks, checklists, announcements,
  }), progress.visitedStepIds)
  const openRef = useRef(onOpenStep)
  openRef.current = onOpenStep

  useEffect(() => {
    setProgress(readSetupProgress(userId, workspaceId, storage()))
  }, [userId, workspaceId])

  useEffect(() => {
    const refresh = () => setProgress(readSetupProgress(userId, workspaceId, storage()))
    window.addEventListener('one-setup-progress', refresh)
    return () => window.removeEventListener('one-setup-progress', refresh)
  }, [userId, workspaceId])

  const save = (next) => {
    const stored = saveSetupProgress(userId, workspaceId, next)
    setProgress(stored)
    return stored
  }

  useEffect(function autostart() {
    if (!tutorialOn || !nameReady || !steps.length) return undefined
    const pin = readWizardPin()
    if (pin) {
      if (activeId) return undefined
      const pinnedId = pin === 'hold' ? 'venue' : pin
      const pinned = steps.find((step) => step.id === pinnedId) || steps[0]
      if (pinned) {
        setActiveId(pinned.id)
        openRef.current?.(pinned)
      }
      return undefined
    }
    if (!hasGuideIds(userId, workspaceId)) return undefined
    if (activeId && !progress.replay) return undefined
    if (!shouldAutoOpenSetupGuide(progress, localDateKey())) return undefined
    // A replay starts clean; a resume continues at the first step that is
    // not done, confirmed with Next, or skipped — also after a reload.
    const skippedStepIds = progress.replay ? [] : progress.skippedStepIds
    const visitedStepIds = progress.replay ? [] : progress.visitedStepIds
    const first = nextWizardStep(steps, '', skippedStepIds, visitedStepIds)
    if (!first) {
      if (progress.walking || progress.replay) {
        save({ walking: false, paused: true, dismissed: true, replay: false, skippedStepIds, visitedStepIds })
      }
      return undefined
    }
    if (!progress.walking || progress.replay) {
      save({
        skipped: false,
        paused: false,
        dismissed: false,
        walking: true,
        replay: false,
        remindAfter: '',
        skippedStepIds,
        visitedStepIds,
      })
    }
    setActiveId(first.id)
    openRef.current?.(first)
    return undefined
    // steps is rebuilt every render; the activeId and progress guards above
    // are what keep this from restarting a walk already on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutorialOn, nameReady, steps, progress, activeId, userId, workspaceId])

  // No auto-advance: saved data ticking a step must never yank the owner to
  // the next screen while they are still working on this one. Next and Skip
  // are the only ways the walk moves.

  const pin = readWizardPin()
  const guideOpen = Boolean(activeId) && (Boolean(pin) || shouldAutoOpenSetupGuide(progress, localDateKey()))
  const index = wizardStepNumber(steps, guideOpen ? activeId : '')

  function followingStep() {
    const current = steps.findIndex((step) => step.id === activeId)
    return current >= 0 ? steps[current + 1] || null : null
  }

  function moveTo(next) {
    if (!next) {
      setActiveId('')
      return
    }
    setActiveId(next.id)
    onOpenStep?.(next)
  }

  return (
    <>
      {guideOpen && index ? (
        <VenueWizardBar step={index} total={steps.length} done={steps.filter((step) => step.done).length} />
      ) : null}
      <SetupCoachMount
        activeId={guideOpen ? activeId : ''}
        steps={steps}
        onActive={setActiveId}
        onOpenStep={onOpenStep}
        tourId="setup"
        docked
        dismissLabel="Skip this step"
        continueLabel="Finish setup later"
        onAdvance={() => {
          // Next is the owner confirming this step: tick it and move on,
          // whether or not saved data already proves it.
          const visitedStepIds = [...new Set([...(progress.visitedStepIds || []), activeId].filter(Boolean))]
          const next = followingStep()
          save({
            visitedStepIds,
            walking: Boolean(next),
            paused: !next,
            dismissed: !next,
            replay: false,
          })
          moveTo(next)
        }}
        onDismiss={() => {
          const skippedStepIds = [...new Set([...(progress.skippedStepIds || []), activeId].filter(Boolean))]
          const next = followingStep()
          save({
            skippedStepIds,
            walking: Boolean(next),
            paused: !next,
            dismissed: !next,
            replay: false,
          })
          moveTo(next)
        }}
        onFinish={() => {
          save({ walking: false, paused: true, dismissed: true, replay: false })
          setActiveId('')
        }}
      />
    </>
  )
}

function VenueWizardBar({ step, total, done = 0 }) {
  const [top, setTop] = useState(0)
  useEffect(() => {
    const banner = document.querySelector('.subscription-banner')
    const height = banner ? Math.round(banner.getBoundingClientRect().height) : 0
    setTop(height)
  }, [])
  return createPortal(
    <div className="venue-wizard-bar" role="status" style={{ top }}>
      <PlatonGuide compact />
      <span>{t('Step {{step}} of {{total}}', { step, total })}</span>
      <span className="venue-wizard-track" aria-hidden="true">
        <span style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </span>
    </div>,
    document.body,
  )
}

function coachTargets(step) {
  if (Array.isArray(step.targets) && step.targets.length) return step.targets
  return [step.target, step.fallbackTarget].filter(Boolean)
}

function keyboardCoversDock() {
  const viewport = window.visualViewport
  if (!viewport) return false
  return window.innerHeight - viewport.height > 140
}

function clearSetupTarget() {
  const marked = document.querySelectorAll('.is-setup-target')
  for (let i = 0; i < marked.length; i += 1) marked[i].classList.remove('is-setup-target')
}

function scrollTargetBelowChrome(node) {
  if (guideMustNotScroll()) return
  const scroller = scrollParent(node)
  if (!scroller || !node) return
  const rect = node.getBoundingClientRect()
  const desired = chromeBottom() + 12
  const dock = document.querySelector('.setup-guide-dock')
  const nav = bottomNavBox()
  const limit = (dock ? dock.getBoundingClientRect().top : (nav ? nav.top : window.innerHeight)) - 12
  const tooHigh = rect.top < desired - 2
  const tooLow = rect.bottom > limit
  if (!tooHigh && !tooLow) return
  const horizontal = node.closest('.workspace-nav-links')
  if (horizontal && horizontal.scrollWidth > horizontal.clientWidth + 8) {
    const parentRect = horizontal.getBoundingClientRect()
    horizontal.scrollLeft += rect.left - parentRect.left - 8
  }
  scroller.scrollTop += rect.top - desired
}

function syncSetupDockChrome(dock, keyboard) {
  const root = document.documentElement
  const shell = document.querySelector('.app-shell')
  if (!dock) {
    shell?.classList.remove('has-setup-dock')
    root.style.removeProperty('--setup-dock-space')
    root.style.removeProperty('--setup-dock-nav')
    return
  }
  // Keyboard open: the dock hides visually, but its space reserve on
  // the scroller stays exactly as it was. Removing it shrank the
  // scroller's bottom padding mid-typing, the browser clamped
  // scrollTop, and the form jumped toward the top (Platon 2026-12-30).
  if (keyboard) return
  const nav = bottomNavBox()
  const navSpace = nav ? Math.max(0, window.innerHeight - nav.top) : 0
  const height = Math.ceil(dock.getBoundingClientRect().height)
  shell?.classList.add('has-setup-dock')
  root.style.setProperty('--setup-dock-nav', `${navSpace}px`)
  root.style.setProperty('--setup-dock-space', `${height + 8}px`)
}

function SetupDock({
  step,
  dismissLabel,
  continueLabel,
  onDismiss,
  onFinish,
  onNext,
  onAction,
  showNext,
}) {
  const dockRef = useRef(null)
  // Platon (2026-12-28): every page/step opens with his instructions
  // already expanded, as if the i button was pressed. He can still
  // collapse them; the next step opens them again.
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [keyboard, setKeyboard] = useState(false)

  useEffect(function openSpeechOnEveryStep() {
    setDetailsOpen(true)
  }, [step.id])

  useEffect(function watchKeyboard() {
    function read() {
      setKeyboard(keyboardCoversDock())
    }
    read()
    window.visualViewport?.addEventListener('resize', read)
    window.visualViewport?.addEventListener('scroll', read)
    window.addEventListener('resize', read)
    return function cleanup() {
      window.visualViewport?.removeEventListener('resize', read)
      window.visualViewport?.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
    }
  }, [])

  useEffect(function reserveDockSpace() {
    const dock = dockRef.current
    function apply() {
      syncSetupDockChrome(dock, keyboard)
    }
    apply()
    const observer = dock && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null
    if (dock && observer) observer.observe(dock)
    window.addEventListener('resize', apply)
    return function cleanup() {
      if (observer) observer.disconnect()
      window.removeEventListener('resize', apply)
      syncSetupDockChrome(null, true)
    }
  }, [keyboard, detailsOpen, step.id])

  const title = t(step.titleKey)
  return (
    <section
      ref={dockRef}
      className={`setup-guide-dock${detailsOpen ? ' is-open' : ''}${keyboard ? ' is-hidden' : ''}`}
      role="region"
      aria-label={title}
    >
      <button
        type="button"
        className="setup-guide-dock-close"
        aria-label={t('Close guide')}
        onClick={onFinish}
      >
        <span aria-hidden="true">×</span>
      </button>
      <div className="setup-guide-dock-row">
        <PlatonGuide compact />
        <h2>{title}</h2>
        <button
          type="button"
          className="setup-guide-dock-info"
          aria-expanded={detailsOpen}
          aria-label={detailsOpen ? t('Hide step details') : t('About this step')}
          onClick={function toggleDetails() { setDetailsOpen(function flip(current) { return !current }) }}
        />
        <div className="setup-guide-dock-actions">
          <button type="button" className="ghost-btn setup-guide-dock-skip" onClick={onDismiss}>
            {t(dismissLabel)}
          </button>
          {continueLabel ? (
            <button type="button" className="setup-guide-dock-later" onClick={onFinish}>
              {t(continueLabel)}
            </button>
          ) : null}
          {step.actionKey && onAction ? (
            <button type="button" className="primary-btn setup-guide-dock-action" onClick={onAction}>
              {t(step.actionKey)}
            </button>
          ) : null}
          {showNext ? (
            <button type="button" className="primary-btn setup-guide-dock-next" onClick={onNext}>
              {t('Next')}
            </button>
          ) : null}
        </div>
      </div>
      {detailsOpen ? <p>{t(step.bodyKey)}</p> : null}
    </section>
  )
}

function SetupCoachMount({
  activeId,
  steps,
  onActive,
  onOpenStep,
  onAdvance,
  onDismiss,
  onFinish,
  dismissLabel = 'Skip this step',
  continueLabel = '',
  tourId = '',
  docked = false,
}) {
  const helpOn = useHelpModeEnabled()
  const [box, setBox] = useState(null)
  const step = steps.find((entry) => entry.id === activeId) ?? null

  const stepId = step?.id || ''
  const targetKey = step ? coachTargets(step).join('|') : ''
  useEffect(() => {
    if (docked || !stepId || helpOn) {
      setBox(null)
      return undefined
    }
    setBox(null)
    const names = targetKey ? targetKey.split('|') : []
    let revealed = false
    let cancelled = false
    const cancelOnInteract = (event) => {
      if (!event.target?.closest?.('.setup-guide-coach, .setup-guide-dock, .venue-wizard-bar')) cancelled = true
    }
    window.addEventListener('pointerdown', cancelOnInteract, { capture: true, passive: true })
    window.addEventListener('touchstart', cancelOnInteract, { capture: true, passive: true })
    window.addEventListener('wheel', cancelOnInteract, { capture: true, passive: true })
    const revealOnce = (node) => {
      if (revealed || cancelled) return
      revealed = true
      revealCoachTarget(node)
    }
    function collect() {
      const nodes = []
      for (let i = 0; i < names.length; i += 1) {
        const found = document.querySelectorAll(`[data-help="${names[i]}"]`)
        for (let n = 0; n < found.length; n += 1) nodes.push(found[n])
      }
      return nodes
    }
    function measure() {
      const nodes = collect()
      const raw = nodes.find(function outsideNav(node) {
        return !node.closest('.mobile-bottom-nav')
      })
      if (!raw) {
        setBox({ stepId, missing: true, card: dockedCoach() })
        return
      }
      if (!usableCoachTarget(raw)) {
        revealOnce(raw)
        setBox(function clearStale(current) {
          const card = current && current.stepId === stepId ? current.card : dockedCoach()
          return { stepId, missing: true, card: card || dockedCoach() }
        })
        return
      }
      const rect = viewportBox(raw)
      const nav = bottomNavBox()
      if (nav && overlapsBox(rect, nav)) {
        revealOnce(raw)
        return
      }
      const card = placeCoach(rect)
      const fix = clippedCoachFix()
      if (fix) {
        card.top = fix.top
        card.maxHeight = fix.maxHeight
      }
      setBox({
        stepId,
        ring: { top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8 },
        card,
      })
    }
    measure()
    const timer = window.setInterval(measure, 200)
    const stop = window.setTimeout(function stopLooking() {
      window.clearInterval(timer)
    }, 5000)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    window.visualViewport?.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('scroll', measure)
    return function cleanup() {
      window.clearInterval(timer)
      window.clearTimeout(stop)
      window.removeEventListener('pointerdown', cancelOnInteract, { capture: true })
      window.removeEventListener('touchstart', cancelOnInteract, { capture: true })
      window.removeEventListener('wheel', cancelOnInteract, { capture: true })
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      window.visualViewport?.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('scroll', measure)
    }
    // Primitive deps only: the step object is rebuilt every render and
    // must never restart this effect (that was the page-jump bug).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docked, stepId, targetKey, helpOn])

  useEffect(() => {
    if (!docked || !stepId || helpOn) {
      clearSetupTarget()
      return undefined
    }
    const names = targetKey ? targetKey.split('|') : []
    let scrolled = false
    let cancelled = false
    const cancelOnInteract = (event) => {
      if (!event.target?.closest?.('.setup-guide-coach, .setup-guide-dock, .venue-wizard-bar')) cancelled = true
    }
    window.addEventListener('pointerdown', cancelOnInteract, { capture: true, passive: true })
    window.addEventListener('touchstart', cancelOnInteract, { capture: true, passive: true })
    window.addEventListener('wheel', cancelOnInteract, { capture: true, passive: true })
    function collect() {
      const nodes = []
      for (let i = 0; i < names.length; i += 1) {
        const found = document.querySelectorAll(`[data-help="${names[i]}"]`)
        for (let n = 0; n < found.length; n += 1) nodes.push(found[n])
      }
      return nodes
    }
    function focusTarget() {
      const nodes = collect()
      const raw = nodes.find(function outsideNav(node) {
        return !node.closest('.mobile-bottom-nav')
      })
      clearSetupTarget()
      if (!raw) return
      raw.classList.add('is-setup-target')
      // Once per step, only until the owner touches anything. Marking
      // the target can repeat; scrolling the page cannot.
      if (!scrolled && !cancelled) {
        scrolled = true
        scrollTargetBelowChrome(raw)
      }
    }
    focusTarget()
    const timer = window.setInterval(focusTarget, 400)
    const stop = window.setTimeout(function stopLooking() {
      window.clearInterval(timer)
    }, 2400)
    window.addEventListener('resize', focusTarget)
    return function cleanup() {
      window.clearInterval(timer)
      window.clearTimeout(stop)
      window.removeEventListener('pointerdown', cancelOnInteract, { capture: true })
      window.removeEventListener('touchstart', cancelOnInteract, { capture: true })
      window.removeEventListener('wheel', cancelOnInteract, { capture: true })
      window.removeEventListener('resize', focusTarget)
      clearSetupTarget()
    }
    // Primitive deps only — see the coach effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docked, stepId, targetKey, helpOn])

  useEffect(function markTour() {
    if (!tourId || typeof document === 'undefined') return undefined
    if (!step || helpOn) {
      if (document.body.dataset.oneActiveTour === tourId) {
        delete document.body.dataset.oneActiveTour
        window.dispatchEvent(new Event('one-tour-idle'))
      }
      return undefined
    }
    document.body.dataset.oneActiveTour = tourId
    window.dispatchEvent(new Event('one-tour-active'))
    return function cleanup() {
      if (document.body.dataset.oneActiveTour === tourId) delete document.body.dataset.oneActiveTour
      window.dispatchEvent(new Event('one-tour-idle'))
    }
  }, [step, helpOn, tourId])

  if (!step || helpOn || typeof document === 'undefined') return null

  const index = steps.findIndex((entry) => entry.id === step.id)
  if (docked) {
    return createPortal(
      <SetupDock
        step={step}
        dismissLabel={dismissLabel}
        continueLabel={continueLabel}
        showNext
        onDismiss={function skipStep() {
          if (onDismiss) onDismiss()
          else onActive('')
        }}
        onFinish={function later() {
          if (onFinish) onFinish()
          else onActive('')
        }}
        onAction={function goStepAction() {
          // Straight to the sub-task the card is asking for (e.g. the
          // floor editor after the seatings are saved), without
          // advancing or ticking the step.
          if (onOpenStep) onOpenStep(step)
        }}
        onNext={function goDockNext() {
          if (onAdvance) {
            onAdvance()
            return
          }
          const following = steps[index + 1] || null
          if (!following) {
            if (onFinish) onFinish()
            else onActive('')
            return
          }
          onActive(following.id)
          window.dispatchEvent(new CustomEvent('one-setup-coach', { detail: following }))
          if (onOpenStep) onOpenStep(following)
        }}
      />,
      document.body,
    )
  }

  const next = steps[index + 1] || null
  const live = box && box.stepId === step.id ? box : null
  const card = live?.card || dockedCoach()
  const cardStyle = {
    top: card.top,
    left: card.left,
    width: card.width,
    maxHeight: card.maxHeight,
  }
  function goNext() {
    if (!next) {
      if (onFinish) onFinish()
      else onActive('')
      return
    }
    onActive(next.id)
    window.dispatchEvent(new CustomEvent('one-setup-coach', { detail: next }))
    if (onOpenStep) onOpenStep(next)
  }

  return createPortal(
    <>
      {live?.ring ? <div className="setup-guide-coach-ring" style={live.ring} /> : null}
      <section className="setup-guide-coach" style={cardStyle} role="dialog" aria-label={t(step.titleKey)}>
        <div className="setup-guide-coach-head"><PlatonGuide compact /><h2>{t(step.titleKey)}</h2></div>
        <p>{t(step.bodyKey)}</p>
        <div className="setup-guide-coach-actions">
          <button
            type="button"
            className="ghost-btn"
            onClick={function skipStep() {
              if (onDismiss) onDismiss()
              else onActive('')
            }}
          >
            {t(dismissLabel)}
          </button>
          {continueLabel ? (
            <button
              type="button"
              className="setup-guide-coach-later"
              onClick={function later() {
                if (onFinish) onFinish()
                else onActive('')
              }}
            >
              {t(continueLabel)}
            </button>
          ) : null}
          {step.actionKey && onOpenStep ? (
            <button type="button" className="primary-btn" onClick={function goCoachAction() { onOpenStep(step) }}>
              {t(step.actionKey)}
            </button>
          ) : null}
          <button type="button" className="primary-btn" onClick={goNext}>
            {t('Next')}
          </button>
        </div>
      </section>
    </>,
    document.body,
  )
}

export function StaffTourHost({
  role = '',
  userId = '',
  workspaceId = '',
  mobile = false,
  onOpenStep,
}) {
  const steps = visibleStaffTourSteps(role, { mobile })
  const [progress, setProgress] = useState(function initialProgress() {
    return readStaffTourProgress(userId, workspaceId, storage())
  })
  if (progress.replay && typeof document !== 'undefined') {
    document.body.dataset.oneActiveTour = 'staff'
  }
  const [activeId, setActiveId] = useState('')
  const startedRef = useRef(false)
  const openRef = useRef(onOpenStep)
  openRef.current = onOpenStep

  useEffect(function loadProgress() {
    setProgress(readStaffTourProgress(userId, workspaceId, storage()))
  }, [userId, workspaceId])

  useEffect(function listenForReplay() {
    function refresh() {
      setProgress(readStaffTourProgress(userId, workspaceId, storage()))
    }
    window.addEventListener('one-staff-tour-progress', refresh)
    return function cleanup() {
      window.removeEventListener('one-staff-tour-progress', refresh)
    }
  }, [userId, workspaceId])

  useEffect(function autostart() {
    if (!hasGuideIds(userId, workspaceId)) return undefined
    if (!progress.replay || !shouldShowStaffTour({ steps, progress })) return undefined
    if (startedRef.current && !progress.replay) return undefined
    startedRef.current = true
    const first = steps[0]
    if (!first) return undefined
    setActiveId(first.id)
    if (openRef.current) openRef.current(first)
    if (progress.replay) {
      setProgress(writeStaffTourProgress(userId, workspaceId, {
        skipped: false,
        replay: false,
        finished: false,
      }, storage()))
    }
    return undefined
  }, [steps, progress, userId, workspaceId])

  function persist(next) {
    const stored = writeStaffTourProgress(userId, workspaceId, next, storage())
    setProgress(stored)
    window.dispatchEvent(new Event('one-staff-tour-progress'))
  }

  return (
    <SetupCoachMount
      activeId={activeId}
      steps={steps}
      onActive={setActiveId}
      onOpenStep={onOpenStep}
      dismissLabel="Skip the tour"
      onDismiss={function skipTour() {
        startedRef.current = true
        persist({ skipped: true, replay: false, finished: false })
        setActiveId('')
      }}
      onFinish={function finishTour() {
        startedRef.current = true
        persist({ skipped: false, replay: false, finished: true })
        setActiveId('')
      }}
      tourId="staff"
    />
  )
}

export function StockTourHost({
  role = '',
  userId = '',
  workspaceId = '',
  activeView = '',
  onOpenStep,
}) {
  const steps = visibleStockTourSteps(role)
  const [progress, setProgress] = useState(function initialProgress() {
    return readStockTourProgress(userId, workspaceId, storage())
  })
  const [activeId, setActiveId] = useState('')
  const [idleTick, setIdleTick] = useState(0)
  const startedRef = useRef(false)
  const openRef = useRef(onOpenStep)
  openRef.current = onOpenStep
  if (progress.replay && typeof document !== 'undefined') {
    document.body.dataset.oneActiveTour = 'stock'
  }

  useEffect(function loadProgress() {
    setProgress(readStockTourProgress(userId, workspaceId, storage()))
  }, [userId, workspaceId])

  useEffect(function listenForReplay() {
    function refresh() {
      setProgress(readStockTourProgress(userId, workspaceId, storage()))
    }
    function bump() {
      setIdleTick((value) => value + 1)
    }
    window.addEventListener('one-stock-tour-progress', refresh)
    window.addEventListener('one-tour-idle', bump)
    return function cleanup() {
      window.removeEventListener('one-stock-tour-progress', refresh)
      window.removeEventListener('one-tour-idle', bump)
    }
  }, [userId, workspaceId])

  useEffect(function autostart() {
    if (!hasGuideIds(userId, workspaceId)) return undefined
    const otherTour = typeof document !== 'undefined' && document.body.dataset.oneActiveTour && document.body.dataset.oneActiveTour !== 'stock'
    const onStock = activeView === 'stock' || progress.replay
    if (!progress.replay || !onStock || otherTour || !shouldShowStockTour({ steps, progress })) return undefined
    if (startedRef.current && !progress.replay) return undefined
    startedRef.current = true
    const first = steps[0]
    if (!first) return undefined
    setActiveId(first.id)
    if (openRef.current) openRef.current(first)
    if (progress.replay) {
      setProgress(writeStockTourProgress(userId, workspaceId, {
        skipped: false,
        replay: false,
        finished: false,
      }, storage()))
    }
    return undefined
  }, [steps, progress, userId, workspaceId, activeView, idleTick])

  function persist(next) {
    const stored = writeStockTourProgress(userId, workspaceId, next, storage())
    setProgress(stored)
    window.dispatchEvent(new Event('one-stock-tour-progress'))
  }

  return (
    <SetupCoachMount
      activeId={activeId}
      steps={steps}
      onActive={setActiveId}
      onOpenStep={onOpenStep}
      dismissLabel="Skip the tour"
      onDismiss={function skipTour() {
        startedRef.current = true
        persist({ skipped: true, replay: false, finished: false })
        setActiveId('')
      }}
      onFinish={function finishTour() {
        startedRef.current = true
        persist({ skipped: false, replay: false, finished: true })
        setActiveId('')
      }}
      tourId="stock"
    />
  )
}

export function replaySetupGuide() {
  window.dispatchEvent(new Event('one-setup-replay'))
}

export function replayStockTour() {
  window.dispatchEvent(new Event('one-stock-tour-replay'))
}

export function SetupGuideReplayButton() {
  return (
    <button type="button" className="setup-guide-replay" onClick={replaySetupGuide}>
      {t('Replay setup guide')}
    </button>
  )
}

function publishTutorial(userId, workspaceId, next) {
  window.dispatchEvent(new CustomEvent('one-tutorial-progress', { detail: next }))
  return next
}

export function TutorialOptIn({ userId = '', workspaceId = '' }) {
  const [progress, setProgress] = useState(function initial() {
    return readTutorial(userId, workspaceId, storage())
  })

  useEffect(function load() {
    setProgress(readTutorial(userId, workspaceId, storage()))
  }, [userId, workspaceId])

  useEffect(function listen() {
    function refresh() {
      setProgress(readTutorial(userId, workspaceId, storage()))
    }
    window.addEventListener('one-tutorial-progress', refresh)
    return function cleanup() {
      window.removeEventListener('one-tutorial-progress', refresh)
    }
  }, [userId, workspaceId])

  if (!hasGuideIds(userId, workspaceId)) return null
  if (progress.choice || typeof document === 'undefined') return null

  function choose(choice) {
    const next = setTutorialChoice(userId, workspaceId, choice, storage())
    setProgress(next)
    publishTutorial(userId, workspaceId, next)
  }

  return createPortal(
    <div className="tutorial-optin-scrim">
      <section className="tutorial-optin" role="dialog" aria-modal="true" aria-labelledby="tutorial-optin-title">
        <PlatonGuide />
        <h2 id="tutorial-optin-title">{t('Hi, I am Platon')}</h2>
        <p>{t('Welcome to ONE. I will help you set up your first venue, step by step on your real screens: your venue, your team, reservations, operations and stock.')}</p>
        <div className="tutorial-optin-actions">
          <button type="button" className="ghost-btn" onClick={function no() { choose('no') }}>{t('No')}</button>
          <button type="button" className="primary-btn" onClick={function yes() { choose('yes') }}>{t('Yes, let us start')}</button>
        </div>
      </section>
    </div>,
    document.body,
  )
}

export function ScreenGuideHost({
  role = '',
  userId = '',
  workspaceId = '',
  screenId = '',
}) {
  const guide = screenGuide(role, screenId)
  const [progress, setProgress] = useState(function initial() {
    return readTutorial(userId, workspaceId, storage())
  })
  const [setupProgress, setSetupProgress] = useState(function initialSetup() {
    return readSetupProgress(userId, workspaceId, storage())
  })
  const [staffProgress, setStaffProgress] = useState(function initialStaff() {
    return readStaffTourProgress(userId, workspaceId, storage())
  })
  const [stockProgress, setStockProgress] = useState(function initialStock() {
    return readStockTourProgress(userId, workspaceId, storage())
  })
  const [activeId, setActiveId] = useState('')

  useEffect(function load() {
    setProgress(readTutorial(userId, workspaceId, storage()))
    setSetupProgress(readSetupProgress(userId, workspaceId, storage()))
    setStaffProgress(readStaffTourProgress(userId, workspaceId, storage()))
    setStockProgress(readStockTourProgress(userId, workspaceId, storage()))
  }, [userId, workspaceId])

  useEffect(function listen() {
    function refresh() {
      setProgress(readTutorial(userId, workspaceId, storage()))
      setSetupProgress(readSetupProgress(userId, workspaceId, storage()))
      setStaffProgress(readStaffTourProgress(userId, workspaceId, storage()))
      setStockProgress(readStockTourProgress(userId, workspaceId, storage()))
    }
    window.addEventListener('one-tutorial-progress', refresh)
    window.addEventListener('one-setup-progress', refresh)
    window.addEventListener('one-staff-tour-progress', refresh)
    window.addEventListener('one-stock-tour-progress', refresh)
    return function cleanup() {
      window.removeEventListener('one-tutorial-progress', refresh)
      window.removeEventListener('one-setup-progress', refresh)
      window.removeEventListener('one-staff-tour-progress', refresh)
      window.removeEventListener('one-stock-tour-progress', refresh)
    }
  }, [userId, workspaceId])

  // Closing, skipping or finishing the setup walk (or skipping the staff /
  // stock tour) must not be followed by Platon popping up again on the next
  // screen. The per-screen guide only runs while no walk was turned away.
  const audience = setupGuideAudience(role)
  const turnedAway = !hasGuideIds(userId, workspaceId)
    || (audience !== 'staff' && audience !== 'none'
      && (setupProgress.dismissed || setupProgress.skipped || setupProgress.paused || setupProgress.walking
        || (setupProgress.remindAfter && localDateKey() < setupProgress.remindAfter)))
    || (audience === 'staff' && staffProgress.skipped)
    || (`${screenId}`.startsWith('stock:') && stockProgress.skipped)

  const seen = Boolean(screenId && progress.seen[screenId])
  useEffect(function yieldToVenueWizard() {
    function sync() {
      const otherTour = document.body.dataset.oneActiveTour && document.body.dataset.oneActiveTour !== 'screen'
      if (otherTour) setActiveId('')
    }
    window.addEventListener('one-tour-active', sync)
    window.addEventListener('one-setup-coach', sync)
    return function cleanup() {
      window.removeEventListener('one-tour-active', sync)
      window.removeEventListener('one-setup-coach', sync)
    }
  }, [])

  useEffect(function openScreen() {
    const otherTour = typeof document !== 'undefined'
      && document.body.dataset.oneActiveTour
      && document.body.dataset.oneActiveTour !== 'screen'
    const nextGuide = screenGuide(role, screenId)
    if (progress.choice !== 'yes' || !nextGuide || seen || otherTour || turnedAway) {
      setActiveId('')
      return undefined
    }
    setActiveId(function keep(current) {
      if (current && nextGuide.steps.some(function match(entry) { return entry.id === current })) return current
      return nextGuide.steps[0]?.id || ''
    })
    return undefined
  }, [progress.choice, seen, screenId, role, turnedAway])

  function remember() {
    const next = markScreenSeen(userId, workspaceId, screenId, storage())
    setProgress(next)
    setActiveId('')
    publishTutorial(userId, workspaceId, next)
  }

  function skipGuide() {
    // Skip means skip: turn the guide off instead of reappearing on the
    // next unseen screen. It can be turned back on in Settings.
    markScreenSeen(userId, workspaceId, screenId, storage())
    const next = setTutorialChoice(userId, workspaceId, 'no', storage())
    setProgress(next)
    setActiveId('')
    publishTutorial(userId, workspaceId, next)
  }

  if (!guide || turnedAway) return null

  return (
    <SetupCoachMount
      activeId={activeId}
      steps={guide.steps}
      onActive={setActiveId}
      dismissLabel="Skip the tour"
      onDismiss={skipGuide}
      onFinish={remember}
      tourId="screen"
    />
  )
}

export function TutorialSettings({ userId = '', workspaceId = '' }) {
  const [progress, setProgress] = useState(function initial() {
    return readTutorial(userId, workspaceId, storage())
  })

  useEffect(function load() {
    setProgress(readTutorial(userId, workspaceId, storage()))
  }, [userId, workspaceId])

  useEffect(function listen() {
    function refresh() {
      setProgress(readTutorial(userId, workspaceId, storage()))
    }
    window.addEventListener('one-tutorial-progress', refresh)
    return function cleanup() {
      window.removeEventListener('one-tutorial-progress', refresh)
    }
  }, [userId, workspaceId])

  function choose(choice) {
    const next = setTutorialChoice(userId, workspaceId, choice, storage())
    setProgress(next)
    publishTutorial(userId, workspaceId, next)
  }

  function replay() {
    const next = replayTutorial(userId, workspaceId, storage())
    setProgress(next)
    publishTutorial(userId, workspaceId, next)
  }

  if (!hasGuideIds(userId, workspaceId)) return null

  return (
    <div className="tutorial-settings" data-help="tutorial.settings">
      <h3>{t('Platon guide')}</h3>
      <p>{t('Platon takes you through your real screens, step by step.')}</p>
      <div className="tutorial-optin-actions">
        <button type="button" className={progress.choice === 'yes' ? 'primary-btn' : 'ghost-btn'} aria-pressed={progress.choice === 'yes'} onClick={function yes() { choose('yes') }}>{t('Yes')}</button>
        <button type="button" className={progress.choice === 'no' ? 'primary-btn' : 'ghost-btn'} aria-pressed={progress.choice === 'no'} onClick={function no() { choose('no') }}>{t('No')}</button>
      </div>
      <button type="button" className="setup-guide-replay" onClick={replay}>{t('Replay guides')}</button>
    </div>
  )
}

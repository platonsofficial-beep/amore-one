import { useEffect, useState } from 'react'
import {
  canAccessHostMobileTasksTab,
  canAccessMobileExpandedModule,
  canAccessModule,
  canAccessTeamSection,
  canManageStock,
  canOpenMobileFullSchedule,
  canUseChat,
} from '../lib/permissions'
import { normalizeWorkspaceRole } from '../lib/membershipRoles'

export const SETUP_GUIDE_STORAGE_PREFIX = 'one.setupGuide.v1'
export const STAFF_TOUR_STORAGE_PREFIX = 'one.staffTour.v1'
export const STOCK_TOUR_STORAGE_PREFIX = 'one.stockTour.v1'

export const VENUE_WIZARD_STEPS = [
  { id: 'welcome', view: 'today', info: true, titleKey: 'Hi, I am Platon', bodyKey: 'Welcome to ONE. I will help you set up your first venue, one real screen at a time. Press Next and we start with your venue.', module: 'today' },
  { id: 'venue', view: 'settings', settingsSection: 'profile', target: 'setup.profile-name', titleKey: 'First, your venue', bodyKey: 'Put your venue name, logo, address, phone, email, country, time zone and currency here. The schedule and the booking page read these.', needsSettings: true, module: 'settings' },
  { id: 'team', view: 'settings', settingsSection: 'positions', target: 'setup.add-position', titleKey: 'Your departments', bodyKey: 'Add your departments, like Bar, Service, Kitchen or Housekeeping, and the jobs you roster, like Waiter. Everything later hangs off these.', needsSettings: true, module: 'settings' },
  { id: 'employees', view: 'team', teamSection: 'members', target: 'setup.invite', titleKey: 'Your people', bodyKey: 'Add your first people here and send their invite. Put each person in their department.', module: 'team' },
  { id: 'roles', view: 'team', teamSection: 'members', target: 'setup.permissions', fallbackTarget: 'setup.invite', titleKey: 'Who sees what', bodyKey: 'Open a person and choose what they can see. You see the whole venue. Everyone else sees only their sections.', module: 'team' },
  { id: 'schedule', view: 'team', teamSection: 'schedule', target: 'setup.schedule', fallbackTarget: 'nav.team', titleKey: 'Templates and shifts', bodyKey: 'Make a shift template for each department, name it yourself, like Bar Morning or Kitchen Evening, then put your people on the week and publish it.', module: 'team' },
  { id: 'clock', view: 'time-clock', target: 'timeclock.clock-in', fallbackTarget: 'nav.time-clock', info: true, titleKey: 'Clock in, clock out', bodyKey: 'Your people clock in when they arrive and out when they leave, at the venue location you set. Here you see who is in, who is late, and the hours.', module: 'team' },
  { id: 'reservations', view: 'settings', settingsSection: 'reservations', target: 'setup.add-seating', titleKey: 'Reservations and online booking', bodyKey: 'Add your seatings and hours, draw your floor and tables, publish it, then turn on your online booking link. Guests book, you see it here.', module: 'reservations' },
  { id: 'operations', view: 'operations', operationsSection: 'tasks', target: 'setup.tasks', fallbackTarget: 'nav.operations', titleKey: 'Tasks and checklists', bodyKey: 'Add the first task and a checklist for the shift, for example closing. Your team ticks each step as it is done.', module: 'operations' },
  { id: 'chat', view: 'chat', target: 'chat.new', fallbackTarget: 'nav.chat', titleKey: 'Announcements and chat', bodyKey: 'Send an announcement to the whole team or to one department, and chat with your people here.', module: 'chat' },
  { id: 'stock', view: 'stock', stockSection: 'storages', target: 'stock.storages-page', fallbackTarget: 'stock.storages', titleKey: 'Your storages', bodyKey: 'Now stock. Service storages in front, like the Bar, back storages behind them. Check yours and set which department sees each one.', module: 'stock' },
  { id: 'stock-suppliers', view: 'stock', stockSection: 'suppliers', target: 'stock.add-supplier', fallbackTarget: 'stock.suppliers', titleKey: 'Suppliers and products', bodyKey: 'Add your first supplier, then your products with their targets. You count in single units, always.', module: 'stock' },
  { id: 'stock-orders', view: 'stock', stockSection: 'orders', target: 'stock.orders', info: true, titleKey: 'Orders and receiving', bodyKey: 'When the back storage falls below your limit, I prepare the order. You check it, change quantities yourself, send it, and receive what really arrived.', module: 'stock' },
  { id: 'stock-count', view: 'stock', stockSection: 'count', target: 'stock.count-page', fallbackTarget: 'stock.count', info: true, titleKey: 'Transfer, count, history', bodyKey: 'Your bartender counts the shelves and transfers from the back. Counting, breakages, expiries and every movement stay in the history: who, what, from where, day and time.', module: 'stock' },
  { id: 'finish', view: 'today', info: true, titleKey: 'Your venue is ready', bodyKey: 'That is your venue, set up together. This Today screen is your home: bookings, shifts and what needs you. I am here in the guide whenever you want me again.', module: 'today' },
]

export const SETUP_STEPS = VENUE_WIZARD_STEPS

function roleName(role) {
  if (role && typeof role === 'object') return `${role.role ?? ''}`.trim()
  return `${role ?? ''}`.trim()
}

export function setupGuideAudience(role) {
  const normalized = normalizeWorkspaceRole(roleName(role), '')
  if (normalized === 'owner' || normalized === 'general_manager') return 'full'
  if (normalized === 'manager') return 'limited'
  if (normalized === 'staff') return 'staff'
  return 'none'
}

export const STAFF_TOUR_STEPS = [
  {
    id: 'staff-today',
    view: 'today',
    mobileTab: 'home',
    targets: ['today.home', 'nav.today', 'nav.home'],
    titleKey: 'Your day',
    bodyKey: 'See your shift and what the venue needs today.',
  },
  {
    id: 'staff-week',
    view: 'my-week',
    personal: true,
    mobileTab: 'schedule',
    targets: ['nav.my-week', 'nav.schedule'],
    titleKey: 'Your scheduled week',
    bodyKey: 'This is the week you are scheduled to work.',
  },
  {
    id: 'staff-clock',
    view: 'clock',
    personal: true,
    mobileTab: 'menu',
    targets: ['timeclock.clock-in', 'staff.clock'],
    titleKey: 'Clock in and out',
    bodyKey: 'Clock in when you arrive, and clock out when you leave.',
  },
  {
    id: 'staff-schedule',
    view: 'team',
    teamSection: 'schedule',
    mobileTab: 'menu',
    targets: ['nav.team', 'staff.full-schedule'],
    titleKey: 'The team schedule',
    bodyKey: 'Open the schedule to see the shifts and who is working.',
  },
  {
    id: 'staff-reservations',
    view: 'reservations',
    targets: ['nav.reservations'],
    titleKey: 'Reservations',
    bodyKey: 'See today\'s bookings and the tables on the floor.',
  },
  {
    id: 'staff-chat',
    view: 'chat',
    mobileTab: 'chat',
    targets: ['nav.chat'],
    titleKey: 'Team messages',
    bodyKey: 'Read the team chat. A badge means something is unread.',
  },
  {
    id: 'staff-stock',
    view: 'stock',
    mobileTab: 'menu',
    targets: ['nav.stock'],
    titleKey: 'Stock',
    bodyKey: 'See what is on hand. Count a shelf when you are asked.',
  },
  {
    id: 'staff-tasks',
    view: 'operations',
    mobileTab: 'tasks',
    targets: ['nav.operations', 'nav.tasks'],
    titleKey: 'Tasks',
    bodyKey: 'Open the tasks and checklists for the service.',
  },
  {
    id: 'staff-profile',
    view: 'account',
    personal: true,
    mobileTab: 'menu',
    targets: ['header.profile', 'staff.profile', 'nav.menu'],
    titleKey: 'Your profile',
    bodyKey: 'Your name, contact details, and sign out are here.',
  },
]

function staffTourStepAllowed(role, step, mobile) {
  if (step.id === 'staff-today') return canAccessModule(role, 'today')
  if (step.id === 'staff-week' || step.id === 'staff-clock' || step.id === 'staff-profile') return true
  if (step.id === 'staff-schedule') {
    return mobile ? canOpenMobileFullSchedule(role) : canAccessTeamSection(role, 'schedule')
  }
  if (step.id === 'staff-reservations') {
    if (!canAccessModule(role, 'reservations')) return false
    return mobile ? canAccessMobileExpandedModule(role, 'reservations') : true
  }
  if (step.id === 'staff-chat') return canUseChat(role)
  if (step.id === 'staff-stock') {
    if (!canAccessModule(role, 'stock')) return false
    return mobile ? canAccessMobileExpandedModule(role, 'stock') : true
  }
  if (step.id === 'staff-tasks') {
    return canAccessModule(role, 'operations') || canAccessHostMobileTasksTab(role)
  }
  return false
}

export function visibleStaffTourSteps(role, options = {}) {
  if (setupGuideAudience(role) !== 'staff') return []
  const mobile = Boolean(options.mobile)
  return STAFF_TOUR_STEPS.filter((step) => staffTourStepAllowed(role, step, mobile))
}

export const STOCK_TOUR_STEPS = [
  {
    id: 'stock-dashboard',
    section: 'dashboard',
    manageOnly: true,
    targets: ['stock.dashboard'],
    titleKey: 'The stock home',
    bodyKey: 'The dashboard shows what is on hand, what is low, and what needs an order.',
  },
  {
    id: 'stock-take',
    section: 'take',
    targets: ['stock.take', 'stock.take-page', 'stock.more-sections'],
    titleKey: 'Take from a storage',
    bodyKey: 'Open a storage, tap the product, set how many, and confirm. That quantity leaves the storage.',
  },
  {
    id: 'stock-take-where',
    section: 'take',
    targets: ['stock.take-storage', 'stock.take-page'],
    titleKey: 'Choose the storage',
    bodyKey: 'Start with the storage you are taking from. Then pick the product and confirm.',
  },
  {
    id: 'stock-count',
    section: 'count',
    manageOnly: true,
    targets: ['stock.count', 'stock.count-page'],
    titleKey: 'Inventory counts',
    bodyKey: 'Start a count, enter what is on the shelf, review the difference, then post the verified levels.',
  },
  {
    id: 'stock-count-staff',
    section: 'count',
    staffOnly: true,
    targets: ['stock.count', 'stock.count-page'],
    titleKey: 'Your counts',
    bodyKey: 'Open the count a manager started and enter what is on the shelf. A manager posts the result.',
  },
  {
    id: 'stock-start-count',
    section: 'count',
    manageOnly: true,
    targets: ['stock.start-count', 'stock.count'],
    titleKey: 'Start the count',
    bodyKey: 'Press Start count. Choose the locations or products, then count them one by one.',
  },
  {
    id: 'stock-storages',
    section: 'storages',
    manageOnly: true,
    targets: ['stock.storages', 'stock.storages-page'],
    titleKey: 'Stock storages',
    bodyKey: 'Each storage is a place that holds products. Open one to receive a delivery, transfer to another storage, adjust a quantity, or record waste.',
  },
  {
    id: 'stock-receive',
    section: 'storages',
    manageOnly: true,
    targets: ['stock.receive', 'stock.storages', 'stock.storages-page'],
    titleKey: 'Receive a delivery',
    bodyKey: 'Open a storage and press Receive to add stock from a delivery. You can also receive a supplier order into a storage.',
  },
  {
    id: 'stock-transfer',
    section: 'storages',
    manageOnly: true,
    targets: ['stock.transfer', 'stock.storages', 'stock.storages-page'],
    titleKey: 'Transfer between storages',
    bodyKey: 'Open a storage, press Transfer, and choose the storage that should receive the product.',
  },
  {
    id: 'stock-orders',
    section: 'orders',
    manageOnly: true,
    targets: ['stock.orders'],
    titleKey: 'Supplier orders',
    bodyKey: 'Create an order or use Suggest order. When the delivery arrives, receive it into a storage.',
  },
  {
    id: 'stock-create-order',
    section: 'orders',
    manageOnly: true,
    targets: ['stock.create-order', 'stock.orders'],
    titleKey: 'Create the order',
    bodyKey: 'Press Create order and add the lines, or let Suggest order draft them from what is under par.',
  },
  {
    id: 'stock-suppliers',
    section: 'suppliers',
    manageOnly: true,
    targets: ['stock.suppliers', 'stock.add-supplier'],
    titleKey: 'Your suppliers',
    bodyKey: 'Suppliers are who you buy from. Add one here before you order.',
  },
  {
    id: 'stock-import',
    section: 'migration',
    manageOnly: true,
    targets: ['stock.migration', 'stock.start-import'],
    titleKey: 'Import products',
    bodyKey: 'Import brings products in from a spreadsheet. Review every row before it is saved.',
  },
]

export function canShowStockTour(role) {
  return canAccessModule(role, 'stock')
}

export function visibleStockTourSteps(role) {
  if (!canShowStockTour(role)) return []
  const manage = canManageStock(role)
  return STOCK_TOUR_STEPS.filter((step) => {
    if (step.manageOnly && !manage) return false
    if (step.staffOnly && manage) return false
    return true
  })
}

export function visibleSetupSteps(role) {
  const audience = setupGuideAudience(role)
  if (audience !== 'full' && audience !== 'limited') return []
  return VENUE_WIZARD_STEPS.filter((step) => {
    if (step.id === 'chat') return canUseChat(role)
    if (step.needsSettings && !canAccessModule(role, 'settings')) return false
    if (step.module && !canAccessModule(role, step.module)) return false
    return true
  })
}

export function reservationWizardFocus(facts = {}) {
  if (!isSeatingsSetupDone(facts.seatings)) {
    return {
      view: 'settings',
      settingsSection: 'reservations',
      openFloor: false,
      target: 'setup.add-seating',
      fallbackTarget: 'settings.reservations',
      actionKey: 'Add your seatings',
    }
  }
  const floor = floorSetupDone(facts.floor)
  if (!floor['floor-area']) {
    return {
      view: 'reservations',
      openFloor: true,
      target: 'setup.create-area',
      fallbackTarget: 'reservations.edit-layout',
      actionKey: 'Draw your floor',
    }
  }
  if (!floor['floor-tables']) {
    return {
      view: 'reservations',
      openFloor: true,
      target: 'setup.add-table',
      fallbackTarget: 'reservations.edit-layout',
      actionKey: 'Draw your floor',
    }
  }
  if (!floor['floor-publish']) {
    return {
      view: 'reservations',
      openFloor: true,
      target: 'setup.publish-layout',
      fallbackTarget: 'reservations.edit-layout',
      actionKey: 'Draw your floor',
    }
  }
  return {
    view: 'settings',
    settingsSection: 'online',
    openFloor: false,
    target: 'setup.online',
    fallbackTarget: 'settings.reservations',
    actionKey: 'Online booking link',
  }
}

export function isVenueSetupDone(profile) {
  if (!profile) return false
  // The venue name exists from signup, so it alone proves nothing. The step
  // is done only once the basics the screen asks for are saved, including a
  // contact detail or address that signup never fills in.
  if (!isProfileSetupDone(profile)) return false
  const contact = [profile.venuePhone, profile.contactEmail, profile.venueAddress]
    .some((value) => `${value ?? ''}`.trim())
  return contact
}

export function isProfileSetupDone(profile) {
  if (!profile) return false
  const name = `${profile.businessName ?? ''}`.trim()
  const timeZone = `${profile.timezone ?? ''}`.trim()
  const phoneCountry = `${profile.defaultPhoneCountryCode ?? profile.countryCode ?? ''}`.trim()
  return Boolean(name && timeZone && phoneCountry)
}

export function isPositionsSetupDone(positions = []) {
  return (positions ?? []).length > 0
}

export function isSeatingsSetupDone(seatings = []) {
  return (seatings ?? []).some((seating) => seating && seating.isActive !== false)
}

export function floorSetupDone(published = {}) {
  const zones = published?.zones ?? published?.floors ?? []
  const tables = published?.tables ?? (published?.objects ?? []).filter((object) => (
    !object?.type || object.type === 'table'
  ))
  const publishedAt = published?.publishedAt
  const hasArea = zones.some((zone) => `${zone?.label ?? zone?.name ?? ''}`.trim())
  const hasTable = tables.length > 0
  const isPublished = Boolean(publishedAt) && (hasArea || hasTable)
  return {
    'floor-area': isPublished && hasArea,
    'floor-tables': isPublished && hasTable,
    'floor-publish': isPublished && hasArea && hasTable,
  }
}

function isOwnerPerson(person) {
  if (!person) return false
  if (person.isOwner === true || person.owner === true) return true
  const role = `${person.accessRole ?? person.role ?? ''}`.trim().toLowerCase()
  return role === 'owner'
}

function hasAccessRole(person) {
  const role = `${person?.accessRole ?? person?.role ?? ''}`.trim().toLowerCase()
  return ['manager', 'staff', 'host', 'general_manager'].includes(role)
}

export function withSetupDone(steps, facts = {}, visitedStepIds = []) {
  const floor = floorSetupDone(facts.floor)
  const reservationsReady = isSeatingsSetupDone(facts.seatings) && floor['floor-publish']
  const focus = reservationWizardFocus(facts)
  const visited = new Set((visitedStepIds ?? []).map((id) => `${id ?? ''}`.trim()).filter(Boolean))
  // The owner alone in the roster is not "your people added", and a job
  // title (Waiter) is not an access role. Employee records carry no access
  // role at all, so the roles step can only tick from a real access role
  // here or from the owner confirming the step with Next (visited).
  const otherPeople = (facts.employees ?? []).filter((person) => person && !isOwnerPerson(person))
  const doneById = {
    profile: isVenueSetupDone(facts.profile),
    positions: isPositionsSetupDone(facts.positions),
    seatings: isSeatingsSetupDone(facts.seatings),
    venue: isVenueSetupDone(facts.profile),
    team: isPositionsSetupDone(facts.positions),
    employees: otherPeople.length > 0,
    roles: otherPeople.some(hasAccessRole),
    schedule: (facts.shifts ?? []).length > 0,
    reservations: reservationsReady,
    // Storages have no facts feed here; suppliers/products prove the next
    // step, not this one. It ticks when the owner confirms it with Next.
    stock: false,
    operations: (facts.tasks ?? []).length > 0 || (facts.checklists ?? []).length > 0,
    chat: (facts.announcements ?? []).length > 0,
    'stock-suppliers': (facts.suppliers ?? []).length > 0 && (facts.stockItems ?? []).length > 0,
    ...floor,
  }
  return steps.map((step) => {
    const next = { ...step, done: Boolean(doneById[step.id]) || visited.has(step.id) }
    if (step.id === 'reservations') {
      next.view = focus.view
      next.settingsSection = focus.settingsSection
      next.openFloor = focus.openFloor
      next.target = focus.target
      next.fallbackTarget = focus.fallbackTarget
      // Direct button in the guide card for the sub-task that is next:
      // after the seatings are saved the card says "draw your floor"
      // while the owner is still in Settings, with no way straight
      // there (Platon 2026-12-30).
      next.actionKey = focus.actionKey
    }
    return next
  })
}

export function setupProgressCounts(steps = []) {
  return {
    done: steps.filter((step) => step.done).length,
    total: steps.length,
  }
}

export function nextWizardStep(steps, afterId = '', skippedIds = [], visitedIds = []) {
  const skipped = new Set(skippedIds)
  const visited = new Set(visitedIds)
  const start = steps.findIndex((step) => step.id === afterId)
  const ordered = start >= 0 ? steps.slice(start + 1) : steps
  return ordered.find((step) => !step.done && !skipped.has(step.id) && !visited.has(step.id)) ?? null
}

export function wizardStepNumber(steps, stepId) {
  let index = -1
  for (let cursor = 0; cursor < steps.length; cursor += 1) {
    if (steps[cursor].id === stepId) index = cursor
  }
  if (index < 0) return 0
  return index + 1
}

export function emptySetupProgress() {
  return { skipped: false, remindAfter: '', replay: false, walking: false, paused: false, dismissed: false, skippedStepIds: [], visitedStepIds: [] }
}

export function localDateKey(date = new Date()) {
  const pad = (value) => `${value}`.padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function shouldAutoOpenSetupGuide(progress, todayKey = '') {
  const state = progress ?? emptySetupProgress()
  if (state.replay) return true
  if (state.dismissed) return false
  if (state.skipped) return false
  if (state.walking) return true
  if (state.paused) return false
  if (state.remindAfter && (!todayKey || todayKey < state.remindAfter)) return false
  return true
}

export function emptyStaffTourProgress() {
  return { skipped: false, replay: false, finished: false }
}

export function setupGuideStorageKey(userId, workspaceId) {
  return `${SETUP_GUIDE_STORAGE_PREFIX}:${userId || 'local'}:${workspaceId || 'local'}`
}

export function staffTourStorageKey(userId, workspaceId) {
  return `${STAFF_TOUR_STORAGE_PREFIX}:${userId || 'local'}:${workspaceId || 'local'}`
}

export function stockTourStorageKey(userId, workspaceId) {
  return `${STOCK_TOUR_STORAGE_PREFIX}:${userId || 'local'}:${workspaceId || 'local'}`
}

export function readSetupProgress(userId, workspaceId, storage) {
  const fallback = emptySetupProgress()
  if (!storage) return fallback
  try {
    const raw = storage.getItem(setupGuideStorageKey(userId, workspaceId))
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    const skippedStepIds = Array.isArray(parsed?.skippedStepIds)
      ? parsed.skippedStepIds.map((id) => `${id ?? ''}`.trim()).filter(Boolean)
      : []
    const visitedStepIds = Array.isArray(parsed?.visitedStepIds)
      ? [...new Set(parsed.visitedStepIds.map((id) => `${id ?? ''}`.trim()).filter(Boolean))]
      : []
    return {
      skipped: Boolean(parsed?.skipped),
      remindAfter: `${parsed?.remindAfter ?? ''}`.slice(0, 10),
      replay: Boolean(parsed?.replay),
      walking: Boolean(parsed?.walking),
      paused: Boolean(parsed?.paused),
      dismissed: Boolean(parsed?.dismissed),
      skippedStepIds,
      visitedStepIds,
    }
  } catch {
    return fallback
  }
}

export function readStaffTourProgress(userId, workspaceId, storage) {
  const fallback = emptyStaffTourProgress()
  if (!storage) return fallback
  try {
    const raw = storage.getItem(staffTourStorageKey(userId, workspaceId))
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return {
      skipped: Boolean(parsed?.skipped),
      replay: Boolean(parsed?.replay),
      finished: Boolean(parsed?.finished),
    }
  } catch {
    return fallback
  }
}

export function writeStaffTourProgress(userId, workspaceId, progress, storage) {
  if (!storage) return progress
  const next = {
    skipped: Boolean(progress?.skipped),
    replay: Boolean(progress?.replay),
    finished: Boolean(progress?.finished),
  }
  storage.setItem(staffTourStorageKey(userId, workspaceId), JSON.stringify(next))
  return next
}

export function readStockTourProgress(userId, workspaceId, storage) {
  const fallback = emptyStaffTourProgress()
  if (!storage) return fallback
  try {
    const raw = storage.getItem(stockTourStorageKey(userId, workspaceId))
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return {
      skipped: Boolean(parsed?.skipped),
      replay: Boolean(parsed?.replay),
      finished: Boolean(parsed?.finished),
    }
  } catch {
    return fallback
  }
}

export function writeStockTourProgress(userId, workspaceId, progress, storage) {
  if (!storage) return progress
  const next = {
    skipped: Boolean(progress?.skipped),
    replay: Boolean(progress?.replay),
    finished: Boolean(progress?.finished),
  }
  storage.setItem(stockTourStorageKey(userId, workspaceId), JSON.stringify(next))
  return next
}

export function shouldShowStockTour({ steps, progress }) {
  return shouldShowStaffTour({ steps, progress })
}

export function shouldShowStaffTour({ steps, progress }) {
  if (!steps?.length) return false
  const state = progress ?? emptyStaffTourProgress()
  if (state.skipped && !state.replay) return false
  if (state.finished && !state.replay) return false
  return true
}

export function writeSetupProgress(userId, workspaceId, progress, storage) {
  if (!storage) return progress
  const next = {
    skipped: Boolean(progress?.skipped),
    remindAfter: `${progress?.remindAfter ?? ''}`.slice(0, 10),
    replay: Boolean(progress?.replay),
    walking: Boolean(progress?.walking),
    paused: Boolean(progress?.paused),
    dismissed: Boolean(progress?.dismissed),
    skippedStepIds: Array.isArray(progress?.skippedStepIds) ? [...new Set(progress.skippedStepIds)] : [],
    visitedStepIds: Array.isArray(progress?.visitedStepIds) ? [...new Set(progress.visitedStepIds)] : [],
  }
  storage.setItem(setupGuideStorageKey(userId, workspaceId), JSON.stringify(next))
  return next
}

let pendingFloorEditor = false

export function requestFloorEditor() {
  pendingFloorEditor = true
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('one-setup-open-floor'))
}

export function consumeFloorEditorRequest() {
  const pending = pendingFloorEditor
  pendingFloorEditor = false
  return pending
}

export function useSetupCoachStep() {
  const [activeId, setActiveId] = useState('')
  useEffect(() => {
    function open(event) {
      setActiveId(`${event.detail?.id ?? ''}`)
    }
    window.addEventListener('one-setup-coach', open)
    return function cleanup() {
      window.removeEventListener('one-setup-coach', open)
    }
  }, [])
  return [activeId, setActiveId]
}

export function nextDateKey(dateKey) {
  const match = `${dateKey ?? ''}`.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return ''
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

export function shouldShowSetupChecklist({ steps, progress, todayKey }) {
  if (!steps?.length) return false
  const state = progress ?? emptySetupProgress()
  if (state.skipped && !state.replay) return false
  if (state.remindAfter && todayKey && todayKey < state.remindAfter) return false
  const allDone = steps.filter((step) => !step.info).every((step) => step.done)
  if (allDone && !state.replay && !state.walking) return false
  return true
}

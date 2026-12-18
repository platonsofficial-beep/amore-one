import { t, liveLabels } from '../i18n/i18n'

export const NAV_ITEMS = [
  { id: 'today', label: 'Today', icon: '◈' },
  { id: 'chat', label: 'Chat', icon: '💬' },
  { id: 'reservations', label: 'Reservations', icon: '🍽️' },
  { id: 'team', label: 'Team', icon: '👥' },
  { id: 'stock', label: 'Stock', icon: '📦' },
  { id: 'operations', label: 'Operations', icon: '✓' },
  { id: 'insights', label: 'Insights', icon: '📈' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
]

export const TEAM_SECTIONS = [
  { id: 'today', label: 'Today' },
  { id: 'members', label: 'People' },
  { id: 'schedule', label: 'Schedule' },
]

export const STOCK_SECTIONS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'take', label: 'Take' },
  { id: 'count', label: 'Counts' },
  { id: 'storages', label: 'Storages' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'orders', label: 'Orders' },
  { id: 'migration', label: 'Import' },
]

export const OPERATIONS_SECTIONS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'tasks', label: 'Task boards' },
  { id: 'checklists', label: 'Checklists' },
]

export const MODULE_LABELS = liveLabels(() => ({
  today: 'Today',
  reservations: 'Reservations',
  team: 'Team',
  stock: 'Stock',
  operations: 'Operations',
  insights: 'Insights',
  settings: 'Settings',
  attendance: t("Time clock"),
  'time-clock': t("Time clock"),
  'floor-plan-builder': t("Floor Plan Builder"),
  'my-week': t("My week"),
  account: 'Profile',
  clock: t("Clock in/out"),
  notifications: 'Notifications',
  chat: 'Chat',
}))

const LEGACY_ACTIVE_VIEW_MAP = {
  dashboard: { activeView: 'today' },
  staff: { activeView: 'team', teamSection: 'schedule' },
  schedule: { activeView: 'team', teamSection: 'schedule' },
  reservations: { activeView: 'reservations' },
  suppliers: { activeView: 'stock', stockSection: 'suppliers' },
  tasks: { activeView: 'operations', operationsSection: 'dashboard' },
  reports: { activeView: 'insights' },
  settings: { activeView: 'settings' },
  attendance: { activeView: 'time-clock' },
  'floor-plan-builder': { activeView: 'reservations' },
}

const INSIGHTS_MODULE_LINKS = {
  tasks: { activeView: 'operations', operationsSection: 'dashboard' },
  schedule: { activeView: 'team', teamSection: 'schedule' },
  suppliers: { activeView: 'stock', stockSection: 'suppliers' },
  stock: { activeView: 'stock', stockSection: 'dashboard' },
  reservations: { activeView: 'reservations' },
  reports: { activeView: 'insights' },
  insights: { activeView: 'insights' },
  operations: { activeView: 'operations', operationsSection: 'dashboard' },
  team: { activeView: 'team', teamSection: 'today' },
  today: { activeView: 'today' },
}

export function migrateLegacyActiveView(value) {
  const normalized = `${value ?? ''}`.trim()
  return LEGACY_ACTIVE_VIEW_MAP[normalized] ?? null
}

export function resolveInsightsModuleLink(moduleId) {
  const normalized = `${moduleId ?? ''}`.trim()
  return INSIGHTS_MODULE_LINKS[normalized] ?? migrateLegacyActiveView(normalized) ?? { activeView: 'today' }
}

export function getModuleLabel(moduleId) {
  return MODULE_LABELS[moduleId] || t("This module")
}

export function isTodayView(activeView) {
  return activeView === 'today'
}

export function isTeamScheduleView(activeView, teamSection) {
  return activeView === 'team' && teamSection === 'schedule'
}

export function isStockWorkspaceView(activeView) {
  return activeView === 'stock'
}

export function shouldHideStandardTopbar(activeView, teamSection) {
  return isTeamScheduleView(activeView, teamSection)
    || activeView === 'floor-plan-builder'
    || activeView === 'reservations'
    || isStockWorkspaceView(activeView)
}

export function resolveExitStockDestination(previousView) {
  const normalized = `${previousView ?? ''}`.trim()
  if (normalized && normalized !== 'stock') {
    return normalized
  }
  return 'today'
}

export function isStandaloneFocusView(view, teamSection = '') {
  if (view === 'stock' || view === 'reservations') return true
  return view === 'team' && teamSection === 'schedule'
}

export function resolveSidebarWorkspaceExit(saved) {
  const view = `${saved?.view ?? ''}`.trim()
  const teamSection = `${saved?.teamSection ?? ''}`.trim() || 'today'
  if (!view || isStandaloneFocusView(view, teamSection)) {
    return { view: 'today', teamSection: 'today' }
  }
  return { view, teamSection }
}

export function shouldUseCommandTopbar(activeView) {
  return isTodayView(activeView)
}

export function getModuleTitle(activeView, {
  teamSection = 'today',
  stockSection = 'dashboard',
  operationsSection = 'dashboard',
} = {}) {
  if (activeView === 'today') return t('Today')
  if (activeView === 'reservations') return t('Reservations')
  if (activeView === 'team') {
    if (teamSection === 'schedule') return t('Schedule')
    if (teamSection === 'members') return t('People')
    return t('Team')
  }
  if (activeView === 'stock') {
    if (stockSection === 'count') return t('Counts')
    if (stockSection === 'storages') return t('Storages')
    if (stockSection === 'suppliers') return t('Suppliers')
    if (stockSection === 'orders') return t('Orders')
    if (stockSection === 'migration') return t('Import')
    return t('Stock')
  }
  if (activeView === 'operations') {
    if (operationsSection === 'checklists') return t('Checklists')
    if (operationsSection === 'tasks') return t('Task boards')
    return t('Operations')
  }
  if (activeView === 'insights') return t('Insights')
  if (activeView === 'settings') return t('Settings')
  if (activeView === 'my-week') return t('My week')
  if (activeView === 'account') return t('Profile')
  if (activeView === 'clock') return t('Clock in/out')
  if (activeView === 'notifications') return t('Notifications')
  if (activeView === 'chat') return t('Chat')
  if (activeView === 'time-clock' || activeView === 'attendance') return t('Time clock')
  return t(getModuleLabel(activeView))
}

export function getModuleSubtitle(activeView, currentDateLabel, {
  teamSection = 'today',
  stockSection = 'dashboard',
  operationsSection = 'dashboard',
} = {}) {
  if (activeView === 'today') {
    return `${currentDateLabel} · ${t('Your daily command center')}`
  }
  if (activeView === 'reservations') return t('Guest flow and service.')
  if (activeView === 'team' && teamSection === 'today') return t("Who's working today.")
  if (activeView === 'team' && teamSection === 'members') return t('Manage your team.')
  if (activeView === 'team' && teamSection === 'schedule') return ''
  if (activeView === 'stock' && stockSection === 'dashboard') return t('Stock levels, movements, and alerts.')
  if (activeView === 'stock' && stockSection === 'count') {
    return t('Count inventory by location, review variances, and post verified stock levels.')
  }
  if (activeView === 'stock' && stockSection === 'storages') {
    return t('Understand and manage stock by physical location.')
  }
  if (activeView === 'stock' && stockSection === 'suppliers') return t('Supplier contacts, products, and purchase history.')
  if (activeView === 'stock' && stockSection === 'orders') return t('Supplier purchase orders and receiving.')
  if (activeView === 'stock' && stockSection === 'migration') {
    return t('Bring products in from a spreadsheet. Review every row before it is applied.')
  }
  if (activeView === 'operations' && operationsSection === 'checklists') return t('Build reusable opening, closing, and prep procedures.')
  if (activeView === 'operations' && operationsSection === 'tasks') return t('Department task boards, separate from the operations checklist.')
  if (activeView === 'operations') return t('Daily tasks, issues, and shift communication.')
  if (activeView === 'insights') return t('Business intelligence from live data.')
  if (activeView === 'settings') return t('Venue and account configuration.')
  if (activeView === 'my-week') return t('Weekly availability.')
  if (activeView === 'account') return t('Personal details and account.')
  if (activeView === 'clock') return t('Clock in or out for this shift.')
  if (activeView === 'notifications') return t('Reminders, quiet hours and this device.')
  if (activeView === 'chat') return t('Team messages.')
  if (activeView === 'time-clock' || activeView === 'attendance') return t("Who is in, late arrivals, and this week's hours.")
  return ''
}

export function getSearchPlaceholder(activeView, {
  teamSection = 'today',
  stockSection = 'dashboard',
  operationsSection = 'dashboard',
} = {}) {
  if (activeView === 'team' && teamSection === 'members') return t('Search employee')
  if (activeView === 'stock' && stockSection === 'orders') return t('Search orders')
  if (activeView === 'stock' && stockSection === 'dashboard') return t('Search stock items')
  if (activeView === 'stock' && stockSection === 'count') return t('Search counts')
  if (activeView === 'stock' && stockSection === 'storages') return t('Search storages')
  if (activeView === 'stock' && stockSection === 'suppliers') return t('Search supplier')
  if (activeView === 'stock' && stockSection === 'migration') return t('Search import')
  if (activeView === 'operations' && operationsSection === 'checklists') return t('Search checklists')
  if (activeView === 'operations' && operationsSection === 'tasks') return t('Search tasks')
  if (activeView === 'operations' && operationsSection === 'dashboard') return t('Search tasks')
  if (activeView === 'insights') return t('Search insights')
  return t('Search')
}

export function shouldShowModuleSearch(activeView, teamSection, stockSection = 'dashboard') {
  if (isTodayView(activeView)) return false
  if (isTeamScheduleView(activeView, teamSection)) return false
  if (activeView === 'team' && teamSection === 'today') return false
  if (activeView === 'settings') return false
  if (activeView === 'chat') return false
  if (activeView === 'time-clock' || activeView === 'attendance') return false
  if (activeView === 'stock') return Boolean(stockSection)
  return true
}

export function getDefaultTeamSection(role, canAccessTeamSection) {
  if (canAccessTeamSection(role, 'today')) return 'today'
  if (canAccessTeamSection(role, 'members')) return 'members'
  if (canAccessTeamSection(role, 'schedule')) return 'schedule'
  return 'schedule'
}

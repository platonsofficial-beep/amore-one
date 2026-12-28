import { getReservationDateKey, getReservationsForFloorTable } from './floorAssignmentMapping'
import { normalizeReservationStatus } from './reservationHostStatus'
import { readLiveViewportBox } from './viewportUtils'
import { resolveFloorTableOperationalState } from './floorTableOperationalState'
import {
  canAccessModule,
  canAccessTeamSection,
  canConfigureReservationSeatings,
  canManageAttendance,
  canOpenTeamNav,
} from './permissions'
import { getDefaultTeamSection } from './appNavigation'
import { LIMITED_SETTINGS_SUBTITLE } from './settingsSections'
import { translateKnownLabel } from './areaLabels'
import { t, liveLabels } from '../i18n/i18n'

export const MANAGER_PHONE_MAX_WIDTH = 760

/**
 * Phone shell for owners and managers.
 * A sideways phone with a usable landscape canvas (including the first
 * iPhone SE at 568×320) uses the full workspace, with a compact sidebar
 * that scrolls instead of clipping Time clock. A narrow or portrait phone
 * uses the bottom-nav shell. Tablets and desktops stay on the workspace shell.
 */
export function shouldUseManagerPhoneShell(source) {
  const box = resolveManagerViewportBox(source)
  const width = Number(box.width) || 0
  const height = Number(box.height) || 0
  const isPortrait = box.portrait
  const isNarrow = box.narrow
  const shortSide = Math.min(width, height)
  const usableLandscape = !isPortrait && height >= 320 && width > height

  if (usableLandscape) return false
  if (shortSide >= 600 && !isNarrow) return false
  // Orientation media can update before innerWidth on iOS standalone.
  if (!isPortrait && !isNarrow && width > 0) return false
  if (isPortrait && (isNarrow || width <= MANAGER_PHONE_MAX_WIDTH || (shortSide > 0 && shortSide <= 500))) {
    return true
  }
  if (isNarrow || (width > 0 && width <= MANAGER_PHONE_MAX_WIDTH)) return true
  return false
}

function resolveManagerViewportBox(source) {
  if (source && typeof source === 'object' && ('width' in source || 'portrait' in source || 'narrow' in source)) {
    const width = Number(source.width) || 0
    const height = Number(source.height) || 0
    return {
      width,
      height,
      portrait: typeof source.portrait === 'boolean'
        ? source.portrait
        : height >= width && height > 0,
      narrow: typeof source.narrow === 'boolean'
        ? source.narrow
        : width > 0 && width <= MANAGER_PHONE_MAX_WIDTH,
    }
  }

  const win = source && typeof source.matchMedia === 'function' ? source : globalThis.window
  if (!win) {
    return { width: 0, height: 0, portrait: false, narrow: false }
  }

  const live = readLiveViewportBox(win)
  const width = live.width || Number(win.innerWidth) || 0
  const height = live.height || Number(win.innerHeight) || 0
  let portrait = null
  let narrow = null
  try {
    const portraitQuery = win.matchMedia?.('(orientation: portrait)')
    if (portraitQuery && typeof portraitQuery.matches === 'boolean') portrait = portraitQuery.matches
  } catch {
    portrait = null
  }
  const dimensionPortrait = height > 0 && height >= width
  if (!dimensionPortrait) portrait = false
  else if (portrait === false) portrait = false
  else portrait = true
  try {
    const narrowQuery = win.matchMedia?.(`(max-width: ${MANAGER_PHONE_MAX_WIDTH}px)`)
    if (narrowQuery && typeof narrowQuery.matches === 'boolean') narrow = narrowQuery.matches
  } catch {
    narrow = null
  }

  return {
    width,
    height,
    portrait: portrait ?? (height >= width && height > 0),
    narrow: narrow ?? (width > 0 && width <= MANAGER_PHONE_MAX_WIDTH),
  }
}

export function resolveManagerPortraitScreen({
  activeView = '',
  teamSection = '',
  menuScreen = '',
} = {}) {
  if (menuScreen === 'profile') return 'profile'
  if (menuScreen === 'leave-inbox') return 'leave-inbox'
  if (menuScreen === 'notifications') return 'notifications'

  const view = `${activeView ?? ''}`.trim()
  if (view === 'reservations') return 'reservations'
  if (view === 'chat') return 'chat'
  if (view === 'operations') return 'tasks'
  if (view === 'stock') return 'stock'
  if (view === 'team' && `${teamSection ?? ''}`.trim() === 'schedule') return 'schedule'
  if (view === 'team') return 'team'
  if (view === 'time-clock') return 'time-clock'
  if (view === 'settings') return 'settings'
  if (view === 'insights') return 'insights'
  if (view === 'account') return 'profile'
  return 'today'
}

/**
 * The phone Team tab shows the team. A schedule left open from the week
 * grid or More is not the team, so that tap returns to who's working.
 * Today and People stay put. A role that can only open the schedule
 * still lands there.
 */
export function resolveManagerPhoneTeamSection(access, currentSection = '') {
  const section = `${currentSection ?? ''}`.trim()
  if ((section === 'today' || section === 'members') && canAccessTeamSection(access, section)) {
    return section
  }
  return getDefaultTeamSection(access, canAccessTeamSection)
}

export function resolveManagerPortraitTab(screen) {
  if (screen === 'today' || screen === 'reservations' || screen === 'chat' || screen === 'team' || screen === 'tasks') {
    return screen
  }
  return 'more'
}

export function buildManagerPortraitMoreItems(access, {
  canViewLeaveInbox = false,
  showNotifications = true,
} = {}) {
  const items = []

  if (canAccessTeamSection(access, 'schedule')) {
    items.push({
      id: 'schedule',
      label: 'Schedule',
      subtitle: t("One day at a time. Turn sideways for the week."),
      icon: '📅',
    })
  }
  if (canAccessModule(access, 'stock')) {
    items.push({
      id: 'stock',
      label: 'Stock',
      subtitle: t("Quick list for counting"),
      icon: '📦',
    })
  }
  if (canAccessModule(access, 'team') && !canOpenTeamNav(access)) {
    items.push({
      id: 'team',
      label: 'Team',
      subtitle: t("People and who is in today"),
      icon: '👥',
    })
  }
  if (canManageAttendance(access)) {
    items.push({
      id: 'time-clock',
      label: t("Time clock"),
      subtitle: t("Who is in, late, and hours"),
      icon: '⏱',
    })
  }
  if (canAccessModule(access, 'insights')) {
    items.push({
      id: 'insights',
      label: 'Insights',
      subtitle: t("Reports and performance"),
      icon: '📈',
    })
  }
  if (canAccessModule(access, 'settings') || canConfigureReservationSeatings(access)) {
    const limitedSettings = !canAccessModule(access, 'settings')
    items.push({
      id: 'settings',
      label: 'Settings',
      subtitle: limitedSettings ? t(LIMITED_SETTINGS_SUBTITLE) : t("Venue preferences"),
      icon: '⚙️',
    })
  }

  items.push({
    id: 'profile',
    label: 'Profile',
    subtitle: t("Personal details and account"),
    icon: '👤',
  })

  if (canViewLeaveInbox) {
    items.push({
      id: 'leave-inbox',
      label: t("Leave inbox"),
      subtitle: t("Pending leave requests"),
      icon: '◷',
    })
  }
  if (showNotifications) {
    items.push({
      id: 'notifications',
      label: t("Notifications"),
      subtitle: t("Device alerts, quiet hours and this phone"),
      icon: '🔔',
    })
  }
  items.push({
    id: 'sign-out',
    label: t("Sign out"),
    subtitle: '',
    icon: '↪',
    tone: 'danger',
  })

  return items
}

export const PORTRAIT_TABLE_STATUS_LABELS = liveLabels(() => ({
  available: 'Available',
  seated: 'Seated',
  arrived: 'Arrived',
  late: 'Late',
  upcoming: 'Upcoming',
  cleaning: 'Cleaning',
  reserved: 'Reserved',
  stale: t("Still seated"),
}))

const PORTRAIT_LEFTOVER_STATUSES = new Set([
  'Waiting',
  'Checked In',
  'Checked In (Partial)',
  'Walk In',
])

export function listPortraitSeatingLeftovers(reservations = [], dateKey = '') {
  const viewed = `${dateKey ?? ''}`.slice(0, 10)
  if (!viewed) return []

  return (reservations ?? []).filter((reservation) => {
    const status = normalizeReservationStatus(reservation?.status)
    if (!PORTRAIT_LEFTOVER_STATUSES.has(status)) return false
    const day = getReservationDateKey(reservation)
    return Boolean(day) && day < viewed
  })
}

export function applyPortraitSeatingLeftovers(tables = [], leftovers = [], layoutTables = []) {
  if (!leftovers.length) return tables

  return tables.map((row) => {
    if (row.status && row.status !== 'available') return row
    const table = layoutTables.find((entry) => `${entry?.id ?? ''}` === `${row.id}`)
    if (!table) return row

    const match = leftovers.find((reservation) => (
      getReservationsForFloorTable(
        table,
        [reservation],
        getReservationDateKey(reservation),
        { floorUnits: layoutTables },
      ).length > 0
    ))
    if (!match) return row

    return {
      ...row,
      status: 'stale',
      guest: `${match.guestName ?? ''}`.trim() || row.guest,
      leftoverReservationId: match.id ?? null,
    }
  })
}

export function portraitTableStatusLabel(status) {
  const key = `${status ?? ''}`.trim().toLowerCase()
  return t(PORTRAIT_TABLE_STATUS_LABELS[key] || "Available")
}

export function buildPortraitFloorTables({
  layout,
  reservations = [],
  dateKey = '',
  nowMinutes = null,
} = {}) {
  const tables = layout?.tables ?? layout?.units ?? []
  return tables.map((table, index) => {
    const matched = getReservationsForFloorTable(table, reservations, dateKey, {
      syncWithList: false,
      floorUnits: tables,
    })
    const operational = resolveFloorTableOperationalState(matched, nowMinutes, dateKey)
    const label = `${table?.displayLabel ?? table?.label ?? table?.name ?? ''}`.trim()
      || `Table ${index + 1}`
    const seats = Number(table?.seatedCapacity ?? table?.seats ?? table?.capacity ?? 0) || null
    const guest = `${operational.displayReservation?.guestName ?? ''}`.trim()
    return {
      id: `${table?.id ?? index}`,
      label,
      seats,
      zoneId: table?.zoneId ?? '',
      status: operational.floorStatus || 'available',
      guest,
      reservationId: operational.displayReservation?.id ?? null,
    }
  })
}

export function portraitShiftSubtitle(shift) {
  const role = translateKnownLabel(`${shift?.role ?? ''}`.trim())
  const area = translateKnownLabel(shift?.area)
  if (!role && !area) return t("Shift")
  if (role && area && role.localeCompare(area, undefined, { sensitivity: 'accent' }) === 0) return role
  return [role, area].filter(Boolean).join(' · ')
}

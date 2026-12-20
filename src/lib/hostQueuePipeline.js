import { reservationHasAssignedTables } from './floorAssignmentMapping'
import {
  enrichReservationWithSeatingAssignment,
  formatHostListTableLabel,
  formatHostListUnitLabel,
  getReservationSeatingAssignment,
} from './seatingAssignment'
import { isReservationProblemForHostFilter } from './hostServiceDashboard'
import { resolveHostQueueSeatingId } from './reservationSeatings'
import { findLayoutUnit } from './reservationTableOptions'
import {
  groupHostListOperationalSections,
} from '../components/reservations/hostReservationListUtils'
import { normalizeReservationTimeValue } from './timeFormatUtils'
import {
  deriveHostQueueNoteBadges,
  getReservationUserNotesText,
  resolveHostQueueBadgeTone,
  summarizeHostQueueNoteBadges,
} from './hostQueueNoteBadges'
import { getReservationPurpose } from './reservationPurpose'
import { isReservationInHouseStatus } from './reservationHostStatus'
import { isAutoClosedReservation } from './reservationAutoClose'
import { reservationDateKey } from './reservationServiceIntelligence'
import { t, liveLabels } from '../i18n/i18n'
import { translateKnownLabel } from './areaLabels'

export const HOST_QUEUE_ALL_AREAS = '__all__'
export const HOST_QUEUE_UNASSIGNED_AREA = '__unassigned__'
export const HOST_QUEUE_META_SEPARATOR = '  •  '

function formatHostQueueTableAriaLabel(tableSegment) {
  if (tableSegment === t("Unassigned")) return t("Unassigned table")
  if (tableSegment.includes(' + ')) {
    const tables = tableSegment.split(' + ').join(' and ')
    return `tables ${tables}`
  }
  return `table ${tableSegment}`
}

export const HOST_QUEUE_DEFAULT_SORT = 'time-asc'

export const HOST_QUEUE_SORT_OPTIONS = liveLabels(() => ([
  { id: 'time-asc', label: t("Time — earliest first") },
  { id: 'time-desc', label: t("Time — latest first") },
  { id: 'table', label: 'Table' },
  { id: 'name-asc', label: t("Guest name — A–Z") },
  { id: 'party-desc', label: t("Party size — largest first") },
  { id: 'party-asc', label: t("Party size — smallest first") },
]))

export const HOST_QUEUE_FILTER_OPTIONS = liveLabels(() => ([
  { id: 'all', label: t("All reservations") },
  { id: 'unassigned-table', label: t("Unassigned table") },
  { id: 'multi-table', label: 'Multi-table' },
  { id: 'extra-chair', label: t("Extra chair") },
  { id: 'standing-guests', label: t("Standing guests") },
  { id: 'has-notes', label: t("Has notes") },
  { id: 'large-party', label: t("Large party (4+)") },
  { id: 'problems', label: 'Problems' },
  { id: 'special-requirements', label: t("Special requirements") },
]))

export const HOST_QUEUE_PURPOSE_FILTER_OPTIONS = [
  { id: 'purpose-dinner', label: '🍽️ Dinner' },
  { id: 'purpose-drinks', label: '🍸 Drinks' },
]

export const HOST_QUEUE_PURPOSE_FILTER_IDS = HOST_QUEUE_PURPOSE_FILTER_OPTIONS.map(
  (entry) => entry.id,
)

export const HOST_QUEUE_FILTER_MENU_SECTIONS = liveLabels(() => ([
  {
    options: HOST_QUEUE_FILTER_OPTIONS.filter((entry) => entry.id !== 'all'),
  },
  {
    label: t("Reservation Type"),
    options: HOST_QUEUE_PURPOSE_FILTER_OPTIONS,
  },
]))

function getReservationSortMinutes(reservation) {
  const normalized = normalizeReservationTimeValue(
    reservation?.time ?? reservation?.reservation_time,
  )
  if (!normalized) return Number.MAX_SAFE_INTEGER

  const [hours, minutes] = normalized.split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return Number.MAX_SAFE_INTEGER
  }

  return hours * 60 + minutes
}

function compareNaturalTableLabels(left, right) {
  const leftLabel = `${left ?? ''}`.trim()
  const rightLabel = `${right ?? ''}`.trim()
  const leftNumber = Number.parseInt(leftLabel.replace(/\D/g, ''), 10)
  const rightNumber = Number.parseInt(rightLabel.replace(/\D/g, ''), 10)

  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber
  }

  return leftLabel.localeCompare(rightLabel, undefined, { numeric: true, sensitivity: 'base' })
}

export function getReservationPrimaryTableSortLabel(reservation) {
  const assignment = getReservationSeatingAssignment(reservation)
  const labels = (assignment?.assignedUnits ?? [])
    .map((unit) => formatHostListUnitLabel(unit.label))
    .sort(compareNaturalTableLabels)

  if (labels.length > 0) return labels[0]

  const tableLabel = formatHostListTableLabel(reservation)
  if (!tableLabel || tableLabel === '—') return 'zzz-unassigned'

  return tableLabel.split(' + ').sort(compareNaturalTableLabels)[0]
}

export function filterReservationsBySelectedSeating(
  reservations = [],
  selectedSeating = null,
  seatings = [],
  dateKey = '',
) {
  if (!selectedSeating?.id) return [...reservations]

  const seatingsList = seatings.length > 0 ? seatings : [selectedSeating]

  return reservations.filter((reservation) => {
    const seatingId = resolveHostQueueSeatingId(reservation, seatingsList, dateKey)
    return Boolean(seatingId) && String(seatingId) === String(selectedSeating.id)
  })
}

export function deriveReservationAreaZoneIds(reservation, layout = null) {
  const enriched = enrichReservationWithSeatingAssignment(reservation)
  const assignedUnits = enriched.seatingAssignment?.assignedUnits ?? []
  const zoneIds = new Set()

  assignedUnits.forEach((unit) => {
    const layoutUnit = findLayoutUnit(layout, unit.id)
    if (layoutUnit?.zoneId) {
      zoneIds.add(String(layoutUnit.zoneId))
    }
  })

  if (zoneIds.size > 0) {
    return [...zoneIds]
  }

  const areaLabel = `${reservation?.area ?? ''}`.trim().toLowerCase()
  if (areaLabel && layout?.zones?.length) {
    const zone = layout.zones.find((entry) => (
      `${entry.label ?? ''}`.trim().toLowerCase() === areaLabel
    ))
    if (zone?.id) {
      return [String(zone.id)]
    }
  }

  return []
}

export function getReservationExplicitAreaLabel(reservation, layout = null) {
  const areaLabel = `${reservation?.area ?? ''}`.trim()
  if (!areaLabel) return ''

  if (layout?.zones?.length) {
    const zone = layout.zones.find((entry) => (
      `${entry.label ?? ''}`.trim().toLowerCase() === areaLabel.toLowerCase()
    ))
    if (zone?.label) return translateKnownLabel(zone.label)
  }

  return translateKnownLabel(areaLabel)
}

export function reservationMatchesHostQueueArea(
  reservation,
  areaFilterId = HOST_QUEUE_ALL_AREAS,
  layout = null,
) {
  if (!areaFilterId || areaFilterId === HOST_QUEUE_ALL_AREAS) return true

  const zoneIds = deriveReservationAreaZoneIds(reservation, layout)
  if (areaFilterId === HOST_QUEUE_UNASSIGNED_AREA) {
    return zoneIds.length === 0
  }

  return zoneIds.includes(String(areaFilterId))
}

export function buildHostQueueAreaOptions(layout = null) {
  const options = [{ id: HOST_QUEUE_ALL_AREAS, label: t("All areas") }]

  ;(layout?.zones ?? []).forEach((zone) => {
    if (!zone?.id) return
    options.push({
      id: String(zone.id),
      label: `${zone.label ?? 'Area'}`.trim() || 'Area',
    })
  })

  options.push({ id: HOST_QUEUE_UNASSIGNED_AREA, label: t("Unassigned / No area") })
  return options
}

function getStructuredRequirementBadgeIds(reservation) {
  const assignment = getReservationSeatingAssignment(reservation)
  const badgeIds = []

  if ((assignment?.extraChairs ?? 0) > 0) badgeIds.push('extra-chair')
  if ((assignment?.standingGuests ?? 0) > 0) badgeIds.push('standing-guests')

  const userNotes = getReservationUserNotesText(reservation?.notes ?? '').toLowerCase()
  if (/wheelchair|accessibility|accessible/.test(userNotes)) badgeIds.push('accessibility')
  if (/allerg/.test(userNotes)) badgeIds.push('allergy')
  if (/high\s+chair|baby\s+chair/.test(userNotes)) badgeIds.push('baby-chair')
  if (/birthday/.test(userNotes)) badgeIds.push('birthday')
  if (/anniversary/.test(userNotes)) badgeIds.push('occasion')
  if (/\bvip\b|\bv\.v\.i\.p\b/.test(userNotes)) badgeIds.push('vip')
  if (/\bwindow\b/.test(userNotes)) badgeIds.push('window')

  return badgeIds
}

export function reservationMatchesHostQueueOperationalFilter(
  reservation,
  filterId,
  {
    nowMinutes = 0,
    todayKey = '',
    problemFilterOptions = {},
  } = {},
) {
  const assignment = getReservationSeatingAssignment(reservation)
  const assignedUnits = assignment?.assignedUnits ?? []
  const userNotes = getReservationUserNotesText(reservation?.notes ?? '')
  const guests = Number(reservation?.guests) || 0

  switch (filterId) {
    case 'all':
      return true
    case 'unassigned-table':
      return !reservationHasAssignedTables(reservation)
    case 'multi-table':
      return assignedUnits.length > 1
    case 'extra-chair':
      return (assignment?.extraChairs ?? 0) > 0
    case 'standing-guests':
      return (assignment?.standingGuests ?? 0) > 0
    case 'has-notes':
      return Boolean(userNotes)
    case 'large-party':
      return guests >= 4
    case 'problems':
      return isReservationProblemForHostFilter(
        reservation,
        nowMinutes,
        todayKey,
        problemFilterOptions,
      )
    case 'special-requirements':
      return getStructuredRequirementBadgeIds(reservation).length > 0
      || deriveHostQueueNoteBadges(reservation, {
        extraChairs: assignment?.extraChairs ?? 0,
        standingGuests: assignment?.standingGuests ?? 0,
      }).length > 0
    default:
      return true
  }
}

export function reservationMatchesHostQueuePurposeFilters(
  reservation,
  purposeFilterIds = [],
) {
  const activePurposeFilters = purposeFilterIds.filter((entry) => (
    HOST_QUEUE_PURPOSE_FILTER_IDS.includes(entry)
  ))

  if (activePurposeFilters.length !== 1) return true

  const purpose = getReservationPurpose(reservation)
  if (activePurposeFilters[0] === 'purpose-dinner') return purpose === 'dinner'
  if (activePurposeFilters[0] === 'purpose-drinks') return purpose === 'drinks'
  return true
}

export function applyHostQueueOperationalFilters(
  reservations = [],
  activeFilterIds = [],
  options = {},
) {
  const filters = activeFilterIds.filter((entry) => entry && entry !== 'all')
  if (!filters.length) return [...reservations]

  const purposeFilters = filters.filter((entry) => HOST_QUEUE_PURPOSE_FILTER_IDS.includes(entry))
  const operationalFilters = filters.filter((entry) => !HOST_QUEUE_PURPOSE_FILTER_IDS.includes(entry))

  let filtered = reservations.filter((reservation) => (
    reservationMatchesHostQueuePurposeFilters(reservation, purposeFilters)
  ))

  if (!operationalFilters.length) return filtered

  return filtered.filter((reservation) => (
    operationalFilters.every((filterId) => reservationMatchesHostQueueOperationalFilter(
      reservation,
      filterId,
      options,
    ))
  ))
}

export function buildHostQueueSearchHaystack(
  reservation,
  layout = null,
) {
  const assignment = getReservationSeatingAssignment(reservation)
  const tableLabel = formatHostListTableLabel(reservation)
  const areaLabel = getReservationExplicitAreaLabel(reservation, layout)
  const userNotes = getReservationUserNotesText(reservation?.notes ?? '')
  const noteBadges = deriveHostQueueNoteBadges(reservation, {
    extraChairs: assignment?.extraChairs ?? 0,
    standingGuests: assignment?.standingGuests ?? 0,
    structuredBadgeIds: getStructuredRequirementBadgeIds(reservation),
  })

  return [
    reservation?.guestName,
    reservation?.phone,
    tableLabel,
    areaLabel,
    userNotes,
    ...noteBadges.map((badge) => badge.label),
  ].join(' ').toLowerCase()
}

export function reservationMatchesHostQueueSearch(
  reservation,
  searchTerm = '',
  layout = null,
) {
  const needle = `${searchTerm ?? ''}`.trim().toLowerCase()
  if (!needle) return true

  return buildHostQueueSearchHaystack(reservation, layout).includes(needle)
}

export function sortHostQueueReservations(
  reservations = [],
  sortId = HOST_QUEUE_DEFAULT_SORT,
) {
  const sorted = [...reservations]

  sorted.sort((left, right) => {
    switch (sortId) {
      case 'time-desc': {
        const diff = getReservationSortMinutes(right) - getReservationSortMinutes(left)
        if (diff !== 0) return diff
        break
      }
      case 'table': {
        const diff = compareNaturalTableLabels(
          getReservationPrimaryTableSortLabel(left),
          getReservationPrimaryTableSortLabel(right),
        )
        if (diff !== 0) return diff
        break
      }
      case 'name-asc': {
        const diff = `${left?.guestName ?? ''}`.localeCompare(
          `${right?.guestName ?? ''}`,
          undefined,
          { sensitivity: 'base' },
        )
        if (diff !== 0) return diff
        break
      }
      case 'party-desc': {
        const diff = (Number(right?.guests) || 0) - (Number(left?.guests) || 0)
        if (diff !== 0) return diff
        break
      }
      case 'party-asc': {
        const diff = (Number(left?.guests) || 0) - (Number(right?.guests) || 0)
        if (diff !== 0) return diff
        break
      }
      case 'time-asc':
      default: {
        const diff = getReservationSortMinutes(left) - getReservationSortMinutes(right)
        if (diff !== 0) return diff
        break
      }
    }

    return `${left?.guestName ?? ''}`.localeCompare(
      `${right?.guestName ?? ''}`,
      undefined,
      { sensitivity: 'base' },
    )
  })

  return sorted
}

export function isStaleSeatedHostReservation(
  reservation,
  {
    dateKey = '',
    workspaceTodayKey = '',
    timeZone = '',
  } = {},
) {
  const viewedDay = `${dateKey ?? ''}`.slice(0, 10)
  const today = `${workspaceTodayKey ?? ''}`.slice(0, 10)
  if (!viewedDay || !today || viewedDay >= today) return false
  if (reservationDateKey(reservation, timeZone) !== viewedDay) return false
  return isReservationInHouseStatus(reservation?.status)
}

export function includeStaleSeatedHostReservations(
  reservations = [],
  sourceReservations = [],
  {
    dateKey = '',
    workspaceTodayKey = '',
    timeZone = '',
  } = {},
) {
  const listed = reservations ?? []
  if (!workspaceTodayKey) return listed

  const seen = new Set(listed.map((entry) => String(entry?.id ?? '')))
  const extras = []

  ;(sourceReservations ?? []).forEach((reservation) => {
    const id = String(reservation?.id ?? '')
    if (!id || seen.has(id)) return
    if (!isStaleSeatedHostReservation(reservation, { dateKey, workspaceTodayKey, timeZone })) return
    seen.add(id)
    extras.push(reservation)
  })

  return extras.length > 0 ? [...listed, ...extras] : listed
}

export function isAutoClosedHostReservation(
  reservation,
  {
    dateKey = '',
    timeZone = '',
  } = {},
) {
  const viewedDay = `${dateKey ?? ''}`.slice(0, 10)
  if (!viewedDay) return false
  if (reservationDateKey(reservation, timeZone) !== viewedDay) return false
  return isAutoClosedReservation(reservation)
}

export function includeAutoClosedHostReservations(
  reservations = [],
  sourceReservations = [],
  {
    dateKey = '',
    timeZone = '',
    selectedSeating = null,
    seatings = [],
  } = {},
) {
  const listed = reservations ?? []
  const seen = new Set(listed.map((entry) => String(entry?.id ?? '')))
  const extras = []

  ;(sourceReservations ?? []).forEach((reservation) => {
    const id = String(reservation?.id ?? '')
    if (!id || seen.has(id)) return
    if (!isAutoClosedHostReservation(reservation, { dateKey, timeZone })) return
    if (selectedSeating?.id) {
      const seatingId = resolveHostQueueSeatingId(reservation, seatings, dateKey)
      if (`${seatingId ?? ''}` !== `${selectedSeating.id}`) return
    }
    seen.add(id)
    extras.push(reservation)
  })

  return extras.length > 0 ? [...listed, ...extras] : listed
}

export function includeFocusedHostReservation(
  reservations = [],
  focusReservationId = '',
  sourceReservations = [],
) {
  const focusId = `${focusReservationId ?? ''}`.trim()
  if (!focusId) return reservations ?? []

  const listed = reservations ?? []
  if (listed.some((reservation) => String(reservation.id) === focusId)) return listed

  const match = (sourceReservations ?? []).find(
    (reservation) => String(reservation.id) === focusId,
  )
  return match ? [match, ...listed] : listed
}

export function buildHostQueueReservationList(
  reservations = [],
  {
    selectedSeating = null,
    seatings = [],
    dateKey = '',
    workspaceTodayKey = '',
    timeZone = '',
    areaFilterId = HOST_QUEUE_ALL_AREAS,
    activeFilterIds = [],
    searchTerm = '',
    layout = null,
    nowMinutes = 0,
    problemFilterOptions = {},
  } = {},
) {
  const hasSearch = `${searchTerm ?? ''}`.trim().length > 0
  let filtered = buildHostQueueScopeReservations(reservations, {
    selectedSeating: hasSearch ? null : selectedSeating,
    seatings,
    dateKey,
    areaFilterId,
    layout,
  })

  filtered = includeStaleSeatedHostReservations(filtered, reservations, {
    dateKey,
    workspaceTodayKey,
    timeZone,
  })

  filtered = includeAutoClosedHostReservations(filtered, reservations, {
    dateKey,
    timeZone,
    selectedSeating: hasSearch ? null : selectedSeating,
    seatings,
  })

  filtered = applyHostQueueOperationalFilters(filtered, activeFilterIds, {
    nowMinutes,
    todayKey: dateKey,
    problemFilterOptions,
  })

  filtered = filtered.filter((reservation) => (
    reservationMatchesHostQueueSearch(reservation, searchTerm, layout)
  ))

  return filtered
}

export function buildHostQueueScopeReservations(
  reservations = [],
  {
    selectedSeating = null,
    seatings = [],
    dateKey = '',
    areaFilterId = HOST_QUEUE_ALL_AREAS,
    layout = null,
  } = {},
) {
  let filtered = filterReservationsBySelectedSeating(
    reservations,
    selectedSeating,
    seatings,
    dateKey,
  )

  filtered = filtered.filter((reservation) => (
    reservationMatchesHostQueueArea(reservation, areaFilterId, layout)
  ))

  return filtered
}

export function groupHostQueueOperationalSections(
  reservations = [],
  {
    nowMinutes = 0,
    todayKey = '',
    sortId = HOST_QUEUE_DEFAULT_SORT,
    problemFilterOptions = {},
  } = {},
) {
  const sections = groupHostListOperationalSections(
    reservations,
    nowMinutes,
    todayKey,
    problemFilterOptions,
  )

  return sections.map((section) => ({
    ...section,
    reservations: sortHostQueueReservations(section.reservations, sortId),
  }))
}

export function countActiveHostQueueFilters(activeFilterIds = []) {
  return activeFilterIds.filter((entry) => entry && entry !== 'all').length
}

export function buildHostQueueEmptyState({
  sectionLabel = '',
  selectedSeatingName = '',
  selectedAreaLabel = '',
  activeFilterCount = 0,
  searchTerm = '',
  loadFailed = false,
} = {}) {
  if (loadFailed) {
    return {
      title: t("Couldn't load reservations"),
      copy: t("Retry to load the queue. An empty list is not confirmed."),
      showClearFilters: false,
      loadFailed: true,
    }
  }

  const scopeParts = [selectedSeatingName, selectedAreaLabel].filter(Boolean)
  const scopeLabel = scopeParts.join(' · ')

  if (activeFilterCount > 0 || `${searchTerm ?? ''}`.trim()) {
    return {
      title: t("No reservations match the current filters"),
      copy: scopeLabel
        ? `Try clearing filters or changing the scope for ${scopeLabel}.`
        : t("Try clearing filters or adjusting your search."),
      showClearFilters: activeFilterCount > 0 || Boolean(`${searchTerm ?? ''}`.trim()),
    }
  }

  if (sectionLabel && scopeLabel) {
    return {
      title: `No ${sectionLabel.toLowerCase()} reservations in ${scopeLabel}`,
      copy: t("Reservations will appear here when they match the selected seating and area."),
      showClearFilters: false,
    }
  }

  return {
    title: t("No reservations in this queue"),
    copy: t("Adjust seating, area, or filters to widen the list."),
    showClearFilters: false,
  }
}

export function formatHostQueueTableSegment(reservation) {
  const tableLabel = formatHostListTableLabel(reservation)
  if (!tableLabel || tableLabel === '—') return t("Unassigned")
  return tableLabel.split(' + ').map((part) => (
    part.startsWith('T') ? part : formatHostListUnitLabel(part)
  )).join(' + ')
}

export function getHostQueueNameIndicators(reservation) {
  const userNotes = getReservationUserNotesText(reservation?.notes ?? '').toLowerCase()

  if (/allerg/i.test(userNotes)) {
    return [{ id: 'allergy', icon: '⚠', label: 'Allergy' }]
  }
  if (/wheelchair|accessibility|accessible/.test(userNotes)) {
    return [{ id: 'accessibility', icon: '♿', label: 'Accessibility' }]
  }
  if (/\bvip\b|\bv\.v\.i\.p\b/.test(userNotes)) {
    return [{ id: 'vip', icon: '★', label: 'VIP' }]
  }

  return []
}

export function buildHostQueueRowPresentation(reservation, layout = null) {
  const partySize = Number(reservation?.guests) || 0
  const assignment = getReservationSeatingAssignment(reservation)
  const tableSegment = formatHostQueueTableSegment(reservation)
  const areaLabel = getReservationExplicitAreaLabel(reservation, layout)
  const hasAssignedTables = reservationHasAssignedTables(reservation)
  const extraChairs = assignment?.extraChairs ?? 0
  const standingGuests = assignment?.standingGuests ?? 0

  const guestLabel = t('{{count}} guest', { count: partySize })
  const metaParts = [`👤 ${guestLabel}`]
  if (areaLabel && !hasAssignedTables) {
    metaParts.push(`📍 ${areaLabel}`)
  }
  metaParts.push(`🍽 ${tableSegment}`)

  if (extraChairs > 0) {
    metaParts.push(`🪑 +${extraChairs}`)
  }
  if (standingGuests > 0) {
    metaParts.push(`Standing +${standingGuests}`)
  }

  const structuredBadgeIds = getStructuredRequirementBadgeIds(reservation)
  const noteBadges = deriveHostQueueNoteBadges(reservation, {
    extraChairs,
    standingGuests,
    structuredBadgeIds,
  }).filter((badge) => {
    if (badge.id === 'extra-chair-note' || badge.id === 'structured-extra-chair') return false
    if (badge.id === 'structured-standing') return false
    return true
  })

  const chipBadges = noteBadges.map((badge) => ({
    id: badge.id,
    label: badge.label,
    tone: resolveHostQueueBadgeTone(badge.id),
  }))

  const { visible, overflowCount } = summarizeHostQueueNoteBadges(chipBadges)

  return {
    metaLine: metaParts.join(HOST_QUEUE_META_SEPARATOR),
    metaAriaLabel: [
      t('{{count}} guest', { count: partySize }),
      formatHostQueueTableAriaLabel(tableSegment),
      extraChairs > 0 ? `${extraChairs} extra chair${extraChairs === 1 ? '' : 's'}` : '',
      standingGuests > 0 ? `${standingGuests} standing guest${standingGuests === 1 ? '' : 's'}` : '',
    ].filter(Boolean).join(', '),
    chips: visible,
    overflowCount,
    nameIndicators: getHostQueueNameIndicators(reservation),
  }
}

export function reservationIsVisibleInHostQueue(
  reservation,
  visibleReservations = [],
) {
  if (!reservation?.id) return false
  return visibleReservations.some((entry) => String(entry.id) === String(reservation.id))
}

import { Fragment } from 'react'
import { formatPartialSeatRemaining } from '../../../lib/reservationHostStatus'
import { reservationHasAssignedTables } from '../../../lib/floorAssignmentMapping'
import { getReservationSeatingAssignment } from '../../../lib/seatingAssignment'
import {
  getReservationPurpose,
  getReservationPurposeLabel,
} from '../../../lib/reservationPurpose'
import { reservationListSeatingName } from '../../../lib/reservationSeatings'
import {
  buildHostQueueRowPresentation,
  formatHostQueueTableSegment,
  getReservationExplicitAreaLabel,
} from '../../../lib/hostQueuePipeline'
import { t } from '../../../i18n/i18n'

const HOST_QUEUE_META_SEPARATOR = '  •  '
const HOST_LIST_META_SEPARATOR = ' • '

function splitLegacyMetaItemContent(item) {
  const trimmed = `${item ?? ''}`.trim()
  if (!trimmed) {
    return { icon: '', text: '' }
  }

  const emojiMatch = trimmed.match(/^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u)
  if (emojiMatch) {
    return {
      icon: emojiMatch[1],
      text: emojiMatch[2],
    }
  }

  return {
    icon: '',
    text: trimmed,
  }
}

function buildLegacyMetaGroups(metaLine = '') {
  const separator = metaLine.includes(HOST_QUEUE_META_SEPARATOR)
    ? HOST_QUEUE_META_SEPARATOR
    : HOST_LIST_META_SEPARATOR

  return `${metaLine ?? ''}`
    .split(separator)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry, index) => {
      const { icon, text } = splitLegacyMetaItemContent(entry)
      return {
        id: `legacy-${index}`,
        icon,
        text,
      }
    })
}

export function buildHostQueueMetaGroups(reservation, layout = null, seatings = []) {
  const partySize = Number(reservation?.guests) || 0
  const assignment = getReservationSeatingAssignment(reservation)
  const tableSegment = formatHostQueueTableSegment(reservation)
  const areaLabel = getReservationExplicitAreaLabel(reservation, layout)
  const hasAssignedTables = reservationHasAssignedTables(reservation)
  const extraChairs = assignment?.extraChairs ?? 0
  const standingGuests = assignment?.standingGuests ?? 0

  const groups = [{
    id: 'guests',
    icon: '👤',
    text: t('{{count}} guest', { count: partySize }),
  }]

  if (areaLabel && !hasAssignedTables) {
    groups.push({
      id: 'area',
      icon: '📍',
      text: areaLabel,
    })
  }

  groups.push({
    id: 'table',
    icon: '🍽',
    text: tableSegment,
  })

  if (extraChairs > 0) {
    groups.push({
      id: 'extra-chair',
      icon: '🪑',
      text: `+${extraChairs}`,
    })
  }

  if (standingGuests > 0) {
    groups.push({
      id: 'standing',
      icon: '',
      text: `Standing +${standingGuests}`,
    })
  }

  const seatingName = reservationListSeatingName(reservation, seatings)
  if (seatingName) {
    groups.push({
      id: 'seating',
      icon: '◷',
      text: seatingName,
    })
  }

  return groups
}

export function HostReservationMetaGroups({
  groups = [],
  ariaLabel = '',
  className = 'host-queue-row-meta-line',
}) {
  if (!groups.length) return null

  return (
    <div className={className} aria-label={ariaLabel || undefined}>
      {groups.map((group, index) => (
        <Fragment key={group.id}>
          {index > 0 ? (
            <span className="host-queue-row-meta-bullet" aria-hidden="true">•</span>
          ) : null}
          <span className="host-queue-row-meta-group">
            {group.icon ? (
              <span className="host-queue-row-meta-icon" aria-hidden="true">{group.icon}</span>
            ) : null}
            <span className="host-queue-row-meta-text">{group.text}</span>
          </span>
        </Fragment>
      ))}
    </div>
  )
}

export function HostReservationMetaLine({
  metaLine = '',
  ariaLabel = '',
  className = 'host-queue-row-meta-line',
}) {
  const groups = buildLegacyMetaGroups(metaLine)
  return (
    <HostReservationMetaGroups
      groups={groups}
      ariaLabel={ariaLabel}
      className={className}
    />
  )
}

export function HostQueueReservationDetails({
  reservation,
  layout = null,
  seatings = [],
  className = 'host-queue-row-details',
}) {
  const presentation = buildHostQueueRowPresentation(reservation, layout)
  const metaGroups = buildHostQueueMetaGroups(reservation, layout, seatings)

  return (
    <div className={className}>
      <HostReservationMetaGroups
        groups={metaGroups}
        ariaLabel={presentation.metaAriaLabel}
      />
      {formatPartialSeatRemaining(reservation) ? (
        <span className="host-queue-row-remaining">{formatPartialSeatRemaining(reservation)}</span>
      ) : null}
      {presentation.chips.length > 0 || presentation.overflowCount > 0 ? (
        <div className="host-queue-row-chips" aria-label={t("Operational requirements")}>
          {presentation.chips.map((chip) => (
            <span
              key={chip.id}
              className={`host-queue-row-chip tone-${chip.tone ?? 'neutral'}`}
            >
              {chip.label}
            </span>
          ))}
          {presentation.overflowCount > 0 ? (
            <span className="host-queue-row-chip is-overflow tone-neutral">
              +{presentation.overflowCount}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function HostQueueNameIndicators({ indicators = [] }) {
  if (!indicators.length) return null

  return (
    <span className="host-queue-name-indicators" aria-hidden="true">
      {indicators.map((indicator) => (
        <span
          key={indicator.id}
          className={`host-queue-name-indicator tone-${indicator.id}`}
          title={indicator.label}
        >
          {indicator.icon}
        </span>
      ))}
    </span>
  )
}

export function HostReservationGuestTypeBadge({ badge = null }) {
  if (!badge?.label) return null

  return (
    <span
      className={`host-reservation-guest-type-badge ${badge.className}`}
      aria-label={t('Guest type: {{type}}', { type: badge.label })}
    >
      {badge.label}
    </span>
  )
}

export function HostReservationPurposeLabel({ reservation, seatings = [] }) {
  const seatingName = reservationListSeatingName(reservation, seatings)
  // The seating name on the guest line already says which service this is.
  // Keep Drinks here: that is a visit type, not the seating.
  if (seatingName && getReservationPurpose(reservation) !== 'drinks') return null
  const label = getReservationPurposeLabel(getReservationPurpose(reservation))

  return (
    <span
      className="host-reservation-card-purpose-label"
      aria-label={`Reservation type: ${label.replace(/^[^\s]+\s/u, '')}`}
    >
      {label}
    </span>
  )
}

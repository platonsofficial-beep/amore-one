import {
  formatHostListTableLabel,
} from '../../../lib/seatingAssignment'
import {
  getHostReservationQuickActions,
  getHostListCompactStatusPresentation,
  getHostStatusMeta,
  getReservationDisplayStatus,
} from '../../../lib/reservationHostStatus'
import { formatHostReservationListTime } from '../../../lib/timeFormatUtils'
import { HostQueueReservationDetails, HostQueueNameIndicators, HostReservationGuestTypeBadge, HostReservationPurposeLabel } from './HostQueueReservationDetails'
import { buildHostQueueRowPresentation } from '../../../lib/hostQueuePipeline'
import { HOST_LIST_HELPERS } from '../../reservations/hostReservationListHelpers'
import { getHostNameGuestTypeBadgeMeta } from '../../reservations/hostReservationListUtils'
import { ReservationAutoClosedBadge } from '../../reservations/ReservationAutoClosedBadge'
import { OnlineReservationBadge } from '../../reservations/OnlineReservationBadge'
import { ReservationCallIcon } from '../../reservations/ReservationCallIcon'
import { needsVenueCallConfirm } from '../../../lib/onlineBooking'
import { reservationListSeatingName } from '../../../lib/reservationSeatings'
import { t } from '../../../i18n/i18n'

function getActionClassName(action) {
  const classes = ['mobile-host-reservation-action']
  if (action.id === 'confirm-online') classes.push('is-confirm')
  if (action.id === 'call-guest') classes.push('is-call')
  if (action.id === 'edit') classes.push('is-ghost')
  else if (action.variant === 'danger') classes.push('is-danger')
  else if (action.variant === 'primary' || action.id === 'arrived' || action.id === 'seat' || action.id === 'complete') {
    classes.push('is-service-primary')
  }
  return classes.join(' ')
}

function MobileHostReservationCompactRow({
  reservation,
  todayKey,
  nowMinutes,
  isSelected,
  isStatusMenuOpen,
  isSaving,
  onSelect,
  onOpenStatusMenu,
  onOpenRowMenu,
  floorLayout = null,
  useHostQueuePresentation = false,
  stillSeatedLabel = '',
  isAttentionFocus = false,
  canUndoAutoClose = false,
  onUndoAutoClose = null,
  seatings = [],
}) {
  const guestName = `${reservation?.guestName ?? ''}`.trim() || t("Guest")
  const partySize = Number(reservation?.guests) || 0
  const seatingName = reservationListSeatingName(reservation, seatings)
  const tableLabel = formatHostListTableLabel(reservation)
  const tableSection = tableLabel !== '—' ? tableLabel : t("Unassigned")
  const timeLabel = formatHostReservationListTime(reservation, todayKey)
  const displayStatus = getReservationDisplayStatus(reservation, nowMinutes, todayKey)
  const statusMeta = getHostStatusMeta(displayStatus)
  const statusPresentation = useHostQueuePresentation
    ? getHostListCompactStatusPresentation(reservation, nowMinutes, todayKey)
    : { label: t(statusMeta.label), severity: null }
  const nameIndicators = useHostQueuePresentation
    ? buildHostQueueRowPresentation(reservation, floorLayout).nameIndicators
    : []
  const guestTypeBadge = getHostNameGuestTypeBadgeMeta(
    reservation,
    HOST_LIST_HELPERS.getGuestCustomerType,
  )

  return (
    <li className="mobile-host-reservation-item">
      <article
        className={`mobile-host-reservation-row is-compact${isSelected ? ' is-selected' : ''}${isAttentionFocus ? ' is-attention-focus' : ''}${isStatusMenuOpen ? ' is-status-menu-open' : ''}`}
      >
        <span
          className={`mobile-host-reservation-row-indicator tone-${statusMeta.tone}`}
          aria-hidden="true"
          title={statusMeta.label}
        >
          {statusMeta.icon}
        </span>

        <button
          type="button"
          className="mobile-host-reservation-row-main"
          onClick={() => onSelect?.(reservation)}
        >
          <div className="mobile-host-reservation-row-primary">
            <span className="mobile-host-reservation-row-time">{timeLabel}</span>
            <div className="mobile-host-reservation-row-name-column">
              <div className="host-reservation-card-name-purpose mobile-host-reservation-row-name-line">
                <span className="mobile-host-reservation-row-name">
                  {guestName}
                  <HostQueueNameIndicators indicators={nameIndicators} />
                </span>
                <HostReservationPurposeLabel reservation={reservation} seatings={seatings} />
                {stillSeatedLabel ? (
                  <span className="host-reservation-still-seated">{stillSeatedLabel}</span>
                ) : null}
                <ReservationAutoClosedBadge
                  reservation={reservation}
                  canUndo={canUndoAutoClose}
                  onUndo={onUndoAutoClose}
                  isSaving={isSaving}
                />
              </div>
              {guestTypeBadge ? (
                <div className="host-reservation-card-guest-type-row">
                  <HostReservationGuestTypeBadge badge={guestTypeBadge} />
                </div>
              ) : null}
            </div>
          </div>
          {useHostQueuePresentation ? (
            <div className="mobile-host-reservation-row-meta">
              <OnlineReservationBadge reservation={reservation} />
              <HostQueueReservationDetails
                reservation={reservation}
                layout={floorLayout}
                seatings={seatings}
                className="host-queue-row-details"
              />
            </div>
          ) : (
            <p className="mobile-host-reservation-row-meta">
              <OnlineReservationBadge reservation={reservation} />
              <span>{t('{{count}} guest', { count: partySize })} · {tableSection}{seatingName ? ` · ${seatingName}` : ''}</span>
            </p>
          )}
        </button>

        <button
          type="button"
          className={`mobile-host-reservation-row-status tone-${statusMeta.tone}${statusPresentation.severity ? ` is-late-${statusPresentation.severity}` : ''}`}
          aria-label={`Status: ${statusMeta.label}. Change status.`}
          aria-expanded={isStatusMenuOpen}
          aria-haspopup="dialog"
          disabled={isSaving}
          onClick={(event) => {
            event.stopPropagation()
            onOpenStatusMenu?.(reservation, event)
          }}
        >
          <span className="mobile-host-reservation-row-status-label">{statusPresentation.label}</span>
          <span className="mobile-host-reservation-row-status-caret" aria-hidden="true">▾</span>
        </button>

        <button
          type="button"
          className="mobile-host-reservation-row-more"
          aria-label={t("More reservation actions")}
          aria-haspopup="menu"
          disabled={isSaving}
          onClick={(event) => {
            event.stopPropagation()
            onOpenRowMenu?.(reservation, event)
          }}
        >
          ⋯
        </button>
      </article>
    </li>
  )
}

export function MobileReservationHostCard({
  reservation,
  groupId: _groupId,
  todayKey = '',
  nowMinutes = 0,
  isSelected = false,
  isLandscapeLayout = false,
  isStatusMenuOpen = false,
  onSelect,
  onQuickStatusUpdate,
  onEdit,
  onOpenStatusMenu,
  onOpenRowMenu,
  isSaving = false,
  layout = null,
  useHostQueuePresentation = false,
  stillSeatedLabel = '',
  isAttentionFocus = false,
  canUndoAutoClose = false,
  onUndoAutoClose = null,
  seatings = [],
}) {
  const guestName = `${reservation?.guestName ?? ''}`.trim() || t("Guest")
  const partySize = Number(reservation?.guests) || 0
  const seatingName = reservationListSeatingName(reservation, seatings)
  const phone = `${reservation?.phone ?? ''}`.trim()
  const guestEmail = `${reservation?.guestEmail ?? ''}`.trim()
  const tableLabel = formatHostListTableLabel(reservation)
  const tableSection = tableLabel !== '—' ? tableLabel : t("Unassigned")
  const timeLabel = formatHostReservationListTime(reservation, todayKey)
  const displayStatus = getReservationDisplayStatus(reservation, nowMinutes, todayKey)
  const statusMeta = getHostStatusMeta(displayStatus)
  const quickActions = [
    ...getHostReservationQuickActions(reservation, { nowMinutes, todayKey }),
    { id: 'edit', label: t("Edit") },
  ]
  const isVenueCallRow = quickActions.some((action) => action.id === 'confirm-online')
    && quickActions.some((action) => action.id === 'call-guest')

  const handleAction = (event, action) => {
    event.stopPropagation()
    if (isSaving) return

    if (action.id === 'edit') {
      onEdit?.(reservation)
      return
    }

    if (action.href) return
    if (action.status) {
      onQuickStatusUpdate?.(reservation, action.status)
    }
  }

  const renderAction = (action) => (
    action.href ? (
      <a
        key={action.id}
        className={getActionClassName(action)}
        href={action.href}
        onClick={(event) => event.stopPropagation()}
      >
        <ReservationCallIcon />
        {action.label}
      </a>
    ) : (
      <button
        key={action.id}
        type="button"
        className={getActionClassName(action)}
        onClick={(event) => handleAction(event, action)}
        disabled={isSaving}
      >
        {action.label}
      </button>
    )
  )

  if (isLandscapeLayout) {
    return (
      <MobileHostReservationCompactRow
        reservation={reservation}
        todayKey={todayKey}
        nowMinutes={nowMinutes}
        isSelected={isSelected}
        isStatusMenuOpen={isStatusMenuOpen}
        isSaving={isSaving}
        onSelect={onSelect}
        onOpenStatusMenu={onOpenStatusMenu}
        onOpenRowMenu={onOpenRowMenu}
        floorLayout={layout}
        useHostQueuePresentation={useHostQueuePresentation}
        stillSeatedLabel={stillSeatedLabel}
        isAttentionFocus={isAttentionFocus}
        canUndoAutoClose={canUndoAutoClose}
        onUndoAutoClose={onUndoAutoClose}
        seatings={seatings}
      />
    )
  }

  return (
    <li className="mobile-host-reservation-item">
      <article className={`mobile-host-reservation-card${isSelected ? ' is-selected' : ''}${isAttentionFocus ? ' is-attention-focus' : ''}`}>
        <button
          type="button"
          className="mobile-host-reservation-card-main"
          onClick={() => onSelect?.(reservation)}
        >
          <div className="mobile-host-reservation-card-top">
            <span className="mobile-host-reservation-time">{timeLabel}</span>
            <span className={`mobile-host-reservation-status tone-${statusMeta.tone}`}>
              {needsVenueCallConfirm(reservation) ? t("To confirm") : statusMeta.label}
            </span>
          </div>

          <div className="mobile-host-reservation-card-body">
            <h3 className="mobile-host-reservation-guest">{guestName}</h3>
            {stillSeatedLabel ? (
              <p className="host-reservation-still-seated">{stillSeatedLabel}</p>
            ) : null}
            <ReservationAutoClosedBadge
              reservation={reservation}
              canUndo={canUndoAutoClose}
              onUndo={onUndoAutoClose}
              isSaving={isSaving}
            />
            <p className="mobile-host-reservation-meta">
              {t('{{count}} guest', { count: partySize })}
              {phone ? ` · ${phone}` : ''}
              {guestEmail ? ` · ${guestEmail}` : ''}
            </p>
            <p className="mobile-host-reservation-table">
              <span>{tableSection}</span>
              {seatingName ? <span className="mobile-host-reservation-seating"> · {seatingName}</span> : null}
            </p>
          </div>
        </button>

        <div
          className={`mobile-host-reservation-actions${isVenueCallRow ? ' is-venue-call' : ''}`}
          role="group"
          aria-label={t("Quick actions")}
        >
          {isVenueCallRow ? (
            [
              quickActions.filter((action) => action.id === 'confirm-online' || action.id === 'call-guest'),
              quickActions.filter((action) => action.id !== 'confirm-online' && action.id !== 'call-guest' && action.id !== 'edit'),
              quickActions.filter((action) => action.id === 'edit'),
            ].filter((row) => row.length > 0).map((row) => (
              <div key={row.map((action) => action.id).join('-')} className="mobile-host-quick-row">
                {row.map(renderAction)}
              </div>
            ))
          ) : quickActions.map(renderAction)}
        </div>
      </article>
    </li>
  )
}

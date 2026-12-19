import { TodayAnnouncementsPanel } from '../today/TodayAnnouncementsPanel'
import { TodayQuickActions } from '../today/TodayQuickActions'
import { TodayVenueControl } from '../workspace/VenueManager'
import { t } from '../../i18n/i18n'
import { formatReservationPeakLine } from '../../lib/reservationPeakUtils'

export function MobileHomeView({
  venueName = '',
  greeting = '',
  dateLabel = '',
  roleLabel = '',
  memberships = [],
  activeWorkspaceId = '',
  onSwitchVenue,
  inviteNotice = '',
  onDismissInviteNotice,
  shiftSummary = {},
  tasksSummary = {},
  needsEmployeeLink = false,
  announcements = [],
  announcementRole = '',
  announcementEmployeeDepartment = '',
  isAnnouncementsSaving = false,
  onMarkAnnouncementSeen,
  clockCard = null,
  reminderCard = null,
  onOpenTasks,
  onOpenShift,
  onOpenReservations,
  reservationsSummary = null,
  serviceDayLabel = '',
  role = '',
  userId = '',
  workspaceId = '',
  onRunTodayShortcut,
}) {
  const {
    active = 0,
    overdue = 0,
    completedToday = 0,
    completionPercent = 0,
    showEmptyToday = true,
    needsEmployeeLink: tasksNeedEmployeeLink = false,
  } = tasksSummary

  const shiftNeedsLink = needsEmployeeLink || shiftSummary?.needsEmployeeLink
  const tasksNeedsLink = needsEmployeeLink || tasksNeedEmployeeLink
  return (
    <div className="mobile-screen mobile-home">
      {/* Same Today header as managers: greeting, then date and venue · role. */}
      {inviteNotice ? (
        <div className="staff-status-banner auth-banner-success workspace-invite-notice" role="status">
          {inviteNotice}
          <button type="button" className="ghost-btn small workspace-invite-notice-dismiss" onClick={onDismissInviteNotice}>
            {t("Dismiss")}
          </button>
        </div>
      ) : null}
      <header className="mobile-manager-command-header">
        <h1 className="mobile-manager-command-greeting" data-help="today.home">{greeting || t("Welcome")}</h1>
        <p className="mobile-manager-command-meta">
          <span className="mobile-manager-command-date">{serviceDayLabel || dateLabel}</span>
          <TodayVenueControl
            venueName={venueName}
            roleLabel={roleLabel}
            memberships={memberships}
            activeWorkspaceId={activeWorkspaceId}
            onSwitch={onSwitchVenue}
          />
        </p>
      </header>

      {reminderCard}

      {clockCard}

      {reservationsSummary && onOpenReservations ? (
        <button
          type="button"
          className="mobile-card mobile-host-reservations-strip is-tappable"
          onClick={onOpenReservations}
          aria-label={t("Reservations")}
        >
          <p className="mobile-card-label">{t("Reservations")}</p>
          <h2 className="mobile-card-headline">
            {reservationsSummary.nextName
              ? t("Next: {{name}} · {{time}}", {
                name: reservationsSummary.nextName,
                time: reservationsSummary.nextTime || '',
              })
              : t("No reservations today")}
          </h2>
          <p className="mobile-card-detail">
            {[
              t('{{count}} seated', { count: Number(reservationsSummary.seated) || 0 }),
              t('{{count}} waiting', { count: Number(reservationsSummary.waiting) || 0 }),
              t('{{count}} booking', { count: Number(reservationsSummary.bookings) || 0 }),
            ].join(' · ')}
          </p>
          {formatReservationPeakLine(reservationsSummary.peak ?? null) ? (
            <p className="mobile-card-detail mobile-host-peak-line">
              {formatReservationPeakLine(reservationsSummary.peak ?? null)}
            </p>
          ) : null}
          <span className="mobile-card-chevron" aria-hidden="true">›</span>
        </button>
      ) : null}

      {onOpenShift ? (
        <button
          type="button"
          className={`mobile-card mobile-shift-card is-tappable tone-${shiftSummary.tone ?? 'neutral'}`}
          aria-label={t("Today shift status")}
          onClick={onOpenShift}
        >
          <p className="mobile-card-label">{t("Today shift")}</p>
          {shiftNeedsLink ? (
            <>
              <h2 className="mobile-card-headline">{t("Employee profile required")}</h2>
              <p className="mobile-card-detail">{t("Link your employee profile to view your shift.")}</p>
            </>
          ) : (
            <>
              <h2 className="mobile-card-headline">{shiftSummary.headline ?? t("Checking schedule…")}</h2>
              <p className="mobile-card-detail">{shiftSummary.detail ?? ''}</p>
            </>
          )}
          <span className="mobile-card-chevron" aria-hidden="true">›</span>
        </button>
      ) : (
        <section className={`mobile-card mobile-shift-card tone-${shiftSummary.tone ?? 'neutral'}`} aria-label={t("Today shift status")}>
          <p className="mobile-card-label">{t("Today shift")}</p>
          {shiftNeedsLink ? (
            <>
              <h2 className="mobile-card-headline">{t("Employee profile required")}</h2>
              <p className="mobile-card-detail">{t("Link your employee profile to view your shift.")}</p>
            </>
          ) : (
            <>
              <h2 className="mobile-card-headline">{shiftSummary.headline ?? t("Checking schedule…")}</h2>
              <p className="mobile-card-detail">{shiftSummary.detail ?? ''}</p>
            </>
          )}
        </section>
      )}

      {onOpenTasks ? (
        <button type="button" className="mobile-card mobile-home-tasks-link" onClick={onOpenTasks} aria-label={t("Your tasks")}>
          <p className="mobile-card-label">{t("Your tasks")} · {tasksNeedsLink ? '—' : active}</p>
          {tasksNeedsLink ? (
            <p className="mobile-card-detail">{t("Link your employee profile to view your tasks.")}</p>
          ) : showEmptyToday ? (
            <p className="mobile-card-detail">{t("No tasks due today.")}</p>
          ) : (
            <div className="mobile-task-summary-grid">
              <div className="mobile-task-summary-item">
                <strong>{active}</strong>
                <span>{t("Tasks open")}</span>
              </div>
              <div className={`mobile-task-summary-item${overdue > 0 ? ' is-alert' : ''}`}>
                <strong>{overdue}</strong>
                <span>{t("Tasks overdue")}</span>
              </div>
              <div className="mobile-task-summary-item">
                <strong>{completedToday}</strong>
                <span>{t("Tasks done")}</span>
              </div>
              <div className="mobile-task-summary-item">
                <strong>{completionPercent}%</strong>
                <span>{t("Tasks complete")}</span>
              </div>
            </div>
          )}
        </button>
      ) : (
      <section className="mobile-card" aria-label={t("Today tasks summary")}>
        <p className="mobile-card-label">{t("Tasks today")}</p>
        {tasksNeedsLink ? (
          <p className="mobile-card-detail">{t("Link your employee profile to view your tasks.")}</p>
        ) : showEmptyToday ? (
          <p className="mobile-card-detail">{t("No tasks due today.")}</p>
        ) : (
          <div className="mobile-task-summary-grid">
            <div className="mobile-task-summary-item">
              <strong>{active}</strong>
              <span>{t("Tasks open")}</span>
            </div>
            <div className={`mobile-task-summary-item${overdue > 0 ? ' is-alert' : ''}`}>
              <strong>{overdue}</strong>
              <span>{t("Tasks overdue")}</span>
            </div>
            <div className="mobile-task-summary-item">
              <strong>{completedToday}</strong>
              <span>{t("Tasks done")}</span>
            </div>
            <div className="mobile-task-summary-item">
              <strong>{completionPercent}%</strong>
              <span>{t("Tasks complete")}</span>
            </div>
          </div>
        )}
      </section>
      )}

      {role ? (
        <section className="mobile-manager-command-block" aria-label={t("Quick actions")}>
          <TodayQuickActions
            access={role}
            userId={userId}
            workspaceId={workspaceId}
            onRun={onRunTodayShortcut}
          />
        </section>
      ) : null}

      <TodayAnnouncementsPanel
        announcements={announcements}
        role={announcementRole}
        employeeDepartment={announcementEmployeeDepartment}
        isSaving={isAnnouncementsSaving}
        onMarkSeen={onMarkAnnouncementSeen}
        collapsible={false}
      />
    </div>
  )
}

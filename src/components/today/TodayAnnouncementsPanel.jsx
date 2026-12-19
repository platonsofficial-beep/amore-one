import { PendingValue } from '../common/DataPending'
import { useEffect, useMemo, useState } from 'react'
import {
  filterAnnouncementsForUser,
  formatAnnouncementCardFooterLine,
  getAnnouncementPriorityLabel,
  normalizeAnnouncementPriority,
} from '../../lib/operationsAnnouncementUtils'
import { formatTodayAnnouncementsCollapsedSummary } from '../../lib/todayAnnouncementsPresentationUtils'
import {
  getDefaultTodayPanelExpanded,
  hasTodayPanelStoredPreference,
  readTodayPanelExpanded,
  TODAY_PANEL_IDS,
  writeTodayPanelExpanded,
} from '../../lib/todayPanelCollapse'
import { shouldShowAnnouncementPreviewToggle } from '../../lib/todayStatusPresentationUtils'
import { t } from '../../i18n/i18n'

const PREVIEW_CHAR_LIMIT = 120

function TodayAnnouncementCard({
  announcement,
  isSaving,
  onMarkSeen,
}) {
  const [isExpanded, setIsExpanded] = useState(false)
  const priority = normalizeAnnouncementPriority(announcement.priority)
  const showPriorityBadge = priority === 'important' || priority === 'urgent'
  const message = `${announcement.message ?? ''}`.trim()
  const canExpand = shouldShowAnnouncementPreviewToggle(message, PREVIEW_CHAR_LIMIT)

  return (
    <article
      className={`today-announcement-card priority-${priority}${announcement.isRead ? ' is-read' : ''}${isExpanded ? ' is-expanded' : ''}`}
    >
      <div className="today-announcement-card-body">
        <div className="today-announcement-card-top">
          <h4 className="today-announcement-title">{announcement.title}</h4>
          {showPriorityBadge ? (
            <span className={`today-announcement-badge priority-${priority}`}>
              {getAnnouncementPriorityLabel(priority)}
            </span>
          ) : null}
        </div>

        <p className="today-announcement-message">{message}</p>

        {canExpand ? (
          <button
            type="button"
            className="today-announcement-more-btn"
            onClick={() => setIsExpanded((current) => !current)}
            aria-expanded={isExpanded}
          >
            {isExpanded ? t("Show less") : t("Show more")}
          </button>
        ) : null}

        <p className="today-announcement-meta">
          <span className="today-announcement-footer-line">
            {formatAnnouncementCardFooterLine(announcement)}
          </span>
        </p>
      </div>

      {!announcement.isRead ? (
        <button
          type="button"
          className="ghost-btn today-announcement-seen-btn"
          onClick={() => onMarkSeen?.(announcement)}
          disabled={isSaving}
        >
          {t("Seen")}
        </button>
      ) : null}
    </article>
  )
}

export function TodayAnnouncementsPanel({
  announcements = [],
  role = '',
  employeeDepartment = '',
  isSaving = false,
  onMarkSeen,
  collapsible = true,
  loadStatus = 'ready',
  onRetry,
}) {
  const activeAnnouncements = useMemo(() => (
    filterAnnouncementsForUser(announcements, {
      role,
      employeeDepartment,
    })
  ), [announcements, role, employeeDepartment])

  const defaultExpanded = getDefaultTodayPanelExpanded(TODAY_PANEL_IDS.ANNOUNCEMENTS)
  const [isPanelExpanded, setIsPanelExpanded] = useState(() => (
    collapsible
      ? readTodayPanelExpanded(TODAY_PANEL_IDS.ANNOUNCEMENTS, defaultExpanded)
      : true
  ))

  useEffect(() => {
    if (!collapsible || hasTodayPanelStoredPreference(TODAY_PANEL_IDS.ANNOUNCEMENTS)) return
    setIsPanelExpanded(defaultExpanded)
  }, [collapsible, defaultExpanded])

  const collapsedSummary = activeAnnouncements.length === 0 && loadStatus !== 'ready'
    ? (loadStatus === 'error' ? t("Couldn't load") : t("Loading…"))
    : formatTodayAnnouncementsCollapsedSummary(activeAnnouncements)

  const handlePanelToggle = () => {
    setIsPanelExpanded((current) => {
      const next = !current
      if (collapsible) {
        writeTodayPanelExpanded(TODAY_PANEL_IDS.ANNOUNCEMENTS, next)
      }
      return next
    })
  }

  const announcementList = activeAnnouncements.length === 0 && loadStatus !== 'ready' ? (
    <div className="today-empty-note"><PendingValue status={loadStatus} lines={2} onRetry={onRetry} /></div>
  ) : activeAnnouncements.length === 0 ? (
    <p className="today-empty-note today-empty-note-clear">{t("No announcements right now.")}</p>
  ) : (
    <div className="today-announcements-list">
      {activeAnnouncements.map((announcement) => (
        <TodayAnnouncementCard
          key={announcement.id}
          announcement={announcement}
          isSaving={isSaving}
          onMarkSeen={onMarkSeen}
        />
      ))}
    </div>
  )

  if (activeAnnouncements.length === 0 && loadStatus === 'ready') return null

  if (!collapsible) {

    return (
      <section className="today-announcements" id="today-announcements" aria-label={t("Announcements")}>
        <header className="today-announcements-header">
          <h3>{t("Announcements")}</h3>
        </header>
        {announcementList}
      </section>
    )
  }

  return (
    <section
      id="today-announcements"
      className={`today-panel today-collapsible-panel today-announcements today-announcements-panel ${isPanelExpanded ? 'is-expanded' : 'is-collapsed'}`.trim()}
      aria-label={t("Announcements")}
    >
      <button
        type="button"
        className="today-collapsible-header"
        onClick={handlePanelToggle}
        aria-expanded={isPanelExpanded}
      >
        <div className="today-collapsible-header-copy">
          <h3>{t("Announcements")}</h3>
          {!isPanelExpanded ? (
            <p className="today-collapsible-summary">{collapsedSummary}</p>
          ) : null}
        </div>
        <span className={`today-collapsible-chevron${isPanelExpanded ? ' is-expanded' : ''}`} aria-hidden="true">▾</span>
      </button>
      <div className="today-collapsible-body">
        {announcementList}
      </div>
    </section>
  )
}

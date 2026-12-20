import { useMemo, useState } from 'react'
import { isTodayAllQuiet, sortManagerMobileAttentionFeed } from '../../lib/mobileManagerTodayUtils'
import { formatAttentionTopicsLabel } from '../../lib/todayAttentionPresentationUtils'
import { TodayAttentionListItem } from '../today/TodayAttentionListItem'
import { TodayAnnouncementsPanel } from '../today/TodayAnnouncementsPanel'
import { SetupGuideTodaySlot } from '../../setupGuide/SetupGuideUI'
import { StockLiveCard } from '../stock/StockLiveCard'
import { OnShiftSheet } from '../today/OnShiftSheet'
import { PendingValue } from '../common/DataPending'
import { areaStatus } from '../../lib/loadStatus'
import { TodayQuickActions } from '../today/TodayQuickActions'
import { TodayVenueControl } from '../workspace/VenueManager'
import { t } from '../../i18n/i18n'

const ATTENTION_PREVIEW_LIMIT = 3

function getAttentionCategory(item) {
  const key = `${item?.key ?? ''}`
  if (key === 'schedule-issues' || key.startsWith('schedule') || key.startsWith('clock:') || key.startsWith('leave:')) {
    return 'schedule'
  }
  if (key.startsWith('task:') || key.startsWith('task-due:')) return 'task'
  if (key.startsWith('reservation:')) return 'reservation'
  if (key.startsWith('announcement:')) return 'announcement'
  return 'stock'
}

/**
 * One card per area: label, the number that matters, one detail line.
 * Fixed height so neighbours never stretch with empty space.
 */
function TodayAreaCard({ label, card, fallbackValue, tone, onClick, status = 'ready', onRetry, wide = false }) {
  const isReady = status === 'ready'
  const handleClick = status === 'error' ? onRetry : (isReady ? onClick : undefined)
  const isInteractive = typeof handleClick === 'function'
  const Tag = isInteractive ? 'button' : 'div'
  const primary = card?.primary ?? fallbackValue ?? '—'
  const secondary = card?.secondary ?? ''
  const lines = Array.isArray(card?.lines) ? card.lines.filter(Boolean) : []
  const resolvedTone = tone ?? card?.tone ?? 'default'

  return (
    <Tag
      type={isInteractive ? 'button' : undefined}
      className={`mobile-manager-status-card today-area-card tone-${isReady ? resolvedTone : 'default'}${wide ? ' is-wide' : ''}${lines.length > 0 ? ' has-detail-lines' : ''}${isInteractive ? ' is-tappable' : ''}${isReady ? '' : ` is-${status}`}`}
      aria-busy={status === 'loading' ? 'true' : undefined}
      onClick={handleClick}
    >
      <span className="mobile-manager-status-label">{label}</span>
      <strong className="mobile-manager-status-value today-area-primary">
        <PendingValue status={status} lines={1} insideButton={isInteractive}>{primary}</PendingValue>
      </strong>
      {lines.length > 0
        ? lines.map((line, index) => (
          <span
            key={line}
            className={`today-area-secondary today-area-detail-line${lines.length > 1 && index === lines.length - 1 ? ' is-peak' : ''}`}
          >
            {line}
          </span>
        ))
        : (secondary ? <span className="today-area-secondary">{secondary}</span> : null)}
      {isInteractive ? <span className="mobile-manager-status-chevron" aria-hidden="true">›</span> : null}
    </Tag>
  )
}

export function MobileManagerHomeView({
  venueName = '',
  greeting = '',
  dateLabel = '',
  serviceDayLabel = '',
  phaseLabel = '',
  roleLabel = '',
  memberships = [],
  activeWorkspaceId = '',
  onSwitchVenue,
  inviteNotice = '',
  onDismissInviteNotice,
  statusSummary = {},
  attentionItems = [],
  stockSummary = null,
  stockOrdersSummary = null,
  hasStockModuleData = false,
  isReservationsConnected = false,
  isTasksConnected = false,
  canOpenStock = false,
  canOpenTasks = false,
  canOpenTeam = false,
  canOpenReservations = false,
  canReceiveDeliveries = false,
  announcements = [],
  announcementRole = '',
  announcementEmployeeDepartment = '',
  isAnnouncementsSaving = false,
  onMarkAnnouncementSeen,
  onOpenStock,
  onOpenBelowPar,
  onOpenDrafts,
  onOpenCounts,
  stockLiveSnapshot = null,
  stockOrders = [],
  timeZone = '',
  onReceiveDeliveries,
  onOpenTasks,
  onOpenTeamToday,
  onOpenReservations,
  onPublishSchedule,
  role = '',
  userId = '',
  onRunTodayShortcut,
  onAttentionItemClick,
  onCompleteAttentionItem,
  attentionPermissions = {},
  setupGuide = null,
  clockCard = null,
  reminderCard = null,
  canViewOnShift = false,
  workspaceId = '',
  onShiftEmployees = [],
  onShiftTodayShifts = [],
  dataStatus = null,
  onRetryData,
}) {
  const statusOf = (area) => areaStatus(dataStatus, area)
  const retry = (area) => () => onRetryData?.(area)
  const [showAllAttention, setShowAllAttention] = useState(false)
  const [isOnShiftOpen, setIsOnShiftOpen] = useState(false)

  const mergedAttentionItems = useMemo(
    () => sortManagerMobileAttentionFeed(attentionItems),
    [attentionItems],
  )

  const pendingDeliveries = (Number(stockOrdersSummary?.awaitingDeliveryCount) || 0)
    + (Number(stockOrdersSummary?.partialCount) || 0)
  const hasQuickActions = canOpenStock || (canReceiveDeliveries && pendingDeliveries > 0) || canOpenTasks || canOpenTeam || canOpenReservations

  // Stock detail only when something is wrong; a quiet stock is one line.
  const stockHasProblem = (Number(stockSummary?.outOfStock) || 0) > 0
    || (Number(stockSummary?.lowStock) || 0) > 0
    || (Number(stockLiveSnapshot?.belowParCount) || 0) > 0
    || (Number(stockLiveSnapshot?.pausedCountSessions) || 0) > 0
    || (Number(stockLiveSnapshot?.pendingCountSessions) || 0) > 0
    || pendingDeliveries > 0
  const hasStockLiveCard = canOpenStock && Boolean(stockLiveSnapshot) && stockHasProblem
  const showStockCard = canOpenStock && (hasStockModuleData || pendingDeliveries > 0)

  const previewAttentionItems = mergedAttentionItems.slice(0, ATTENTION_PREVIEW_LIMIT)
  const visibleAttentionItems = showAllAttention ? mergedAttentionItems : previewAttentionItems
  const hasMoreAttention = mergedAttentionItems.length > ATTENTION_PREVIEW_LIMIT
  const isUnpublished = statusSummary.scheduleState === 'unpublished'

  const attentionSection = (
    <section className="mobile-manager-command-secondary mobile-manager-priority-panel today-needs-you" aria-label={t("Attention")}>
      <div className="mobile-manager-command-block">
        <h2 className="mobile-manager-block-title today-section-title">
          {t("Needs you")}
          {mergedAttentionItems.length > 0 ? (
            <span className="mobile-manager-section-count">{formatAttentionTopicsLabel(mergedAttentionItems)}</span>
          ) : null}
        </h2>
        {mergedAttentionItems.length === 0 && !isTodayAllQuiet(mergedAttentionItems, statusOf('attention')) ? (
          <div className="mobile-manager-attention-empty">
            <PendingValue status={statusOf('attention')} lines={2} onRetry={retry('all')} />
          </div>
        ) : mergedAttentionItems.length === 0 ? (
          <p className="mobile-manager-attention-empty today-all-quiet">{t("All quiet")} ✓</p>
        ) : (
          <>
            <ul className="mobile-manager-attention-list mobile-manager-attention-feed mobile-manager-priority-feed" aria-label={t("Attention items")}>
              {visibleAttentionItems.map((item) => (
                <TodayAttentionListItem
                  key={item.key}
                  item={item}
                  variant="mobile"
                  category={getAttentionCategory(item)}
                  attentionPermissions={attentionPermissions}
                  onAttentionItemClick={onAttentionItemClick}
                  onCompleteAttentionItem={onCompleteAttentionItem}
                />
              ))}
            </ul>
            {hasMoreAttention ? (
              <button
                type="button"
                className="mobile-manager-attention-more"
                onClick={() => setShowAllAttention((current) => !current)}
                aria-expanded={showAllAttention}
              >
                {showAllAttention ? t("Show less") : t("View all attention")}
              </button>
            ) : null}
          </>
        )}
      </div>
    </section>
  )

  const daySection = (
    <section className="mobile-manager-command-primary today-day-picture" aria-label={t("Today overview")}>
      <div className="mobile-manager-command-block">
        <h2 className="mobile-manager-block-title today-section-title">{t("The day")}</h2>
        <div className="mobile-manager-status-grid today-area-grid">
          <TodayAreaCard
            label={t("Team today")}
            card={statusSummary.teamTodayCard}
            fallbackValue={statusSummary.onShiftSummary}
            status={statusOf('schedule')}
            onRetry={retry('schedule')}
            wide
            onClick={canViewOnShift && workspaceId
              ? () => setIsOnShiftOpen(true)
              : (canOpenTeam ? onOpenTeamToday : undefined)}
          />
          {isReservationsConnected ? (
            <TodayAreaCard
              label={t("Reservations")}
              card={statusSummary.reservationsCard}
              fallbackValue={statusSummary.reservationsSummaryLine}
              status={statusOf('reservations')}
              onRetry={retry('reservations')}
              onClick={canOpenReservations ? onOpenReservations : undefined}
            />
          ) : null}
          {isTasksConnected ? (
            <TodayAreaCard
              label={t("Tasks")}
              card={statusSummary.tasksCard}
              fallbackValue={statusSummary.tasksSummary}
              status={statusOf('tasks')}
              onRetry={retry('tasks')}
              onClick={canOpenTasks ? onOpenTasks : undefined}
            />
          ) : null}
          {showStockCard && !hasStockLiveCard ? (
            <TodayAreaCard
              label={t("Stock")}
              card={statusSummary.stockCard}
              fallbackValue={statusSummary.stockSummaryLine}
              status={statusOf('stock')}
              onRetry={retry('stock')}
              onClick={canOpenStock ? onOpenStock : undefined}
            />
          ) : null}
        </div>
        {isUnpublished && onPublishSchedule ? (
          <button
            type="button"
            className="mobile-manager-action-btn mobile-manager-action-btn-primary today-publish-btn"
            onClick={onPublishSchedule}
          >
            {t("Publish schedule")}
          </button>
        ) : null}
        {hasStockLiveCard ? (
          <StockLiveCard
            loadStatus={statusOf('stock')}
            onRetry={retry('stock')}
            stockSummary={stockSummary}
            belowParCount={stockLiveSnapshot.belowParCount}
            parsReady={stockLiveSnapshot.parsReady}
            parsStatus={stockLiveSnapshot.status}
            stockOrders={stockOrders}
            lastInventoryCountAt={stockLiveSnapshot.lastInventoryCountAt}
            pendingCountSessions={stockLiveSnapshot.pendingCountSessions}
            pausedCountSessions={stockLiveSnapshot.pausedCountSessions}
            timeZone={timeZone}
            onOpenHealth={onOpenStock}
            onOpenBelowPar={onOpenBelowPar}
            onOpenDrafts={onOpenDrafts}
            onOpenCounts={onOpenCounts}
          />
        ) : null}
      </div>
    </section>
  )

  return (
    <div className="mobile-screen mobile-home mobile-manager-home mobile-manager-command-center today-redesign">
      {inviteNotice ? (
        <div className="staff-status-banner auth-banner-success workspace-invite-notice" role="status">
          {inviteNotice}
          <button type="button" className="ghost-btn small workspace-invite-notice-dismiss" onClick={onDismissInviteNotice}>
            {t("Dismiss")}
          </button>
        </div>
      ) : null}
      <header className="mobile-manager-command-header">
        <h1 className="mobile-manager-command-greeting" data-help="today.home">{greeting || t('Welcome')}</h1>
        <p className="mobile-manager-command-meta">
          <span className="mobile-manager-command-date">
            {serviceDayLabel || dateLabel}
            {phaseLabel ? ` · ${phaseLabel}` : ''}
          </span>
          <TodayVenueControl
            venueName={venueName}
            roleLabel={roleLabel}
            memberships={memberships}
            activeWorkspaceId={activeWorkspaceId}
            onSwitch={onSwitchVenue}
          />
        </p>
      </header>

      {setupGuide ? <SetupGuideTodaySlot {...setupGuide} /> : null}

      {reminderCard}

      {clockCard}

      {attentionSection}

      {daySection}

      {hasQuickActions ? (
        <section className="mobile-manager-command-block mobile-manager-command-actions-block today-actions-block" aria-label={t("Quick actions")}>
          <TodayQuickActions
            access={role}
            userId={userId}
            workspaceId={workspaceId}
            onRun={onRunTodayShortcut}
            showReceiveDelivery={canReceiveDeliveries && pendingDeliveries > 0}
            onReceiveDeliveries={onReceiveDeliveries}
          />
        </section>
      ) : null}

      <section className="mobile-manager-command-announcements" aria-label={t("Announcements")}>
        <TodayAnnouncementsPanel
          announcements={announcements}
          role={announcementRole}
          employeeDepartment={announcementEmployeeDepartment}
          isSaving={isAnnouncementsSaving}
          onMarkSeen={onMarkAnnouncementSeen}
          loadStatus={statusOf('announcements')}
          onRetry={retry('announcements')}
          collapsible={false}
        />
      </section>
      {isOnShiftOpen ? (
        <OnShiftSheet
          workspaceId={workspaceId}
          employees={onShiftEmployees}
          todayShifts={onShiftTodayShifts}
          scheduledNowCount={statusSummary.onShiftScheduledCount}
          timeZone={timeZone}
          dateLabel={serviceDayLabel || dateLabel}
          onClose={() => setIsOnShiftOpen(false)}
        />
      ) : null}
    </div>
  )
}

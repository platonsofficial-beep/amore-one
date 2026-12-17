import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  persistMobileWeekStart,
  readPersistedMobileWeekStart,
  resolveAvailabilityWeekStart,
} from '../../lib/mobileNavigationPersistence'
import { getCurrentWeekStartDate, getWeekDays } from '../../lib/weekUtils'
import { resolveEmployeeWorkspaceId } from '../../services/availabilityService'
import { MobileAvailabilityView } from './MobileAvailabilityView'
import { MobileBottomNav } from './MobileBottomNav'
import { MobileHomeView } from './MobileHomeView'
import { MobileLeaveView } from './MobileLeaveView'
import { MobileMenuView } from './MobileMenuView'
import { MobileProfileView } from './MobileProfileView'
import { MobileScheduleView } from './MobileScheduleView'
import { MobileTasksView } from './MobileTasksView'
import { OperationsUnifiedScreen } from '../operations/OperationsUnifiedScreen'
import { t } from '../../i18n/i18n'

const STAFF_BOTTOM_TABS = [
  { id: 'home', label: 'Today', icon: '◈' },
  { id: 'schedule', label: 'Schedule', icon: '◷' },
  { id: 'chat', label: 'Chat', icon: '💬' },
  { id: 'tasks', label: 'Tasks', icon: '✓' },
  { id: 'menu', label: 'Profile', icon: '☺' },
]

// S-02: staff with Stock access get a direct Stock tab (counting) instead of only Profile > Stock.
const STAFF_STOCK_TAB = { id: 'stock', label: 'Stock', icon: '📦' }

const HOST_BOTTOM_TABS = [
  { id: 'home', label: 'Today', icon: '◈' },
  { id: 'schedule', label: 'Schedule', icon: '◷' },
  { id: 'chat', label: 'Chat', icon: '💬' },
  { id: 'reservations', label: 'Bookings', ariaLabel: 'Reservations', icon: '▣' },
  { id: 'menu', label: 'Profile', icon: '☺' },
]

function formatAvailabilityWeekLabel(weekStartDate = '') {
  const normalized = `${weekStartDate ?? ''}`.trim()
  if (!normalized) return ''

  const days = getWeekDays(normalized)
  if (days.length === 0) return ''

  const startLabel = days[0]?.shortDate ?? ''
  const endLabel = days[days.length - 1]?.shortDate ?? ''
  if (!startLabel || !endLabel) return normalized
  if (startLabel === endLabel) return startLabel
  return `${startLabel} – ${endLabel}`
}

export function MobileStaffApp({
  activeTab,
  onTabChange,
  noticeMessage = '',
  onDismissNotice,
  homeProps,
  scheduleProps,
  tasksProps,
  menuProps,
  expandedView = null,
  expandedTitle = '',
  onBackFromExpanded,
  expandedModuleContent = null,
  bottomTabs,
  shellVariant = 'staff',
  hostStationContent = null,
  notificationBell = null,
  clockOpenToken = 0,
  personalDestination = '',
  onPersonalDestination,
  onLeavePersonal,
  canUseChat = true,
  chatUnread = 0,
  chatContent = null,
  operationsSection = 'dashboard',
  onOperationsSectionChange,
  operationsSections = [],
  operationsBoards = null,
  operationsChecklists = null,
  operationsExecution = null,
  embeddedSchedule = false,
  onOpenStock = null,
  isStockOpen = false,
}) {
  const isStaffShell = shellVariant === 'staff'
  const isHostShell = shellVariant === 'host'
  const usesInternalTabs = isStaffShell || isHostShell || embeddedSchedule
  const [staffTab, setStaffTab] = useState(activeTab)
  const [clockOpen, setClockOpen] = useState(false)
  const [pendingTab, setPendingTab] = useState(null)
  const [scheduleSegment, setScheduleSegment] = useState(null)
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false)
  const [availabilityContext, setAvailabilityContext] = useState({
    workspaceId: '',
    weekStartDate: '',
    weekLabel: '',
  })
  const [availabilityContextError, setAvailabilityContextError] = useState('')
  const [isAvailabilityContextLoading, setIsAvailabilityContextLoading] = useState(false)
  const availabilityDirtyRef = useRef(false)

  useEffect(() => {
    const syncedTabs = isHostShell
      ? ['home', 'schedule', 'availability', 'chat', 'tasks', 'menu', 'reservations']
      : ['home', 'schedule', 'availability', 'chat', 'tasks', 'menu']
    if (syncedTabs.includes(activeTab)) {
      setStaffTab(activeTab)
    }
  }, [activeTab, isHostShell])

  useEffect(() => {
    if (personalDestination === 'my-week') {
      setStaffTab('availability')
      setScheduleSegment('my-week')
    }
    setClockOpen(personalDestination === 'clock')
  }, [personalDestination])

  useEffect(() => {
    if (!clockOpenToken) return
    setClockOpen(true)
  }, [clockOpenToken])

  const baseBottomTabs = isHostShell
    ? HOST_BOTTOM_TABS
    : isStaffShell
      ? STAFF_BOTTOM_TABS
      : bottomTabs
  const staffTabsWithStock = isStaffShell && typeof onOpenStock === 'function'
    ? baseBottomTabs.flatMap((tab) => (tab.id === 'menu' ? [STAFF_STOCK_TAB, tab] : [tab]))
    : baseBottomTabs
  const resolvedBottomTabs = (Array.isArray(staffTabsWithStock) ? staffTabsWithStock : [])
    .filter((tab) => tab.id !== 'chat' || canUseChat)
    .map((tab) => (tab.id === 'chat' && Number(chatUnread) > 0 ? { ...tab, badge: chatUnread } : tab))
  const resolvedActiveTab = usesInternalTabs ? staffTab : activeTab
  const employeeId = `${tasksProps?.currentEmployeeId ?? ''}`.trim()
  const needsEmployeeLink = Boolean(tasksProps?.needsEmployeeLink)

  const loadAvailabilityContext = useCallback(async () => {
    if (!employeeId || needsEmployeeLink) {
      setAvailabilityContext({ workspaceId: '', weekStartDate: '', weekLabel: '' })
      setAvailabilityContextError('')
      setIsAvailabilityContextLoading(false)
      return
    }

    const weekStartDate = resolveAvailabilityWeekStart({
      persistedWeekStart: readPersistedMobileWeekStart(''),
      currentWeekStart: getCurrentWeekStartDate(),
    })
    setIsAvailabilityContextLoading(true)

    try {
      const workspaceId = await resolveEmployeeWorkspaceId(employeeId)
      setAvailabilityContext({
        workspaceId,
        weekStartDate,
        weekLabel: formatAvailabilityWeekLabel(weekStartDate),
      })
      setAvailabilityContextError('')
    } catch (error) {
      setAvailabilityContext({
        workspaceId: '',
        weekStartDate,
        weekLabel: formatAvailabilityWeekLabel(weekStartDate),
      })
      setAvailabilityContextError(error?.message || t("Unable to load availability context right now."))
    } finally {
      setIsAvailabilityContextLoading(false)
    }
  }, [employeeId, needsEmployeeLink])

  useEffect(() => {
    if (staffTab !== 'availability') return
    loadAvailabilityContext()
  }, [staffTab, loadAvailabilityContext])

  const applyTabChange = useCallback((tab) => {
    setClockOpen(false)
    if (tab === 'stock') {
      onOpenStock?.()
      return
    }
    if (tab === 'leave') {
      // Internal Schedule segment only; the app-level tab stays on Schedule
      // so bottom-nav and personal-view routing are unchanged.
      setScheduleSegment('leave')
      return
    }
    if (tab === 'schedule' || tab === 'availability') {
      setScheduleSegment(tab === 'availability' ? 'my-week' : 'shifts')
    } else {
      setScheduleSegment(null)
    }
    if (embeddedSchedule && (tab === 'schedule' || tab === 'availability')) {
      setStaffTab(tab)
      return
    }
    if (tab === 'availability') {
      setStaffTab('availability')
      onTabChange?.('availability')
      return
    }

    setStaffTab(tab)
    onTabChange?.(tab)
  }, [embeddedSchedule, onTabChange, onOpenStock])

  const handleTabChange = useCallback((tab) => {
    if (staffTab === 'availability' && tab !== 'availability' && availabilityDirtyRef.current) {
      setPendingTab(tab)
      setShowLeaveConfirm(true)
      return
    }

    applyTabChange(tab)
  }, [applyTabChange, staffTab])

  const handleConfirmLeave = useCallback(() => {
    const nextTab = pendingTab
    setShowLeaveConfirm(false)
    setPendingTab(null)
    availabilityDirtyRef.current = false
    if (nextTab) applyTabChange(nextTab)
  }, [applyTabChange, pendingTab])

  const handleCancelLeave = useCallback(() => {
    setShowLeaveConfirm(false)
    setPendingTab(null)
  }, [])

  const handleAvailabilityDirtyChange = useCallback((isDirty) => {
    availabilityDirtyRef.current = Boolean(isDirty)
  }, [])

  const handleAvailabilityWeekChange = useCallback((nextWeekStartDate) => {
    persistMobileWeekStart(nextWeekStartDate)
    setAvailabilityContext((current) => ({
      ...current,
      weekStartDate: nextWeekStartDate,
      weekLabel: formatAvailabilityWeekLabel(nextWeekStartDate),
    }))
  }, [])

  const noticeBanner = noticeMessage ? (
    <div className="mobile-notice-banner auth-banner auth-banner-error" role="alert">
      <p>{noticeMessage}</p>
      {onDismissNotice ? (
        <button type="button" className="mobile-notice-dismiss" onClick={onDismissNotice} aria-label={t("Dismiss")}>
          ✕
        </button>
      ) : null}
    </div>
  ) : null

  const showBottomNav = Array.isArray(resolvedBottomTabs) && resolvedBottomTabs.length > 0
  const bottomNavTab = isStockOpen
    ? 'stock'
    : (resolvedActiveTab === 'availability' ? 'schedule' : resolvedActiveTab)

  const availabilityView = useMemo(() => (
    <MobileAvailabilityView
      workspaceId={availabilityContext.workspaceId}
      employeeId={employeeId}
      weekStartDate={availabilityContext.weekStartDate}
      weekLabel={availabilityContext.weekLabel}
      needsEmployeeLink={needsEmployeeLink}
      isContextLoading={isAvailabilityContextLoading}
      contextError={availabilityContextError}
      onRetryContext={loadAvailabilityContext}
      onDirtyChange={handleAvailabilityDirtyChange}
      onWeekChange={handleAvailabilityWeekChange}
    />
  ), [
    availabilityContext.weekLabel,
    availabilityContext.weekStartDate,
    availabilityContext.workspaceId,
    availabilityContextError,
    employeeId,
    handleAvailabilityDirtyChange,
    handleAvailabilityWeekChange,
    isAvailabilityContextLoading,
    loadAvailabilityContext,
    needsEmployeeLink,
  ])

  const effectiveScheduleSegment = scheduleSegment
    ?? (resolvedActiveTab === 'availability' ? 'my-week' : 'shifts')

  const scheduleBody = (
    <div className="mobile-schedule-shell">
      <div className="mobile-segmented-control mobile-schedule-segments" role="tablist" aria-label={t("Schedule")}>
        <button
          type="button"
          role="tab"
          aria-selected={effectiveScheduleSegment === 'shifts'}
          className={`mobile-segmented-btn${effectiveScheduleSegment === 'shifts' ? ' is-active' : ''}`}
          onClick={() => handleTabChange('schedule')}
        >
          {t("Shifts")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={effectiveScheduleSegment === 'my-week'}
          className={`mobile-segmented-btn${effectiveScheduleSegment === 'my-week' ? ' is-active' : ''}`}
          onClick={() => handleTabChange('availability')}
        >
          {t("My week")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={effectiveScheduleSegment === 'leave'}
          className={`mobile-segmented-btn${effectiveScheduleSegment === 'leave' ? ' is-active' : ''}`}
          onClick={() => handleTabChange('leave')}
        >
          {t("Leave")}
        </button>
      </div>
      {effectiveScheduleSegment === 'leave' ? (
        <MobileLeaveView employeeId={employeeId} needsEmployeeLink={needsEmployeeLink} />
      ) : effectiveScheduleSegment === 'my-week' ? availabilityView : (
        <MobileScheduleView {...scheduleProps} />
      )}
    </div>
  )

  if (embeddedSchedule) {
    return (
      <div className="mobile-app mobile-app-embedded-schedule">
        {noticeBanner}
        {showLeaveConfirm ? (
          <div className="mobile-availability-leave-dialog" role="dialog" aria-modal="true" aria-labelledby="mobile-availability-leave-title">
            <div className="mobile-availability-leave-dialog-card">
              <h2 id="mobile-availability-leave-title">{t("Discard unsaved changes?")}</h2>
              <p>{t("Your availability changes have not been saved.")}</p>
              <div className="mobile-availability-leave-dialog-actions">
                <button type="button" className="mobile-secondary-btn" onClick={handleCancelLeave}>
                  {t("Keep editing")}
                </button>
                <button type="button" className="mobile-primary-btn" onClick={handleConfirmLeave}>
                  {t("Leave without saving")}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        <div className="mobile-app-content">
          {scheduleBody}
        </div>
      </div>
    )
  }

  if (expandedView) {
    return (
      <div className="mobile-app mobile-app-expanded mobile-staff-app">
        {notificationBell ? <div className="mobile-shell-bell">{notificationBell}</div> : null}
        {noticeBanner}
        <div className="mobile-expanded-scroll">
          <header className="mobile-expanded-header">
            <button type="button" className="mobile-back-btn" onClick={onBackFromExpanded}>
              {t("‹ Back")}
            </button>
            <h1>{expandedTitle}</h1>
          </header>
          {expandedModuleContent ? (
            <div className="mobile-workspace-module is-mobile-expanded">
              {expandedModuleContent}
            </div>
          ) : null}
        </div>
        {showBottomNav ? (
          <MobileBottomNav activeTab={bottomNavTab} onTabChange={handleTabChange} tabs={resolvedBottomTabs} />
        ) : null}
      </div>
    )
  }

  const showHostStation = isHostShell && resolvedActiveTab === 'reservations'

  return (
    <div className={`mobile-app${showHostStation ? ' mobile-app-host-mode mobile-app-host-station is-reservations-host-mode' : ' mobile-staff-app'}`}>
      {notificationBell ? <div className="mobile-shell-bell">{notificationBell}</div> : null}
      {noticeBanner}
      {showLeaveConfirm ? (
        <div className="mobile-availability-leave-dialog" role="dialog" aria-modal="true" aria-labelledby="mobile-availability-leave-title">
          <div className="mobile-availability-leave-dialog-card">
            <h2 id="mobile-availability-leave-title">{t("Discard unsaved changes?")}</h2>
            <p>{t("Your availability changes have not been saved.")}</p>
            <div className="mobile-availability-leave-dialog-actions">
              <button type="button" className="mobile-secondary-btn" onClick={handleCancelLeave}>
                {t("Keep editing")}
              </button>
              <button type="button" className="mobile-primary-btn" onClick={handleConfirmLeave}>
                {t("Leave without saving")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {clockOpen ? (
        <div className="mobile-app-content attendance-clock-screen">
          <button
            type="button"
            className="mobile-back-btn"
            onClick={() => {
              setClockOpen(false)
              onLeavePersonal?.()
            }}
          >
            {t("‹ Back")}
          </button>
          {homeProps?.clockCard}
        </div>
      ) : showHostStation ? (
        <div className="mobile-host-mode-screen">
          {hostStationContent ? (
            <div className="mobile-workspace-module is-host-mode-module">
              {hostStationContent}
            </div>
          ) : null}
        </div>
      ) : (
      <div className="mobile-app-content">
        {resolvedActiveTab === 'home' ? <MobileHomeView {...homeProps} /> : null}
        {resolvedActiveTab === 'schedule' || resolvedActiveTab === 'availability' ? scheduleBody : null}
        {resolvedActiveTab === 'chat' ? chatContent : null}
        {resolvedActiveTab === 'tasks' ? (
          <OperationsUnifiedScreen
            sections={operationsSections}
            section={operationsSection}
            onSectionChange={onOperationsSectionChange}
            today={<MobileTasksView {...tasksProps} />}
            boards={operationsBoards}
            checklists={operationsChecklists}
            execution={operationsExecution}
          />
        ) : null}
        {resolvedActiveTab === 'menu' ? (
          menuProps?.screen === 'profile' ? (
            <MobileProfileView {...(menuProps.profileProps ?? {})} onBack={menuProps.onBackFromProfile} />
          ) : menuProps?.screen === 'notifications' ? (
            <div className="mobile-screen mobile-notification-settings">
              <button type="button" className="mobile-back-btn" onClick={menuProps.onBackFromNotifications}>
                {t("‹ Back")}
              </button>
              {menuProps.notificationSettings}
            </div>
          ) : (
            <MobileMenuView
              {...menuProps}
              onOpenClock={homeProps?.clockCard ? () => {
                setClockOpen(true)
                onPersonalDestination?.('clock')
              } : undefined}
              onOpenAvailability={isHostShell || isStaffShell ? () => handleTabChange('availability') : undefined}
              onOpenTasks={isHostShell ? () => handleTabChange('tasks') : undefined}
            />
          )
        ) : null}
      </div>
      )}
      {showBottomNav ? (
        <MobileBottomNav activeTab={bottomNavTab} onTabChange={handleTabChange} tabs={resolvedBottomTabs} />
      ) : null}
    </div>
  )
}

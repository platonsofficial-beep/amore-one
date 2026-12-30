import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import {
  cancelInventoryCountSession,
  deleteInventoryCountSession,
  getInventoryCountSession,
  listInventoryCountHomeSessions,
  postInventoryCountFinish,
  previewInventoryCountFinish,
} from '../../services/inventoryCountService'
import { InventoryCountWizard } from './InventoryCountWizard'
import { InventoryCountSessionWorkspace } from './InventoryCountSessionWorkspace'
import { InventoryCountPostedReview } from './InventoryCountPostedReview'
import { InventoryCountCorrectionReview } from './InventoryCountCorrectionReview'
import { staffShelfCountPresentation } from '../../lib/staffShelfCount'
import { formatVenueDateTime } from '../../lib/timeFormatUtils'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'
import { translateStockPlaceName } from '../../lib/stockLabels'

// Last loaded home sessions per workspace. Switching stock tabs
// unmounts this view; without the cache every return flashed
// "Loading…" in all three panels before the same sessions reappeared
// (ghost transition, Platon 2026-12-30). Cached sessions render at
// once and refresh in the background.
const countHomeSessionsCache = new Map()

export function clearInventoryCountHomeCacheForTests() {
  countHomeSessionsCache.clear()
}

function translateCountProgress(label) {
  const text = `${label ?? ''}`
  const items = /^(\d+) (?:\/|από) (\d+) (?:items counted|είδη καταμετρήθηκαν)$/.exec(text)
  if (items) {
    return t('{{counted}} / {{total}} items counted', {
      count: Number(items[1]),
      counted: items[1],
      total: items[2],
    })
  }
  const locations = /^(\d+) \/ (\d+) (?:locations|τοποθεσίες)$/.exec(text)
  if (locations) {
    return t('{{completed}} / {{total}} locations', {
      completed: locations[1],
      total: locations[2],
    })
  }
  const exact = [
    'All locations completed · Waiting for Finish',
    'All locations completed',
    'No items yet',
    'No locations',
  ].find((key) => text === key || text === t(key))
  if (exact) return t(exact)
  return text
}

const OPENABLE_STATUSES = new Set(['in_progress', 'paused', 'counting_complete'])

function formatSessionDate(value, timeZone = '') {
  return formatVenueDateTime(value, timeZone)
}

function formatProgress(session) {
  if (session?.progressLabel) return translateCountProgress(session.progressLabel)
  // Fallback for older payloads
  const total = Number(session?.totalLocations) || 0
  const completed = Number(session?.completedLocations) || 0
  if (total <= 0) return t("No locations")
  return t('{{completed}} / {{total}} locations', { completed, total })
}

function sessionSearchHaystack(session) {
  const shelf = staffShelfCountPresentation(session)
  return [
    shelf?.title,
    session?.countTypeLabel,
    session?.operatorName,
    session?.statusLabel,
    formatInventoryCountSessionStatusLabel(session),
    formatLocations(session),
    formatProgress(session),
  ].join(' ').toLowerCase()
}

function filterCountSessions(sessions, searchTerm = '') {
  const needle = `${searchTerm ?? ''}`.trim().toLowerCase()
  if (!needle) return sessions
  return sessions.filter((session) => sessionSearchHaystack(session).includes(needle))
}

function formatLocations(session) {
  const keys = Array.isArray(session?.locations) ? session.locations.filter(Boolean) : []
  const names = keys.map((key) => translateStockPlaceName(key))
  if (names.length === 0) return '—'
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 3).join(', ')} +${names.length - 3}`
}

/** P8.23.0 — Home/card status: Reversed replaces Posted when reversedAt is set. */
export function formatInventoryCountSessionStatusLabel(session) {
  if (`${session?.reversedAt ?? ''}`.trim()) return 'Reversed'
  return `${session?.statusLabel ?? ''}`.trim() || '—'
}

function InventoryCountSessionCardMeta({ session, onDelete, deleteDisabled = false, timeZone = '' }) {
  const lastUpdate = session.updatedAt || session.postedAt || session.pausedAt || session.startedAt
  const operator = `${session.operatorName ?? ''}`.trim() || '—'
  const shelfCount = staffShelfCountPresentation(session)
  const title = shelfCount?.title || t(session.countTypeLabel)
  const titleLabel = title ? t(title) : title
  const canDelete = typeof onDelete === 'function' && session?.status !== 'posted'
  const statusLabel = formatInventoryCountSessionStatusLabel(session)
  const isReversed = Boolean(`${session?.reversedAt ?? ''}`.trim())

  return (
    <>
      <div className="inventory-count-session-card-top">
        <strong className="inventory-count-session-card-title">{titleLabel}</strong>
        <div className="inventory-count-session-card-top-end">
          <span
            className={`inventory-count-session-pill is-status${isReversed ? ' is-reversed' : ''}`.trim()}
            data-inventory-count-home-status={isReversed ? 'reversed' : `${session?.status ?? ''}`.trim() || 'unknown'}
          >
            {statusLabel === '—' ? statusLabel : t(statusLabel)}
          </span>
          {canDelete ? (
            <button
              type="button"
              className="inventory-count-session-delete-btn"
              aria-label={t('Delete {{title}} inventory count', { title: titleLabel || title })}
              title={t("Delete inventory count")}
              disabled={deleteDisabled}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                onDelete?.(session)
              }}
            >
              ×
            </button>
          ) : null}
        </div>
      </div>
      <dl className="inventory-count-session-card-meta">
        <div>
          <dt>{t("Started")}</dt>
          <dd>{formatSessionDate(session.startedAt, timeZone)}</dd>
        </div>
        <div>
          <dt>{t("Operator")}</dt>
          <dd>{operator}</dd>
        </div>
        <div>
          <dt>{t("Locations")}</dt>
          <dd>{formatLocations(session)}</dd>
        </div>
        <div>
          <dt>{t("Progress")}</dt>
          <dd>{formatProgress(session)}</dd>
        </div>
        {shelfCount?.detail ? (
          <div>
            <dt>{t("Approval")}</dt>
            <dd>{shelfCount.detail}</dd>
          </div>
        ) : null}
        <div data-inventory-count-home-timestamp={isReversed ? 'reversed' : 'updated'}>
          <dt>{isReversed ? t("Reversed on") : t("Last update")}</dt>
          <dd>{formatSessionDate(isReversed ? session.reversedAt : lastUpdate, timeZone)}</dd>
        </div>
      </dl>
    </>
  )
}

function InventoryCountDeleteDialog({
  session,
  isDeleting,
  error,
  onCancel,
  onConfirm,
}) {
  if (!session) return null

  return (
    <div
      className="employee-modal-backdrop inventory-count-delete-dialog-overlay"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="inventory-count-delete-title"
        aria-describedby="inventory-count-delete-body"
        className="inventory-count-delete-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="inventory-count-delete-title" className="inventory-count-delete-dialog-title">
          {t("Delete Inventory Count?")}
        </h2>
        <div id="inventory-count-delete-body" className="inventory-count-delete-dialog-body">
          <p>{t("Are you sure you want to permanently delete this inventory count?")}</p>
          <p>{t("This action cannot be undone.")}</p>
        </div>
        {error ? (
          <p className="inventory-count-session-card-error" role="alert">{error}</p>
        ) : null}
        <div className="inventory-count-delete-dialog-actions">
          <button
            type="button"
            className="ghost-btn"
            disabled={isDeleting}
            onClick={onCancel}
          >
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="primary-btn inventory-count-delete-confirm-btn"
            disabled={isDeleting}
            onClick={onConfirm}
          >
            {isDeleting ? 'Deleting…' : t("Delete Count")}
          </button>
        </div>
      </div>
    </div>
  )
}

function InventoryCountSessionCard({
  session,
  onOpen,
  onReview,
  onPost,
  onCancel,
  onDelete,
  busyAction,
  actionError,
  canManage = true,
  timeZone = '',
}) {
  const isCountingComplete = session.status === 'counting_complete'
  const isPosted = session.status === 'posted'
  const canOpenActive = OPENABLE_STATUSES.has(session.status) && !isCountingComplete
  const staffCanContinue = !canManage && session.status === 'in_progress'
  const canOpen = staffCanContinue || (canManage && (canOpenActive || isPosted))
  const isBusy = Boolean(busyAction)
  const displayStatusLabel = formatInventoryCountSessionStatusLabel(session)

  if (isCountingComplete) {
    return (
      <div
        className={`inventory-count-session-card is-${session.status}${canManage ? ' has-actions' : ''}`}
        aria-label={`${staffShelfCountPresentation(session)?.title || t(session.countTypeLabel)}, ${displayStatusLabel}`}
      >
        <InventoryCountSessionCardMeta
          session={session}
          onDelete={canManage ? onDelete : undefined}
          deleteDisabled={isBusy}
          timeZone={timeZone}
        />
        {canManage ? (
        <div className="inventory-count-session-card-actions">
          <button
            type="button"
            className="ghost-btn inventory-count-home-action-btn"
            onClick={() => onReview?.(session)}
            disabled={isBusy}
          >
            {t("Review")}
          </button>
          <button
            type="button"
            className="primary-btn inventory-count-home-action-btn"
            onClick={() => onPost?.(session)}
            disabled={isBusy}
          >
            {busyAction === 'post' ? t('Posting…') : t("Post Count")}
          </button>
          <button
            type="button"
            className="ghost-btn danger-text inventory-count-home-action-btn"
            onClick={() => onCancel?.(session)}
            disabled={isBusy}
          >
            {busyAction === 'cancel' ? t('Cancelling…') : t("Cancel Count")}
          </button>
        </div>
        ) : null}
        {actionError ? (
          <p className="inventory-count-session-card-error" role="alert">{actionError}</p>
        ) : null}
      </div>
    )
  }

  return (
    <div
      className={`inventory-count-session-card is-${session.status}${canOpen ? '' : ' is-readonly'}${staffCanContinue ? ' has-actions' : ''}`}
      role={canOpen ? 'button' : undefined}
      tabIndex={canOpen && !isBusy ? 0 : undefined}
      aria-disabled={canOpen ? undefined : true}
      aria-label={`${staffShelfCountPresentation(session)?.title || t(session.countTypeLabel)}, ${displayStatusLabel}`}
      data-inventory-count-card-openable={canOpen ? 'true' : 'false'}
      onClick={() => {
        if (canOpen && !isBusy) onOpen?.(session)
      }}
      onKeyDown={(event) => {
        if (!canOpen || isBusy) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen?.(session)
        }
      }}
    >
      <InventoryCountSessionCardMeta
        session={session}
        onDelete={canManage ? onDelete : undefined}
        deleteDisabled={isBusy}
        timeZone={timeZone}
      />
      {staffCanContinue || (canOpen && session.status === 'paused') ? (
        <div className="inventory-count-session-card-actions">
          <button
            type="button"
            className="primary-btn inventory-count-home-action-btn"
            disabled={isBusy}
            onClick={(event) => {
              event.stopPropagation()
              if (!isBusy) onOpen?.(session)
            }}
          >
            {t("Continue")}
          </button>
        </div>
      ) : null}
      {actionError ? (
        <p className="inventory-count-session-card-error" role="alert">{actionError}</p>
      ) : null}
    </div>
  )
}

function InventoryCountSessionPanel({
  title,
  sessions,
  emptyTitle,
  emptyCopy,
  isLoading,
  onOpenSession,
  onReviewSession,
  onPostSession,
  onCancelSession,
  onDeleteSession,
  busySessionId,
  busyAction,
  actionErrors,
  canManage = true,
  timeZone = '',
}) {
  const hasSessions = sessions.length > 0

  return (
    <article className="panel staff-panel inventory-count-panel">
      <h3 className="inventory-count-panel-title">{title}</h3>
      {isLoading ? (
        <p className="inventory-count-panel-loading" role="status">{t("Loading…")}</p>
      ) : hasSessions ? (
        <div className="inventory-count-session-list" role="list">
          {sessions.map((session) => (
            <div key={session.id} role="listitem">
              <InventoryCountSessionCard
                session={session}
                onOpen={onOpenSession}
                onReview={onReviewSession}
                onPost={onPostSession}
                onCancel={onCancelSession}
                onDelete={onDeleteSession}
                busyAction={busySessionId === session.id ? busyAction : ''}
                actionError={actionErrors?.[session.id] || ''}
                canManage={canManage}
                timeZone={timeZone}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="stock-empty-state">
          <h4>{emptyTitle}</h4>
          {emptyCopy ? <p>{emptyCopy}</p> : null}
        </div>
      )}
    </article>
  )
}

export function InventoryCountView({
  initialOpenSessionId = null,
  initialOpenWizard = 0,
  onInitialOpenSessionApplied,
  canManage = true,
  timeZone = '',
  searchTerm = '',
} = {}) {
  const { workspace } = useAuth()
  const workspaceId = `${workspace?.id ?? ''}`.trim()

  const [isWizardOpen, setIsWizardOpen] = useState(false)
  const appliedWizardTokenRef = useRef(0)
  const [isSessionOpen, setIsSessionOpen] = useState(false)
  const [isPostedReviewOpen, setIsPostedReviewOpen] = useState(false)
  const [isCorrectionReviewOpen, setIsCorrectionReviewOpen] = useState(false)
  const [activeSessionId, setActiveSessionId] = useState('')
  const [activeWorkspaceId, setActiveWorkspaceId] = useState('')
  const [postedReviewSessionId, setPostedReviewSessionId] = useState('')
  const [postedReviewWorkspaceId, setPostedReviewWorkspaceId] = useState('')
  const [postedReviewNotice, setPostedReviewNotice] = useState('')
  const [pageNotice, setPageNotice] = useState('')
  const cachedHomeSessions = workspaceId ? countHomeSessionsCache.get(workspaceId) : null
  const [isLoadingSessions, setIsLoadingSessions] = useState(Boolean(workspaceId) && !cachedHomeSessions)
  const [loadError, setLoadError] = useState('')
  const [activeSessions, setActiveSessions] = useState(cachedHomeSessions?.active ?? [])
  const [pausedSessions, setPausedSessions] = useState(cachedHomeSessions?.paused ?? [])
  const [recentSessions, setRecentSessions] = useState(cachedHomeSessions?.recent ?? [])
  const [busySessionId, setBusySessionId] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [actionErrors, setActionErrors] = useState({})
  const [pendingDeleteSession, setPendingDeleteSession] = useState(null)
  const [deleteDialogError, setDeleteDialogError] = useState('')
  const pendingOpenSessionIdRef = useRef('')
  const searchNeedle = `${searchTerm ?? ''}`.trim()
  const visibleActiveSessions = filterCountSessions(activeSessions, searchNeedle)
  const visiblePausedSessions = filterCountSessions(pausedSessions, searchNeedle)
  const visibleRecentSessions = filterCountSessions(recentSessions, searchNeedle)
  const totalSessionCount = activeSessions.length + pausedSessions.length + recentSessions.length
  const visibleSessionCount = visibleActiveSessions.length + visiblePausedSessions.length + visibleRecentSessions.length

  const loadHomeSessions = useCallback(async () => {
    if (!workspaceId) {
      setActiveSessions([])
      setPausedSessions([])
      setRecentSessions([])
      setIsLoadingSessions(false)
      setLoadError('')
      return
    }

    const cached = countHomeSessionsCache.get(workspaceId)
    if (cached) {
      setActiveSessions(cached.active)
      setPausedSessions(cached.paused)
      setRecentSessions(cached.recent)
    } else {
      setIsLoadingSessions(true)
    }
    setLoadError('')
    try {
      const next = await listInventoryCountHomeSessions({ workspaceId })
      const sessions = {
        active: next.active ?? [],
        paused: next.paused ?? [],
        recent: next.recent ?? [],
      }
      countHomeSessionsCache.set(workspaceId, sessions)
      setActiveSessions(sessions.active)
      setPausedSessions(sessions.paused)
      setRecentSessions(sessions.recent)
    } catch (error) {
      if (!cached) {
        setActiveSessions([])
        setPausedSessions([])
        setRecentSessions([])
        setLoadError(t("Unable to load inventory count sessions right now."))
      }
    } finally {
      setIsLoadingSessions(false)
    }
  }, [workspaceId])

  useEffect(() => {
    void loadHomeSessions()
  }, [loadHomeSessions])

  useEffect(() => {
    const token = Number(initialOpenWizard) || 0
    if (!canManage || token <= 0 || token === appliedWizardTokenRef.current) return
    appliedWizardTokenRef.current = token
    setIsWizardOpen(true)
  }, [canManage, initialOpenWizard])

  useEffect(() => {
    if (!canManage) {
      if (`${initialOpenSessionId ?? ''}`.trim()) {
        onInitialOpenSessionApplied?.()
      }
      pendingOpenSessionIdRef.current = ''
      return undefined
    }

    const fromProp = `${initialOpenSessionId ?? ''}`.trim()
    if (fromProp) {
      pendingOpenSessionIdRef.current = fromProp
      onInitialOpenSessionApplied?.()
    }

    const sessionId = pendingOpenSessionIdRef.current
    if (!sessionId) return undefined

    if (!workspaceId) {
      pendingOpenSessionIdRef.current = ''
      setPageNotice(t('That inventory count could not be opened right now.'))
      return undefined
    }

    let cancelled = false

    const openLinkedSession = async () => {
      try {
        const session = await getInventoryCountSession({
          workspaceId,
          sessionId,
        })
        if (cancelled) return

        if (session.status === 'posted') {
          pendingOpenSessionIdRef.current = ''
          setIsSessionOpen(false)
          setActiveSessionId('')
          setActiveWorkspaceId('')
          setPostedReviewSessionId(session.id)
          setPostedReviewWorkspaceId(`${session.workspaceId || workspaceId}`)
          setPostedReviewNotice('')
          setIsPostedReviewOpen(true)
          setIsCorrectionReviewOpen(false)
          setPageNotice('')
          return
        }

        if (!OPENABLE_STATUSES.has(session.status)) {
          pendingOpenSessionIdRef.current = ''
          setIsSessionOpen(false)
          setActiveSessionId('')
          setActiveWorkspaceId('')
          setIsPostedReviewOpen(false)
          setIsCorrectionReviewOpen(false)
          setPostedReviewSessionId('')
          setPostedReviewWorkspaceId('')
          setPageNotice(t('That inventory count is no longer open.'))
          void loadHomeSessions()
          return
        }

        pendingOpenSessionIdRef.current = ''
        setPageNotice('')
        setIsPostedReviewOpen(false)
        setIsCorrectionReviewOpen(false)
        setPostedReviewSessionId('')
        setPostedReviewWorkspaceId('')
        setActiveSessionId(session.id)
        setActiveWorkspaceId(`${session.workspaceId || workspaceId}`)
        setIsSessionOpen(true)
      } catch {
        if (cancelled) return
        pendingOpenSessionIdRef.current = ''
        setIsSessionOpen(false)
        setActiveSessionId('')
        setActiveWorkspaceId('')
        setPageNotice(t('That inventory count could not be found. It may already be closed.'))
        void loadHomeSessions()
      }
    }

    void openLinkedSession()
    return () => {
      cancelled = true
    }
  }, [
    canManage,
    initialOpenSessionId,
    workspaceId,
    loadHomeSessions,
    onInitialOpenSessionApplied,
  ])

  const clearActionError = (sessionId) => {
    setActionErrors((current) => {
      if (!current[sessionId]) return current
      const next = { ...current }
      delete next[sessionId]
      return next
    })
  }

  const setActionError = (sessionId, message) => {
    setActionErrors((current) => ({
      ...current,
      [sessionId]: message,
    }))
  }

  const openSession = (session) => {
    const staffCanContinue = !canManage && session?.status === 'in_progress'
    if (!canManage && !staffCanContinue) return
    const sessionId = `${session?.id ?? ''}`.trim()
    const nextWorkspaceId = `${session?.workspaceId ?? workspaceId}`.trim()
    if (!sessionId || !nextWorkspaceId) return
    if (!OPENABLE_STATUSES.has(session.status)) return

    setPageNotice('')
    clearActionError(sessionId)
    setIsPostedReviewOpen(false)
    setIsCorrectionReviewOpen(false)
    setPostedReviewSessionId('')
    setPostedReviewWorkspaceId('')
    setActiveSessionId(sessionId)
    setActiveWorkspaceId(nextWorkspaceId)
    setIsSessionOpen(true)
  }

  const openPostedReview = (session) => {
    if (!canManage) return
    const sessionId = `${session?.id ?? ''}`.trim()
    const nextWorkspaceId = `${session?.workspaceId ?? workspaceId}`.trim()
    if (!sessionId || !nextWorkspaceId) return
    if (session.status !== 'posted') return

    setPageNotice('')
    clearActionError(sessionId)
    setIsSessionOpen(false)
    setActiveSessionId('')
    setActiveWorkspaceId('')
    setPostedReviewSessionId(sessionId)
    setPostedReviewWorkspaceId(nextWorkspaceId)
    setPostedReviewNotice('')
    setIsCorrectionReviewOpen(false)
    setIsPostedReviewOpen(true)
  }

  const handleOpenHomeCard = (session) => {
    if (session?.status === 'posted') {
      openPostedReview(session)
      return
    }
    openSession(session)
  }

  const handleExitSession = () => {
    setIsSessionOpen(false)
    setActiveSessionId('')
    setActiveWorkspaceId('')
    void loadHomeSessions()
  }

  const handleExitPostedReview = () => {
    setIsPostedReviewOpen(false)
    setIsCorrectionReviewOpen(false)
    setPostedReviewSessionId('')
    setPostedReviewWorkspaceId('')
    setPostedReviewNotice('')
    void loadHomeSessions()
  }

  const handleOpenCorrectionReview = () => {
    if (!postedReviewSessionId) return
    setPostedReviewNotice('')
    setIsCorrectionReviewOpen(true)
  }

  const handleCancelCorrectionReview = () => {
    setIsCorrectionReviewOpen(false)
  }

  const handleCorrectionApplied = ({ message } = {}) => {
    setIsCorrectionReviewOpen(false)
    void message
    setPostedReviewNotice(t("Inventory count corrections applied successfully."))
  }

  const handleSessionPosted = ({ message } = {}) => {
    handleExitSession()
    void message
    setPageNotice(t("Inventory count posted successfully."))
  }

  const handlePostSession = async (session) => {
    if (!canManage) return
    const sessionId = `${session?.id ?? ''}`.trim()
    const nextWorkspaceId = `${session?.workspaceId ?? workspaceId}`.trim()
    if (!sessionId || !nextWorkspaceId || busySessionId) return

    setBusySessionId(sessionId)
    setBusyAction('post')
    clearActionError(sessionId)
    setPageNotice('')

    try {
      const preview = await previewInventoryCountFinish({
        workspaceId: nextWorkspaceId,
        sessionId,
      })
      if (!preview?.canPost) {
        throw new Error(
          'This count has blocking issues. Open Review to resolve them before posting.',
        )
      }

      await postInventoryCountFinish({
        workspaceId: nextWorkspaceId,
        sessionId,
      })

      setPageNotice(t("Inventory count posted successfully."))
      await loadHomeSessions()
    } catch (error) {
      setActionError(sessionId, localizedErrorMessage(error, t("Unable to post inventory count right now.")))
    } finally {
      setBusySessionId('')
      setBusyAction('')
    }
  }

  const handleCancelSession = async (session) => {
    if (!canManage) return
    const sessionId = `${session?.id ?? ''}`.trim()
    const nextWorkspaceId = `${session?.workspaceId ?? workspaceId}`.trim()
    if (!sessionId || !nextWorkspaceId || busySessionId) return

    const confirmed = window.confirm(
      t('Cancel this inventory count? Counted values will be discarded and the session will close without posting.'),
    )
    if (!confirmed) return

    setBusySessionId(sessionId)
    setBusyAction('cancel')
    clearActionError(sessionId)
    setPageNotice('')

    try {
      await cancelInventoryCountSession({
        workspaceId: nextWorkspaceId,
        sessionId,
      })
      setPageNotice(t('Inventory count cancelled.'))
      await loadHomeSessions()
    } catch (error) {
      setActionError(sessionId, localizedErrorMessage(error, t("Unable to cancel inventory count right now.")))
    } finally {
      setBusySessionId('')
      setBusyAction('')
    }
  }

  const handleRequestDeleteSession = (session) => {
    if (!canManage) return
    const sessionId = `${session?.id ?? ''}`.trim()
    if (!sessionId || busySessionId) return
    // P8.22.1: posted sessions are not deletable (server also enforces).
    if (`${session?.status ?? ''}`.trim() === 'posted') return
    clearActionError(sessionId)
    setDeleteDialogError('')
    setPendingDeleteSession(session)
  }

  const handleCloseDeleteDialog = () => {
    if (busyAction === 'delete') return
    setPendingDeleteSession(null)
    setDeleteDialogError('')
  }

  const handleConfirmDeleteSession = async () => {
    const session = pendingDeleteSession
    const sessionId = `${session?.id ?? ''}`.trim()
    const nextWorkspaceId = `${session?.workspaceId ?? workspaceId}`.trim()
    if (!sessionId || !nextWorkspaceId || (busySessionId && busySessionId !== sessionId)) return

    setBusySessionId(sessionId)
    setBusyAction('delete')
    setDeleteDialogError('')
    setPageNotice('')

    try {
      await deleteInventoryCountSession({
        workspaceId: nextWorkspaceId,
        sessionId,
      })
      setPendingDeleteSession(null)
      setPageNotice(t('Inventory count deleted.'))
      await loadHomeSessions()
    } catch (error) {
      setDeleteDialogError(localizedErrorMessage(error, t("Unable to delete inventory count right now.")))
    } finally {
      setBusySessionId('')
      setBusyAction('')
    }
  }

  if (isCorrectionReviewOpen) {
    return (
      <InventoryCountCorrectionReview
        sessionId={postedReviewSessionId}
        workspaceId={postedReviewWorkspaceId || workspaceId}
        onCancel={handleCancelCorrectionReview}
        onApplied={handleCorrectionApplied}
      />
    )
  }

  if (isPostedReviewOpen) {
    return (
      <InventoryCountPostedReview
        sessionId={postedReviewSessionId}
        workspaceId={postedReviewWorkspaceId || workspaceId}
        onClose={handleExitPostedReview}
        onSuggestCorrection={handleOpenCorrectionReview}
        notice={postedReviewNotice}
        timeZone={timeZone}
      />
    )
  }

  if (isSessionOpen) {
    return (
      <InventoryCountSessionWorkspace
        sessionId={activeSessionId}
        workspaceId={activeWorkspaceId}
        canManage={canManage}
        onExit={handleExitSession}
        onPosted={handleSessionPosted}
      />
    )
  }

  return (
    <section className="inventory-count-page" aria-label={t("Counts")} data-help="stock.count-page">
      <header className="inventory-count-header">
        <div className="inventory-count-header-copy">
          <h2 className="inventory-count-title">{t("Counts")}</h2>
          <p className="inventory-count-subtitle">
            {t("Count inventory by location, review variances, and post verified stock levels.")}
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            className="primary-btn inventory-count-start-btn"
            data-help="stock.start-count"
            onClick={() => setIsWizardOpen(true)}
          >
            {t("Start count")}
          </button>
        ) : null}
      </header>

      {pageNotice ? (
        <div className="staff-status-banner auth-banner-success" role="status">
          {pageNotice}
        </div>
      ) : null}

      {loadError ? (
        <div className="staff-status-banner auth-banner-error" role="alert">
          {loadError}
        </div>
      ) : null}

      {searchNeedle ? (
        <p className="inventory-count-search-status" role="status">
          {visibleSessionCount === 0
            ? t('No counts match “{{search}}”.', { search: searchNeedle })
            : t('Showing {{visible}} of {{total}} count.', { count: totalSessionCount, visible: visibleSessionCount, total: totalSessionCount })}
        </p>
      ) : null}

      <div
        className={`inventory-count-foundation-grid${
          !isLoadingSessions && activeSessions.length === 0 && pausedSessions.length === 0
            ? ' is-recent-only'
            : ''
        }`}
        aria-label={t("Inventory count status")}
      >
        {!isLoadingSessions && activeSessions.length === 0 && pausedSessions.length === 0 ? (
          <div className="inventory-count-quiet-empty">
            <p>{t("No active counts.")}</p>
          </div>
        ) : (
          <>
            <InventoryCountSessionPanel
              title={t("Active counts")}
              sessions={visibleActiveSessions}
              emptyTitle={searchNeedle && activeSessions.length > 0 ? t("No active counts match this search.") : t("No active counts.")}
              emptyCopy=""
              isLoading={isLoadingSessions}
              onOpenSession={openSession}
              onReviewSession={openSession}
              onPostSession={handlePostSession}
              onCancelSession={handleCancelSession}
              onDeleteSession={handleRequestDeleteSession}
              busySessionId={busySessionId}
              busyAction={busyAction}
              actionErrors={actionErrors}
              canManage={canManage}
              timeZone={timeZone}
            />
            <InventoryCountSessionPanel
              title={t("Paused counts")}
              sessions={visiblePausedSessions}
              emptyTitle={searchNeedle && pausedSessions.length > 0 ? t("No paused counts match this search.") : t("No paused counts.")}
              emptyCopy=""
              isLoading={isLoadingSessions}
              onOpenSession={openSession}
              onDeleteSession={handleRequestDeleteSession}
              busySessionId={busySessionId}
              busyAction={busyAction}
              actionErrors={actionErrors}
              canManage={canManage}
              timeZone={timeZone}
            />
          </>
        )}
        <InventoryCountSessionPanel
          title={t("Recent counts")}
          sessions={visibleRecentSessions}
          emptyTitle={searchNeedle && recentSessions.length > 0 ? t("No completed counts match this search.") : t("No completed counts yet.")}
          emptyCopy=""
          isLoading={isLoadingSessions}
          onOpenSession={handleOpenHomeCard}
          onDeleteSession={handleRequestDeleteSession}
          busySessionId={busySessionId}
          busyAction={busyAction}
          actionErrors={actionErrors}
          canManage={canManage}
          timeZone={timeZone}
        />
      </div>

      <aside className="panel staff-panel inventory-count-howto" aria-label={t("How Inventory Count will work")}>
        <h3 className="inventory-count-panel-title">{t("How Inventory Count will work")}</h3>
        <ol className="inventory-count-howto-steps">
          <li>{t("Choose locations or items")}</li>
          <li>{t("Count and review variances")}</li>
          <li>{t("Post verified stock levels")}</li>
        </ol>
      </aside>

      {canManage ? (
        <>
          <InventoryCountWizard
            isOpen={isWizardOpen}
            onClose={() => setIsWizardOpen(false)}
            onStartSession={(result) => {
              const sessionId = `${result?.sessionId ?? result?.session?.id ?? ''}`.trim()
              const nextWorkspaceId = `${result?.workspaceId ?? result?.session?.workspaceId ?? ''}`.trim()
              setPageNotice('')
              setActiveSessionId(sessionId)
              setActiveWorkspaceId(nextWorkspaceId)
              setIsWizardOpen(false)
              setIsSessionOpen(true)
            }}
          />

          <InventoryCountDeleteDialog
            session={pendingDeleteSession}
            isDeleting={busyAction === 'delete' && busySessionId === pendingDeleteSession?.id}
            error={deleteDialogError}
            onCancel={handleCloseDeleteDialog}
            onConfirm={() => {
              void handleConfirmDeleteSession()
            }}
          />
        </>
      ) : null}
    </section>
  )
}

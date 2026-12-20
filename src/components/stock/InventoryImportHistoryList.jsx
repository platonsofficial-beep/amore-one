import { useEffect, useState } from 'react'
import { formatTimestampDayAndTime24 } from '../../lib/timeFormatUtils'
import {
  checkInventoryImportUndoEligibility as checkInventoryImportUndoEligibilityDefault,
  formatInventoryImportWizardError,
  isInventoryImportFunctionMissing,
  undoInventoryImportSession as undoInventoryImportSessionDefault,
} from '../../services/inventoryImportService'
import { listRecentInventoryImportSessions as listRecentInventoryImportSessionsDefault } from '../../services/inventoryImportHistoryService'
import { InventoryImportUndoConfirm } from './InventoryImportUndoConfirm'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'

export function InventoryImportHistoryList({
  workspaceId = '',
  timeZone = '',
  refreshKey = 0,
  listRecentInventoryImportSessions = listRecentInventoryImportSessionsDefault,
  checkInventoryImportUndoEligibility = checkInventoryImportUndoEligibilityDefault,
  undoInventoryImportSession = undoInventoryImportSessionDefault,
}) {
  const [sessions, setSessions] = useState([])
  const [eligibilityById, setEligibilityById] = useState({})
  const [loadError, setLoadError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [confirmSessionId, setConfirmSessionId] = useState('')
  const [undoError, setUndoError] = useState('')
  const [isUndoing, setIsUndoing] = useState(false)

  useEffect(() => {
    const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
    if (!normalizedWorkspaceId) {
      setSessions([])
      setEligibilityById({})
      setLoadError('')
      setIsLoading(false)
      return undefined
    }

    let cancelled = false
    setIsLoading(true)
    setLoadError('')
    listRecentInventoryImportSessions({ workspaceId: normalizedWorkspaceId })
      .then((rows) => {
        if (cancelled) return
        setSessions(Array.isArray(rows) ? rows : [])
      })
      .catch((error) => {
        if (cancelled) return
        setSessions([])
        setLoadError(localizedErrorMessage(error, t("Could not load recent imports.")))
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [workspaceId, refreshKey, listRecentInventoryImportSessions])

  useEffect(() => {
    const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
    const completed = sessions.filter((session) => session.status === 'completed')
    if (!normalizedWorkspaceId || completed.length === 0) {
      setEligibilityById({})
      return undefined
    }

    let cancelled = false
    setEligibilityById({})
    Promise.all(completed.map(async (session) => {
      try {
        const result = await checkInventoryImportUndoEligibility({
          workspaceId: normalizedWorkspaceId,
          sessionId: session.id,
        })
        return [session.id, {
          allowed: result?.allowed === true,
          reasons: Array.isArray(result?.reasons) ? result.reasons.filter(Boolean) : [],
          hidden: false,
        }]
      } catch (error) {
        if (isInventoryImportFunctionMissing(error)) {
          return [session.id, { allowed: false, reasons: [], hidden: true }]
        }
        return [session.id, {
          allowed: false,
          reasons: [formatInventoryImportWizardError(error, t('This import cannot be undone right now.'))],
          hidden: false,
        }]
      }
    })).then((entries) => {
      if (!cancelled) setEligibilityById(Object.fromEntries(entries))
    })

    return () => {
      cancelled = true
    }
  }, [sessions, workspaceId, checkInventoryImportUndoEligibility])

  async function handleConfirmUndo() {
    const sessionId = `${confirmSessionId ?? ''}`.trim()
    const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
    if (!sessionId || !normalizedWorkspaceId || isUndoing) return
    setIsUndoing(true)
    setUndoError('')
    try {
      await undoInventoryImportSession({
        workspaceId: normalizedWorkspaceId,
        sessionId,
      })
      setConfirmSessionId('')
      setSessions((current) => current.map((session) => (
        session.id === sessionId
          ? { ...session, status: 'cancelled', statusLabel: 'Cancelled' }
          : session
      )))
      setEligibilityById((current) => {
        const next = { ...current }
        delete next[sessionId]
        return next
      })
    } catch (error) {
      setUndoError(formatInventoryImportWizardError(error, t('Failed to undo this import.')))
    } finally {
      setIsUndoing(false)
    }
  }

  return (
    <section className="inventory-import-history" aria-label={t("Recent imports")} data-import-history="list">
      <header className="inventory-import-history-header">
        <h3 className="inventory-import-history-title">{t("Recent imports")}</h3>
        <p className="inventory-import-history-copy">
          {t("Recent imports stay on this page after you finish.")}
        </p>
      </header>

      {isLoading ? (
        <p className="inventory-import-history-status" role="status">{t("Loading recent imports…")}</p>
      ) : null}
      {loadError ? (
        <p className="inventory-import-history-error" role="alert">{loadError}</p>
      ) : null}
      {!isLoading && !loadError && sessions.length === 0 ? (
        <p className="inventory-import-history-status">{t("No imports yet.")}</p>
      ) : null}

      {sessions.length > 0 ? (
        <div className="inventory-import-history-scroll">
        <table className="inventory-import-history-table">
          <thead>
            <tr>
              <th>{t("When")}</th>
              <th>{t("Who")}</th>
              <th>{t("File")}</th>
              <th>{t("Result")}</th>
              <th>{t("Status")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
          {sessions.map((session) => {
            const eligibility = eligibilityById[session.id]
            const showUndo = session.status === 'completed' && eligibility?.allowed === true
            const reasons = session.status === 'completed' && eligibility && !eligibility.allowed && !eligibility.hidden
              ? eligibility.reasons
              : []
            return (
              <tr
                key={session.id}
                className="inventory-import-history-item"
                data-import-history-session={session.id}
              >
                <td className="inventory-import-history-when">
                  {formatTimestampDayAndTime24(session.occurredAt, '—', timeZone)}
                </td>
                <td className="inventory-import-history-who">{session.actorName || 'Unknown'}</td>
                <td className="inventory-import-history-file">{session.sourceFilename || '—'}</td>
                <td className="inventory-import-history-counts">
                  Created {session.createdCount} · Linked {session.linkedCount}
                </td>
                <td>
                  <span className={`inventory-import-status-pill tone-${session.status || 'unknown'}`}>
                    {session.statusLabel}
                  </span>
                </td>
                <td>
                {showUndo ? (
                  <button
                    type="button"
                    className="ghost-btn inventory-import-undo-btn"
                    data-undo-import="open"
                    onClick={() => {
                      setUndoError('')
                      setConfirmSessionId(session.id)
                    }}
                  >
                    {t("Undo import")}
                  </button>
                ) : null}
                {reasons.length > 0 ? (
                  <ul className="inventory-import-history-reasons" data-import-undo-reasons={session.id}>
                    {reasons.map((reason, index) => (
                      <li key={`${session.id}-${index}`}>{reason}</li>
                    ))}
                  </ul>
                ) : null}
                {session.status === 'completed' && eligibility && !eligibility.allowed && !eligibility.hidden && reasons.length === 0 ? (
                  <p className="inventory-import-history-reasons">{t("This import cannot be undone.")}</p>
                ) : null}
              </td>
              </tr>
            )
          })}
          </tbody>
        </table>
        </div>
      ) : null}

      {undoError ? (
        <p className="inventory-import-history-error" role="alert">{undoError}</p>
      ) : null}
      {confirmSessionId ? (
        <InventoryImportUndoConfirm
          titleId="inventory-import-history-undo-title"
          onCancel={() => {
            if (!isUndoing) setConfirmSessionId('')
          }}
          onConfirm={handleConfirmUndo}
          isUndoing={isUndoing}
        />
      ) : null}
    </section>
  )
}

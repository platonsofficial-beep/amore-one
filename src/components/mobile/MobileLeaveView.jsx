import { useCallback, useEffect, useMemo, useState } from 'react'
import { LEAVE_STATUS } from '../../lib/leave/leaveConstants'
import { computeLeaveBalance, countLeaveDaysInYear } from '../../lib/leave/leaveBalance'
import { resolveEmployeeWorkspaceId } from '../../services/availabilityService'
import {
  fetchEmployeeAnnualLeaveDays,
  fetchEmployeeLeaveHistory,
  withdrawLeaveRequest,
} from '../../services/leaveService'
import { RequestLeaveModal, leaveTypeLabel } from '../team/RequestLeaveModal'
import { t } from '../../i18n/i18n'

function formatDays(value) {
  if (value === null || value === undefined) return '—'
  return `${value}`
}

function statusLabel(status) {
  const normalized = `${status ?? ''}`.trim().toLowerCase()
  if (normalized === LEAVE_STATUS.PENDING) return t("Pending")
  if (normalized === LEAVE_STATUS.APPROVED) return t("Approved")
  if (normalized === LEAVE_STATUS.REJECTED) return t("Rejected")
  if (normalized === LEAVE_STATUS.CANCELLED) return t("Cancelled")
  return normalized
}

export function MobileLeaveView({
  employeeId = '',
  needsEmployeeLink = false,
}) {
  const [workspaceId, setWorkspaceId] = useState('')
  const [entitlementDays, setEntitlementDays] = useState(null)
  const [records, setRecords] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isRequestOpen, setIsRequestOpen] = useState(false)
  const [withdrawingId, setWithdrawingId] = useState('')

  const resolvedEmployeeId = `${employeeId ?? ''}`.trim()
  const year = new Date().getFullYear()

  const balance = useMemo(() => computeLeaveBalance({
    entitlementDays,
    leaveRequests: records,
    year,
  }), [entitlementDays, records, year])

  const loadLeave = useCallback(async () => {
    if (!resolvedEmployeeId || needsEmployeeLink) {
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    setErrorMessage('')

    try {
      const resolvedWorkspaceId = await resolveEmployeeWorkspaceId(resolvedEmployeeId)
      setWorkspaceId(resolvedWorkspaceId)

      const [historyResult, entitlementResult] = await Promise.allSettled([
        fetchEmployeeLeaveHistory(resolvedWorkspaceId, resolvedEmployeeId),
        fetchEmployeeAnnualLeaveDays(resolvedWorkspaceId, resolvedEmployeeId),
      ])

      if (historyResult.status === 'fulfilled') {
        setRecords(historyResult.value)
      } else {
        setRecords([])
        setErrorMessage(historyResult.reason?.message || t("Unable to load leave history right now."))
      }

      // Entitlement is best-effort: before the leave_balance migration is
      // applied it reads as unknown instead of blocking the whole screen.
      setEntitlementDays(
        entitlementResult.status === 'fulfilled' ? entitlementResult.value : null,
      )
    } catch (error) {
      setErrorMessage(error?.message || t("Unable to load leave history right now."))
    } finally {
      setIsLoading(false)
    }
  }, [needsEmployeeLink, resolvedEmployeeId])

  useEffect(() => {
    loadLeave()
  }, [loadLeave])

  const handleWithdraw = async (record) => {
    if (!workspaceId || !record?.id || withdrawingId) return
    setWithdrawingId(record.id)
    setErrorMessage('')
    setSuccessMessage('')

    try {
      await withdrawLeaveRequest(workspaceId, record.id)
      setSuccessMessage(t("Leave request withdrawn."))
      await loadLeave()
    } catch (error) {
      setErrorMessage(error?.message || t("Unable to withdraw the leave request right now."))
    } finally {
      setWithdrawingId('')
    }
  }

  const handleRequestClose = () => {
    setIsRequestOpen(false)
    loadLeave()
  }

  if (needsEmployeeLink || !resolvedEmployeeId) {
    return (
      <div className="mobile-screen mobile-leave">
        <header className="mobile-screen-header">
          <p className="mobile-screen-eyebrow">{t("Schedule")}</p>
          <h1 className="mobile-screen-title">{t("Leave")}</h1>
        </header>
        <section className="mobile-card tone-neutral">
          <p className="mobile-card-detail">{t("Link your employee profile to manage leave.")}</p>
        </section>
      </div>
    )
  }

  return (
    <div className="mobile-screen mobile-leave">
      <header className="mobile-screen-header">
        <p className="mobile-screen-eyebrow">{t("Schedule")}</p>
        <h1 className="mobile-screen-title">{t("Leave")}</h1>
        <p className="mobile-screen-subtitle">{`${t("Leave balance")} ${year}`}</p>
      </header>

      {isLoading ? (
        <section className="mobile-card tone-neutral" aria-live="polite">
          <p className="mobile-card-detail">{t("Loading leave history…")}</p>
        </section>
      ) : null}

      {!isLoading && errorMessage ? (
        <section className="mobile-availability-banner mobile-availability-banner-error" role="alert">
          <p>{errorMessage}</p>
          <button type="button" className="mobile-secondary-btn" onClick={loadLeave}>
            {t("Retry")}
          </button>
        </section>
      ) : null}

      {successMessage ? (
        <section className="mobile-availability-banner mobile-availability-banner-success" role="status">
          <p>{successMessage}</p>
        </section>
      ) : null}

      {!isLoading ? (
        <>
          <div className="mobile-leave-balance-grid">
            <section className="mobile-card mobile-leave-balance-stat">
              <span className="mobile-leave-balance-value">{formatDays(balance.entitlementDays)}</span>
              <span className="mobile-leave-balance-label">{t("Days entitled")}</span>
            </section>
            <section className="mobile-card mobile-leave-balance-stat">
              <span className="mobile-leave-balance-value">{formatDays(balance.usedDays)}</span>
              <span className="mobile-leave-balance-label">{t("Days used")}</span>
            </section>
            <section className="mobile-card mobile-leave-balance-stat">
              <span className="mobile-leave-balance-value">{formatDays(balance.remainingDays)}</span>
              <span className="mobile-leave-balance-label">{t("Days remaining")}</span>
            </section>
          </div>

          {balance.entitlementDays === null ? (
            <p className="mobile-availability-week-hint">
              {t("Your annual leave entitlement has not been set yet. Ask your manager.")}
            </p>
          ) : null}
          {balance.pendingDays > 0 ? (
            <p className="mobile-availability-week-hint">
              {`${t("Pending approval")}: ${balance.pendingDays} ${t("days")}`}
            </p>
          ) : null}

          <div className="mobile-availability-actions">
            <button
              type="button"
              className="mobile-primary-btn mobile-availability-save-btn"
              onClick={() => setIsRequestOpen(true)}
              disabled={!workspaceId}
            >
              {t("Request Leave")}
            </button>
          </div>

          <h2 className="mobile-availability-day-title">{t("My Leave History")}</h2>
          {records.length === 0 ? (
            <section className="mobile-card tone-neutral">
              <p className="mobile-card-detail">{t("You haven't submitted any leave requests yet.")}</p>
            </section>
          ) : (
            <div className="mobile-availability-days">
              {records.map((record) => {
                const durationDays = countLeaveDaysInYear(record, year)
                  || countLeaveDaysInYear(record, Number(`${record.startDate}`.slice(0, 4)))
                return (
                  <article key={record.id} className="mobile-card mobile-leave-request-row">
                    <div className="mobile-leave-request-top">
                      <h3 className="mobile-leave-request-title">{leaveTypeLabel(record.leaveType)}</h3>
                      <span className={`status-pill ${record.status}`}>{statusLabel(record.status)}</span>
                    </div>
                    <p className="mobile-leave-request-meta">
                      {`${record.startDate} – ${record.endDate} · ${durationDays} ${t("days")}`}
                    </p>
                    {record.status === LEAVE_STATUS.PENDING ? (
                      <button
                        type="button"
                        className="mobile-secondary-btn mobile-leave-withdraw-btn"
                        onClick={() => handleWithdraw(record)}
                        disabled={Boolean(withdrawingId)}
                      >
                        {withdrawingId === record.id ? t("Withdrawing…") : t("Withdraw request")}
                      </button>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}
        </>
      ) : null}

      <RequestLeaveModal
        isOpen={isRequestOpen}
        workspaceId={workspaceId}
        onClose={handleRequestClose}
      />
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import {
  formatScheduleDayMarkerLabel,
  resolveScheduleDayMarker,
} from '../../lib/scheduleAvailabilityPresentation'
import { getWeekStartDate } from '../../lib/weekUtils'
import { LoadFailureBanner } from '../shell/LoadFailureBanner'
import { isLoadFailureMessage } from '../../lib/userFacingLoadError'
import { HourMinuteField } from '../HourMinuteField'
import { formatTime24 } from '../../lib/timeFormatUtils'
import { portraitShiftSubtitle } from '../../lib/managerPortrait'
import { buildShiftDisplayNames, lookupShiftDisplayName } from '../../lib/shiftDisplayName'
import { addCalendarDays, formatScheduleDayHeader } from '../../lib/weekUtils'
import { ModuleSectionTabs } from '../shell/ModuleSectionTabs'
import { ManagerPortraitBanner } from './ManagerPortraitBanner'
import { t } from '../../i18n/i18n'

function shiftDateKey(shift) {
  return `${shift?.date ?? ''}`.slice(0, 10)
}

function shiftMinutes(value) {
  const match = `${value ?? ''}`.trim().match(/(\d{1,2}):(\d{2})/)
  if (!match) return Number.MAX_SAFE_INTEGER
  return (Number(match[1]) * 60) + Number(match[2])
}

export function MobileManagerScheduleDayView({
  shifts = [],
  employees = [],
  dateKey = '',
  todayKey = '',
  isLoading = false,
  isSaving = false,
  canEdit = false,
  noticeMessage = '',
  onRetryLoad,
  onDateChange,
  onUpdateShiftTimes,
  sections = [],
  activeSection = '',
  onSectionChange,
  workspaceId = '',
}) {
  const [dayMarkers, setDayMarkers] = useState([])
  const [editingId, setEditingId] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const dayLabel = formatScheduleDayHeader(dateKey)
  const isToday = Boolean(todayKey) && dateKey === todayKey

  const employeeNames = useMemo(() => {
    const names = new Map()
    ;(employees ?? []).forEach((employee) => {
      const id = `${employee?.id ?? ''}`.trim()
      if (!id) return
      names.set(id, `${employee.name ?? employee.fullName ?? employee.full_name ?? ''}`.trim())
    })
    return names
  }, [employees])

  const shiftDisplayNames = useMemo(
    () => buildShiftDisplayNames(employees),
    [employees],
  )

  const dayShifts = useMemo(() => (
    (shifts ?? [])
      .filter((shift) => shiftDateKey(shift) === dateKey)
      .slice()
      .sort((left, right) => {
        const timeDiff = shiftMinutes(left.startTime) - shiftMinutes(right.startTime)
        if (timeDiff !== 0) return timeDiff
        return `${left.employeeName ?? ''}`.localeCompare(`${right.employeeName ?? ''}`)
      })
  ), [shifts, dateKey])

  useEffect(() => {
    let cancelled = false
    const employeeIds = (employees ?? [])
      .map((employee) => `${employee?.id ?? ''}`.trim())
      .filter(Boolean)
    if (!canEdit || !`${workspaceId ?? ''}`.trim() || !dateKey || employeeIds.length === 0) {
      setDayMarkers((current) => (current.length === 0 ? current : []))
      return () => { cancelled = true }
    }

    // Services are loaded lazily: importing the Supabase client at module
    // level hangs this view's jsdom tests (realtime socket setup).
    Promise.all([
      import('../../services/availabilityService')
        .then(({ getWorkspaceScheduleAvailabilityByEmployee }) => (
          getWorkspaceScheduleAvailabilityByEmployee({
            workspaceId,
            weekStartDate: getWeekStartDate(dateKey),
            employeeIds,
          })
        ))
        .catch(() => ({ byEmployeeId: {}, loadFailed: true })),
      import('../../services/leaveService')
        .then(({ fetchApprovedLeaveForWorkspace }) => (
          fetchApprovedLeaveForWorkspace(workspaceId, {
            startDate: dateKey,
            endDate: dateKey,
          })
        ))
        .catch(() => []),
    ]).then(([availability, approvedLeave]) => {
      if (cancelled) return
      const markers = (employees ?? []).flatMap((employee) => {
        const employeeId = `${employee?.id ?? ''}`.trim()
        const marker = resolveScheduleDayMarker({
          dateKey,
          employeeId,
          employeeAvailability: availability?.byEmployeeId?.[employeeId] ?? null,
          approvedLeaveRecords: approvedLeave ?? [],
          loadFailed: Boolean(availability?.loadFailed),
        })
        if (!marker) return []
        return [{
          employeeId,
          name: employeeNames.get(employeeId) || t("Team member"),
          marker,
        }]
      })
      setDayMarkers(markers)
    })

    return () => { cancelled = true }
  }, [canEdit, workspaceId, dateKey, employees, employeeNames])

  const shiftDate = (days) => {
    setEditingId('')
    setErrorMessage('')
    onDateChange?.(addCalendarDays(dateKey, days))
  }

  const openEditor = (shift) => {
    if (!canEdit) return
    setEditingId(`${shift.id}`)
    setStartTime(`${shift.startTime ?? ''}`.slice(0, 5))
    setEndTime(`${shift.endTime ?? ''}`.slice(0, 5))
    setErrorMessage('')
  }

  const saveShift = async (shift) => {
    setErrorMessage('')
    try {
      await onUpdateShiftTimes?.(shift.id, { startTime, endTime })
      setEditingId('')
    } catch (error) {
      setErrorMessage(error?.message || t("Unable to update this shift."))
    }
  }

  return (
    <div className="mobile-screen manager-portrait-schedule">
      <ModuleSectionTabs
        sections={sections}
        activeSection={activeSection}
        onSectionChange={onSectionChange}
        ariaLabel="Team sections"
        helpPrefix="team"
      />
      <ManagerPortraitBanner area="schedule-rotate" ignoreGlobalDismiss message="Turn your device sideways to see the whole schedule and edit it" />
      <header className="manager-portrait-screen-header">
        <div>
          <p className="mobile-screen-eyebrow">{t("Schedule")}</p>
          <h1>{dayLabel.weekdayLabel}</h1>
          <p className="manager-portrait-date-label">{dayLabel.calendarLabel}</p>
        </div>
      </header>
      <div className="manager-portrait-date-nav" aria-label={t("Schedule day")}>
        <button type="button" onClick={() => shiftDate(-1)} aria-label={t("Previous day")}>‹</button>
        <button
          type="button"
          onClick={() => {
            setEditingId('')
            onDateChange?.(todayKey)
          }}
          disabled={!todayKey || isToday}
        >
          {t("Today")}
        </button>
        <button type="button" onClick={() => shiftDate(1)} aria-label={t("Next day")}>›</button>
      </div>
      {isLoadFailureMessage(noticeMessage) ? (
        <LoadFailureBanner message={noticeMessage} subject="the schedule" onRetry={onRetryLoad} />
      ) : noticeMessage ? <p className="manager-portrait-notice" role="status">{noticeMessage}</p> : null}
      {isLoadFailureMessage(errorMessage) ? (
        <LoadFailureBanner message={errorMessage} subject="the schedule" onRetry={onRetryLoad} />
      ) : errorMessage ? <p className="manager-portrait-notice is-error" role="alert">{errorMessage}</p> : null}
      {canEdit && dayMarkers.length > 0 ? (
        <section className="manager-portrait-availability" aria-label={t("Staff availability")}>
          <h2>{t("Staff availability")}</h2>
          <ul className="manager-portrait-availability-list">
            {dayMarkers.map(({ employeeId, name, marker }) => (
              <li key={`day-marker-${employeeId}`} className="manager-portrait-availability-item">
                <span className={`schedule-availability-dot tone-${marker.tone}`} aria-hidden="true" />
                <strong>{name}</strong>
                <span className={`schedule-day-marker tone-${marker.tone}`}>
                  {formatScheduleDayMarkerLabel(marker)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {isLoading ? <p className="manager-portrait-empty">{t("Loading shifts…")}</p> : null}
      {!isLoading && !isLoadFailureMessage(noticeMessage) && dayShifts.length === 0 ? (
        <p className="manager-portrait-empty">{t("No shifts on this day.")}</p>
      ) : null}
      <ul className="manager-portrait-shift-list">
        {dayShifts.map((shift) => {
          const fullName = `${shift.employeeName ?? ''}`.trim()
            || employeeNames.get(`${shift.employeeId ?? ''}`)
            || t("Unassigned")
          const name = lookupShiftDisplayName(shiftDisplayNames, shift.employeeId, fullName)
          const isEditing = editingId === `${shift.id}`
          return (
            <li key={shift.id} className="manager-portrait-shift">
              <button
                type="button"
                className="manager-portrait-shift-summary"
                onClick={() => openEditor(shift)}
                disabled={!canEdit}
                aria-expanded={canEdit ? isEditing : undefined}
                title={fullName}
              >
                <span className="manager-portrait-reservation-time">
                  {formatTime24(shift.startTime, '—')}–{formatTime24(shift.endTime, '—')}
                </span>
                <span className="manager-portrait-reservation-copy">
                  <strong>{name}</strong>
                  <span>{portraitShiftSubtitle(shift)}</span>
                </span>
              </button>
              {isEditing ? (
                <div className="manager-portrait-shift-editor">
                  <HourMinuteField
                    value={startTime}
                    onChange={setStartTime}
                    ariaLabel="Start time"
                    allowEmpty={false}
                  />
                  <HourMinuteField
                    value={endTime}
                    onChange={setEndTime}
                    ariaLabel="End time"
                    allowEmpty={false}
                  />
                  <div className="manager-portrait-shift-actions">
                    <button type="button" className="mobile-secondary-btn" onClick={() => setEditingId('')} disabled={isSaving}>
                      {t("Cancel")}
                    </button>
                    <button type="button" className="mobile-primary-btn" onClick={() => saveShift(shift)} disabled={isSaving}>
                      {isSaving ? t("Saving…") : t("Save")}
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

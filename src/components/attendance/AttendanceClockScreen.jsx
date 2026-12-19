import { useCallback, useEffect, useMemo, useState } from 'react'
import { LoadFailed, LoadingLines } from '../common/DataPending'
import {
  venueLocationPrompt,
  OFFLINE_MESSAGE,
  POOR_ACCURACY_MESSAGE,
  actualWorkedMinutes,
  attendanceErrorMessage,
  clockInMessage,
  clockLocationMode,
  clockNeedsProfileLocation,
  isNoteRequiredError,
  entryReviewStatus,
  clockOutMessage,
  dateKeyInZone,
  describeTodayShift,
  failureMessage,
  formatClockTime,
  formatHoursMinutes,
  formatSignedHours,
  formatWorkingLabel,
  fromDateTimeLocalValue,
  hasLocationConsent,
  indexBreaksByEntry,
  isOffline,
  isOpenBreak,
  isOpenEntry,
  needsManagerRequest,
  saveLocationConsent,
  summarizeHours,
  toDateTimeLocalValue,
  venueLocationIsSet,
  isForgottenClockIn,
} from '../../lib/attendance'
import { ON_SHIFT_TEXT } from '../../lib/onShiftText'
import { readCurrentPositionWithNotice } from '../../lib/attendanceLocation'
import {
  attendanceRange,
  clockIn,
  clockOut,
  endBreak,
  loadAttendanceBreaks,
  loadAttendanceEntries,
  loadAttendanceSettings,
  syncProfileLocationToClock,
  loadAttendanceShifts,
  requestEdit,
  startBreak,
} from '../../services/attendanceService'
import { PersonAvatar } from '../identity/PersonAvatar'
import { t, uiLocale } from '../../i18n/i18n'
import { withDemoAttendance } from '../../lib/demoAttendance'
import { classifyShiftObjectNow } from '../../lib/shiftActiveUtils'
import { getWorkspaceNowMinutes } from '../../lib/employeeTodayStatusUtils'

function formatForgotSince(isoValue, timeZone) {
  const date = new Date(isoValue)
  if (Number.isNaN(date.getTime())) return t('earlier')
  try {
    return new Intl.DateTimeFormat(uiLocale('en-GB'), {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
      ...(timeZone ? { timeZone } : {}),
    }).format(date)
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ')
  }
}

function emptySnapshot() {
  return {
    settings: null,
    entries: [],
    breaks: [],
    shifts: [],
  }
}

// Read the typed clock time back in the language of the screen.
function formatLocalInputPreview(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(`${value ?? ''}`)
  if (!match) return ''
  const [, year, month, day, hour, minute] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  const dayLabel = date.toLocaleDateString(uiLocale('en-GB'), {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  })
  return `${dayLabel}, ${hour}:${minute}`
}

function HoursWrapper({ children }) {
  // Closed by default for everyone: hours are reference, not the first
  // thing on Today.
  return (
    <details className="attendance-hours attendance-hours-compact" aria-label={t("My hours")}>
      <summary>{t("My hours")}</summary>
      {children}
    </details>
  )
}

export function AttendanceClockScreen({
  workspaceId = '',
  memberId = '',
  employeeId = '',
  employeeName = '',
  timeZone = 'Europe/Nicosia',
  // Owners/managers fix hours themselves in Time clock; never ask them to
  // "send to manager".
  isManager = false,
  canSetVenueLocation = false,
  onSetVenueLocation,
  venueLat = null,
  venueLng = null,
  previewMode = false,
  // Auth-disabled demo only. Gives the clock card a venue pin and a shift
  // today when the local mock has neither.
  demoFixtures = false,
  variant = 'full',
}) {
  const [snapshot, setSnapshot] = useState(emptySnapshot)
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [message, setMessage] = useState('')
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showConsent, setShowConsent] = useState(false)
  const [pendingAction, setPendingAction] = useState('')
  const [request, setRequest] = useState(null)
  const [note, setNote] = useState('')
  const [now, setNow] = useState(() => new Date())
  const [showEdit, setShowEdit] = useState(false)
  const [stripExpanded, setStripExpanded] = useState(false)
  const [editReason, setEditReason] = useState('')
  const [editClockIn, setEditClockIn] = useState('')
  const [editClockOut, setEditClockOut] = useState('')

  const reload = useCallback(async () => {
    if (!`${workspaceId ?? ''}`.trim()) return
    if (demoFixtures) {
      setSnapshot(withDemoAttendance({
        settings: { venue_lat: 35.185, venue_lng: 33.382 },
        entries: [],
        breaks: [],
        shifts: [],
      }, {
        employeeId,
        todayKey: dateKeyInZone(new Date(), timeZone),
        area: t("Main Dining"),
      }))
      setSettingsLoaded(true)
      setLoadError('')
      setMessage('')
      return
    }
    const range = attendanceRange(new Date(), timeZone)
    let settings = await loadAttendanceSettings(workspaceId)
    if (canSetVenueLocation && clockNeedsProfileLocation(settings, venueLat, venueLng)) {
      try {
        const synced = await syncProfileLocationToClock({
          workspaceId,
          lat: venueLat,
          lng: venueLng,
          timezone: timeZone,
        })
        settings = await loadAttendanceSettings(workspaceId)
        if (synced && !venueLocationIsSet(settings)) {
          settings = { ...(settings ?? {}), venue_lat: Number(venueLat), venue_lng: Number(venueLng) }
        }
      } catch (syncError) {
        console.error('[AttendanceClockScreen] profile location sync error:', syncError)
        setMessage(t('The profile pin could not be copied to the clock. Set the venue location in Settings, Venue setup.'))
      }
    }
    const [entries, shifts] = await Promise.all([
      loadAttendanceEntries(workspaceId, {
        fromDate: range.fromDate,
        toDate: range.toDate,
        memberId,
      }),
      employeeId
        ? loadAttendanceShifts(workspaceId, range.fromDate, range.toDate)
        : Promise.resolve([]),
    ])
    const breaks = await loadAttendanceBreaks(entries.map((entry) => entry.id))
    const loaded = { settings, entries, breaks, shifts }
    setSnapshot(demoFixtures
      ? withDemoAttendance(loaded, {
        employeeId,
        todayKey: dateKeyInZone(new Date(), timeZone),
        area: t("Main Dining"),
      })
      : loaded)
    setSettingsLoaded(true)
    setLoadError('')
  }, [canSetVenueLocation, demoFixtures, employeeId, memberId, timeZone, venueLat, venueLng, workspaceId])

  useEffect(() => {
    if (!previewMode) return undefined
    const today = dateKeyInZone(new Date(), timeZone)
    const fixture = typeof previewMode === 'object' ? previewMode : {}
    setSnapshot({
      settings: fixture.settings ?? { venue_lat: 35.185, venue_lng: 33.382, require_location: true },
      entries: fixture.entries ?? [],
      breaks: [],
      shifts: fixture.shifts ?? [{
        employee_id: employeeId || 'preview-staff',
        shift_date: today,
        start_time: '18:00',
        end_time: '23:00',
        area: t("Main Dining"),
      }],
    })
    setSettingsLoaded(true)
    setLoadError('')
    if (fixture.request) setRequest(fixture.request)
    if (fixture.message) setMessage(fixture.message)
    return undefined
  }, [employeeId, previewMode, timeZone])

  useEffect(() => {
    if (previewMode) return undefined
    let cancelled = false
    reload().catch((error) => {
      if (!cancelled) setLoadError(attendanceErrorMessage(error))
    })
    return () => {
      cancelled = true
    }
  }, [previewMode, reload])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const breaksByEntry = useMemo(() => indexBreaksByEntry(snapshot.breaks), [snapshot.breaks])
  const openEntry = snapshot.entries.find((entry) => isOpenEntry(entry)) ?? null
  const openBreak = openEntry
    ? (breaksByEntry[openEntry.id] ?? []).find((item) => isOpenBreak(item)) ?? null
    : null
  const todayKey = dateKeyInZone(now, timeZone)
  const shiftSummary = describeTodayShift(snapshot.shifts, {
    employeeId,
    todayKey,
    now,
    timeZone,
  })
  const range = attendanceRange(now, timeZone)
  const weekEntries = snapshot.entries.filter((entry) => range.dates.includes(`${entry.work_date ?? ''}`.slice(0, 10)))
  const weekShifts = snapshot.shifts.filter((shift) => (
    `${shift.employee_id ?? ''}` === `${employeeId ?? ''}`
    && range.dates.includes(`${shift.shift_date ?? ''}`.slice(0, 10))
  ))
  const hours = summarizeHours({
    shifts: weekShifts,
    // Include a still-open entry from before this week so a forgotten
    // clock-out is reported as not counted, not silently dropped.
    entries: openEntry && !weekEntries.some((entry) => entry.id === openEntry.id)
      ? [...weekEntries, openEntry]
      : weekEntries,
    breaksByEntryId: breaksByEntry,
    now,
  })
  const isForgotten = isForgottenClockIn(openEntry, now)
  const worked = openEntry ? actualWorkedMinutes(openEntry, breaksByEntry[openEntry.id] ?? [], now) : 0
  const venueReady = venueLocationIsSet(snapshot.settings)

  async function locateOrOfferRequest(action) {
    try {
      return await readCurrentPositionWithNotice()
    } catch (error) {
      setRequest({
        action,
        coords: null,
        message: error?.code === 'no_location' ? failureMessage({ ok: false, reason: 'no_location' }) : t(POOR_ACCURACY_MESSAGE),
      })
      setNote('')
      return null
    }
  }

  async function runClock(action, coords, requestNote = null) {
    const payload = {
      workspaceId,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      accuracy: coords?.accuracy ?? null,
      note: requestNote,
    }
    const result = action === 'out' ? await clockOut(payload) : await clockIn(payload)
    if (!result?.ok && needsManagerRequest(result)) {
      setRequest({
        action,
        coords,
        message: failureMessage(result),
      })
      setNote('')
      return
    }
    if (!result?.ok) {
      setMessage(failureMessage(result))
      setRequest(null)
      await reload()
      return
    }
    const stamped = { ...result, clockedAt: new Date() }
    setMessage(action === 'out' ? clockOutMessage(stamped) : clockInMessage(stamped, stamped.clockedAt, timeZone))
    setRequest(null)
    setNote('')
    await reload()
  }

  // No venue pin (or consent declined): the stamp goes through the
  // approval-request note form, never as a silent normal stamp.
  function offerRequestForm(action, message) {
    setRequest({ action, coords: null, message })
    setNote('')
    setStripExpanded(true)
  }

  async function performClock(action) {
    if (isOffline()) {
      setMessage(OFFLINE_MESSAGE)
      return
    }
    const mode = clockLocationMode(snapshot.settings)
    if (settingsLoaded && mode === 'no-venue') {
      offerRequestForm(action, missingLocation.message)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      if (mode === 'off') {
        // Owner turned the check off: no GPS request at all.
        await runClock(action, null, null)
        return
      }
      const coords = await locateOrOfferRequest(action)
      if (!coords) return
      await runClock(action, coords, null)
    } catch (error) {
      setMessage(attendanceErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  function beginClock(action) {
    setPendingAction(action)
    const mode = clockLocationMode(snapshot.settings)
    if (settingsLoaded && mode === 'no-venue') {
      offerRequestForm(action, missingLocation.message)
      return
    }
    if (mode === 'check' && !hasLocationConsent()) {
      setShowConsent(true)
      return
    }
    performClock(action)
  }

  function declineConsent() {
    setShowConsent(false)
    offerRequestForm(
      pendingAction || 'in',
      t('No problem. Send a note to your manager instead, and your hours will wait for approval.'),
    )
  }

  function agreeToLocation() {
    saveLocationConsent()
    setShowConsent(false)
    const action = pendingAction || 'in'
    performClock(action)
  }

  async function sendRequest() {
    const trimmed = note.trim()
    // Owners/managers approve their own hours: no «note to the manager»
    // is required from them, the note stays optional context.
    if (!trimmed && !isManager) {
      setMessage(t('Add a short note for your manager.'))
      return
    }
    if (isOffline()) {
      setMessage(OFFLINE_MESSAGE)
      return
    }
    setBusy(true)
    try {
      await runClock(request?.action || 'in', request?.coords ?? null, trimmed || null)
    } catch (error) {
      // The database may require a note even from owners/managers:
      // keep the form open and ask for one instead of a dead error.
      setMessage(isNoteRequiredError(error)
        ? t('Add a short note, then send again.')
        : attendanceErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function toggleBreak() {
    if (isOffline()) {
      setMessage(OFFLINE_MESSAGE)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const result = openBreak ? await endBreak(workspaceId) : await startBreak(workspaceId)
      if (!result?.ok) {
        setMessage(failureMessage(result))
      } else {
        setMessage(openBreak ? t("Break ended.") : t("Break started."))
      }
      await reload()
    } catch (error) {
      setMessage(attendanceErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function submitEdit(event) {
    event.preventDefault()
    if (!openEntry && snapshot.entries.length === 0) return
    const entry = snapshot.entries[0]
    const reason = editReason.trim()
    if (!reason) {
      setMessage(t('Add a short note for your manager.'))
      return
    }
    setBusy(true)
    try {
      await requestEdit({
        entryId: entry.id,
        clockInAt: fromDateTimeLocalValue(editClockIn, timeZone),
        clockOutAt: editClockOut ? fromDateTimeLocalValue(editClockOut, timeZone) : null,
        reason,
      })
      setShowEdit(false)
      setEditReason('')
      setMessage(t('Sent to your manager for approval.'))
    } catch (error) {
      setMessage(attendanceErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const latestEntry = snapshot.entries[0] ?? null
  // Only offer a change request for an entry that still matters: open,
  // flagged for review, or worked today. Old closed shifts stay closed.
  const missingLocation = venueLocationPrompt({ canEdit: canSetVenueLocation })
  const canRequestChange = !isManager && Boolean(latestEntry) && (
    !latestEntry.clock_out_at
    || latestEntry.status === 'needs_review'
    || toDateTimeLocalValue(latestEntry.clock_in_at, timeZone).slice(0, 10) === todayKey
  )

  // Slim strip on Today: the full card (gold button, timer, hours) only
  // when a shift is on now, starts within the hour, or a clock-out was
  // forgotten. Otherwise one quiet row — no gold «Έναρξη βάρδιας» shouting
  // at 02:04 when there is no shift.
  const nowMinutes = getWorkspaceNowMinutes(now, timeZone).minutes
    ?? (now.getHours() * 60 + now.getMinutes())
  const shiftClassification = shiftSummary.shift
    ? classifyShiftObjectNow(shiftSummary.shift, { todayKey, nowMinutes })
    : 'other-day'
  const shiftStartMinutes = shiftSummary.shift
    ? (() => {
      const raw = `${shiftSummary.shift.start_time ?? shiftSummary.shift.startTime ?? ''}`
      const match = /^(\d{1,2}):(\d{2})/.exec(raw)
      return match ? Number(match[1]) * 60 + Number(match[2]) : null
    })()
    : null
  const minutesUntilShift = shiftClassification === 'upcoming' && shiftStartMinutes !== null
    ? shiftStartMinutes - nowMinutes
    : null
  const shiftSoon = minutesUntilShift !== null && minutesUntilShift >= 0 && minutesUntilShift <= 60
  const needsFullCard = Boolean(openEntry) || isForgotten || shiftClassification === 'active' || shiftSoon
  const showStrip = variant === 'strip' && settingsLoaded && !needsFullCard && !stripExpanded && !request && !showConsent
  // While the clock data is still loading (or failed), Today keeps the slim
  // strip shape instead of flashing the full «Η βάρδιά σου» card; it grows
  // into the full card only once we know a shift is on/soon/forgotten.
  const showStripPending = variant === 'strip' && !stripExpanded && !request && !showConsent
    && (!settingsLoaded || (loadError && !needsFullCard))

  const retryClockLoad = () => {
    setLoadError('')
    reload().catch((error) => setLoadError(attendanceErrorMessage(error)))
  }

  if (showStripPending) {
    return (
      <section className="attendance-clock attendance-clock-strip" aria-label={t("Clock in and out")} aria-busy={!loadError ? 'true' : undefined}>
        <span className="attendance-avatar" aria-hidden="true">
          <PersonAvatar employeeId={employeeId} memberId={memberId} name={employeeName} />
        </span>
        <div className="attendance-clock-strip-copy">
          <strong className="attendance-clock-strip-name">{employeeName || t("Your shift")}</strong>
          <span className="attendance-clock-strip-shift">
            {loadError
              ? <LoadFailed message={loadError} onRetry={retryClockLoad} />
              : <LoadingLines label={t("Loading your shift")} />}
          </span>
        </div>
        <button
          type="button"
          className="attendance-clock-strip-expand"
          aria-label={t("My hours")}
          aria-expanded={stripExpanded}
          onClick={() => setStripExpanded(true)}
        >
          ›
        </button>
      </section>
    )
  }

  if (showStrip) {
    return (
      <section className="attendance-clock attendance-clock-strip" aria-label={t("Clock in and out")}>
        <span className="attendance-avatar" aria-hidden="true">
          <PersonAvatar employeeId={employeeId} memberId={memberId} name={employeeName} />
        </span>
        <div className="attendance-clock-strip-copy">
          <strong className="attendance-clock-strip-name">{employeeName || t("Your shift")}</strong>
          <span className="attendance-clock-strip-shift">{t(shiftSummary.label)}</span>
        </div>
        <button
          type="button"
          className="attendance-clock-strip-expand"
          aria-label={t("My hours")}
          aria-expanded={stripExpanded}
          onClick={() => setStripExpanded(true)}
        >
          ›
        </button>
        {message ? <p className="attendance-clock-message" role="status">{message === OFFLINE_MESSAGE ? t(OFFLINE_MESSAGE) : message}</p> : null}
      </section>
    )
  }

  // Expanded from the quiet strip with no shift on/soon: stay compact so
  // «Χρειάζεται εσένα» is not pushed below the fold. Clock-in is a quiet
  // secondary action here; location/note UI appears only after an actual
  // attempt fails (the request form in the full card below).
  const showCompactExpanded = variant === 'strip' && stripExpanded && !needsFullCard && !request && !showConsent
  if (showCompactExpanded) {
    return (
      <section className="attendance-clock attendance-clock-compact" aria-label={t("Clock in and out")}>
        <header className="attendance-clock-header">
          <div className="attendance-clock-identity">
            <span className="attendance-avatar" aria-hidden="true">
              <PersonAvatar employeeId={employeeId} memberId={memberId} name={employeeName} />
            </span>
            <h2 className="attendance-clock-title">{employeeName || t("Your shift")}</h2>
            <button
              type="button"
              className="attendance-clock-strip-expand attendance-clock-collapse"
              aria-label={t("Close")}
              aria-expanded={stripExpanded}
              onClick={() => setStripExpanded(false)}
            >
              {'⌃'}
            </button>
          </div>
          <p className="attendance-clock-shift">{t(shiftSummary.label)}</p>
        </header>
        {message ? <p className="attendance-clock-message" role="status">{message === OFFLINE_MESSAGE ? t(OFFLINE_MESSAGE) : message}</p> : null}
        <div className="attendance-clock-actions">
          <button type="button" className="attendance-action attendance-action-quiet" data-help="timeclock.clock-in" onClick={() => beginClock('in')} disabled={busy || !settingsLoaded}>
            {t('Clock in')}
          </button>
        </div>
        <HoursWrapper>
          <p>{t("This week")}</p>
          <dl>
            <div>
              <dt>{t("Scheduled")}</dt>
              <dd>{formatHoursMinutes(hours.scheduled)}</dd>
            </div>
            <div>
              <dt>{t("Approved")}</dt>
              <dd>{formatHoursMinutes(hours.actual)}</dd>
            </div>
            <div>
              <dt>{t("Waiting")}</dt>
              <dd>{formatHoursMinutes(hours.waiting)}</dd>
            </div>
          </dl>
        </HoursWrapper>
      </section>
    )
  }

  return (
    <section className="attendance-clock" aria-label={t("Clock in and out")}>
      <header className="attendance-clock-header">
        <p className="attendance-clock-kicker">{t('Clock')}</p>
        <div className="attendance-clock-identity">
          <span className="attendance-avatar" aria-hidden="true">
            <PersonAvatar employeeId={employeeId} memberId={memberId} name={employeeName} />
          </span>
          <h2 className="attendance-clock-title">{employeeName || t("Your shift")}</h2>
          {variant === 'strip' ? (
            <button
              type="button"
              className="attendance-clock-strip-expand attendance-clock-collapse"
              aria-label={t("Close")}
              aria-expanded={stripExpanded}
              onClick={() => { setStripExpanded(false); setRequest(null) }}
            >
              {'⌃'}
            </button>
          ) : null}
        </div>
        <p className="attendance-clock-shift">
          {settingsLoaded ? t(shiftSummary.label) : (loadError ? null : <LoadingLines label={t("Loading your shift")} />)}
        </p>
      </header>

      {openEntry && isForgotten ? (
        <div className="attendance-clock-banner is-alert attendance-clock-forgot" role="alert">
          <strong>{ON_SHIFT_TEXT.forgot}</strong>
          <span>
            {t("You clocked in {{when}} and never clocked out.", { when: formatForgotSince(openEntry.clock_in_at, timeZone) })}{' '}
            {isManager
              ? t("Clock out, then correct the hours in Time clock.")
              : t("Clock out, then request a time change so your manager can fix the hours.")}
          </span>
        </div>
      ) : openEntry ? (
        <p className="attendance-clock-timer" aria-live="polite">
          {openBreak ? t('On break') : formatWorkingLabel(worked)}
        </p>
      ) : null}

      {settingsLoaded && !venueReady && clockLocationMode(snapshot.settings) === 'no-venue' && !loadError ? (
        <div className="attendance-clock-banner" role="status">
          <p>{missingLocation.message}</p>
          {missingLocation.action ? (
            <button type="button" className="ghost-btn attendance-clock-set-location" onClick={onSetVenueLocation}>
              {missingLocation.action}
            </button>
          ) : null}
        </div>
      ) : null}
      {loadError ? (
        <div className="attendance-clock-banner is-alert" role="alert">
          <LoadFailed message={loadError} onRetry={retryClockLoad} />
        </div>
      ) : null}
      {message ? <p className="attendance-clock-message" role="status">{message === OFFLINE_MESSAGE ? t(OFFLINE_MESSAGE) : message}</p> : null}

      <div className="attendance-clock-actions">
        {!openEntry ? (
          <button type="button" className="attendance-action attendance-action-in" data-help="timeclock.clock-in" onClick={() => beginClock('in')} disabled={busy || !settingsLoaded}>
            {t('Clock in')}
          </button>
        ) : (
          <>
            <button type="button" className="attendance-action attendance-action-break" data-help="timeclock.break" onClick={toggleBreak} disabled={busy || !settingsLoaded}>
              {openBreak ? t('End break') : t('Start break')}
            </button>
            <button type="button" className="attendance-action attendance-action-out" data-help="timeclock.clock-out" onClick={() => beginClock('out')} disabled={busy || !settingsLoaded}>
              {t('Clock out')}
            </button>
          </>
        )}
      </div>

      {request ? (
        <form
          className="attendance-request"
          onSubmit={(event) => {
            event.preventDefault()
            sendRequest()
          }}
        >
          <p>{request.message}</p>
          <label className="attendance-field">
            {isManager ? t("Note (optional)") : t("Note for your manager")}
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              placeholder={t("The GPS does not work inside")}
            />
          </label>
          <button type="submit" className="attendance-action attendance-action-send" disabled={busy}>
            {isManager
              ? t(request.action === 'out' ? 'Clock out without location' : 'Clock in without location')
              : t('Send to manager')}
          </button>
        </form>
      ) : null}

      <HoursWrapper>
        {null}
        <p>{t("This week")}</p>
        <dl>
          <div>
            <dt>{t("Scheduled")}</dt>
            <dd>{formatHoursMinutes(hours.scheduled)}</dd>
          </div>
          <div>
            <dt>{t("Approved")}</dt>
            <dd>{formatHoursMinutes(hours.actual)}</dd>
          </div>
          <div>
            <dt>{t("Waiting")}</dt>
            <dd>{formatHoursMinutes(hours.waiting)}</dd>
          </div>
        </dl>
        {hours.forgottenCount > 0 ? (
          <p className="attendance-empty">
            {t('{{count}} entry over 16 hours not counted. Fix the time to include it.', { count: hours.forgottenCount })}
          </p>
        ) : null}
        <ul className="attendance-list">
          {weekEntries.map((entry) => (
            <li key={entry.id}>
              <span>{formatClockTime(entry.clock_in_at, timeZone)}–{entry.clock_out_at ? formatClockTime(entry.clock_out_at, timeZone) : t("now")}</span>
              <span className={`attendance-pill is-${entryReviewStatus(entry)}`}>
                {entryReviewStatus(entry) === 'approved' ? t("Approved") : entryReviewStatus(entry) === 'declined' ? t("Declined") : t("Waiting")}
              </span>
            </li>
          ))}
        </ul>
        {canRequestChange ? (
          <button
            type="button"
            className="attendance-text-btn"
            onClick={() => {
              setEditClockIn(toDateTimeLocalValue(latestEntry.clock_in_at, timeZone))
              setEditClockOut(toDateTimeLocalValue(latestEntry.clock_out_at, timeZone))
              setShowEdit((open) => !open)
            }}
          >
            {t('Request a time change')}
          </button>
        ) : null}
        {showEdit && canRequestChange ? (
          <form className="attendance-request" onSubmit={submitEdit}>
            <p>{t("Your manager will approve this note before the time changes.")}</p>
            <label className="attendance-field">
              {t("Clock in")}
              <input type="datetime-local" lang="en-GB" value={editClockIn} onChange={(event) => setEditClockIn(event.target.value)} required />
              <span className="attendance-field-preview">{formatLocalInputPreview(editClockIn)}</span>
            </label>
            <label className="attendance-field">
              {t("Clock out")}
              <input type="datetime-local" lang="en-GB" value={editClockOut} onChange={(event) => setEditClockOut(event.target.value)} />
              <span className="attendance-field-preview">{formatLocalInputPreview(editClockOut)}</span>
            </label>
            <label className="attendance-field">
              {t("Note")}
              <textarea value={editReason} onChange={(event) => setEditReason(event.target.value)} rows={3} required />
            </label>
            <button type="submit" className="attendance-action attendance-action-send" disabled={busy}>
              {t('Send to manager')}
            </button>
          </form>
        ) : null}
      </HoursWrapper>

      {showConsent ? (
        <div className="attendance-consent" role="dialog" aria-modal="true" aria-labelledby="attendance-consent-title">
          <div className="attendance-consent-card">
            <h3 id="attendance-consent-title">{t("Location check")}</h3>
            <p>{t("Clock location consent")}</p>
            <div className="attendance-consent-actions">
              <button type="button" className="attendance-action attendance-action-in" onClick={agreeToLocation}>
                {t("I agree")}
              </button>
              <button type="button" className="attendance-action attendance-action-break" onClick={declineConsent}>
                {t("Not now")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}

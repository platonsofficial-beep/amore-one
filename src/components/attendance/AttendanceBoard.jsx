import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_LATE_GRACE_MINUTES,
  actualWorkedMinutes,
  attendanceErrorMessage,
  canDecideOwnAttendance,
  classifyUnclockedShift,
  countsForLateToday,
  dateKeyInZone,
  entryDistance,
  exceptionKindLabel,
  formatClockTime,
  formatHoursMinutes,
  formatSignedHours,
  fromDateTimeLocalValue,
  indexBreaksByEntry,
  isOpenBreak,
  isForgottenClockIn,
  isOpenEntry,
  lateTodayDetail,
  minutesAfterShiftStart,
  shiftStartsBeforeAttendanceLive,
  personKeyForEntry,
  shiftDateKey,
  summarizeHours,
  toDateTimeLocalValue,
} from '../../lib/attendance'
import {
  attendanceRange,
  decideException,
  editEntry,
  loadAttendanceAudit,
  loadAttendanceBreaks,
  loadAttendanceEntries,
  loadAttendanceExceptions,
  loadAttendanceSettings,
  loadAttendanceShifts,
} from '../../services/attendanceService'
import { PersonAvatar } from '../identity/PersonAvatar'
import { AttendanceIcon } from './AttendanceIcon'
import { HoursReview } from './HoursReview'
import { t, uiLocale } from '../../i18n/i18n'

function AttendanceFace({ employeeId = '', memberId = '', name = '' }) {
  return (
    <span className="attendance-person-line">
      <span className="attendance-avatar" aria-hidden="true">
        <PersonAvatar employeeId={employeeId} memberId={memberId} name={name} />
      </span>
      <strong>{name}</strong>
    </span>
  )
}

// Manager-only distance proof for a stamp: inside/outside + metres.
function DistanceChip({ entry, stamp }) {
  const distance = entryDistance(entry, stamp)
  if (!distance) return null
  const label = stamp === 'out' ? t('Clock out') : t('Clock in')
  const where = distance.inside == null
    ? null
    : distance.inside ? t('Inside') : t('Outside')
  return (
    <span className={`attendance-distance${distance.inside ? ' is-inside' : distance.inside === false ? ' is-outside' : ''}`}>
      {`${label}:`} {[where, distance.metres != null ? t('{{count}} m', { count: distance.metres }) : null].filter(Boolean).join(' · ')}
    </span>
  )
}

function personName(employees, employeeId, fallback = 'Team member') {
  const match = (employees ?? []).find((employee) => `${employee?.id ?? ''}` === `${employeeId ?? ''}`)
  const name = `${match?.name ?? match?.full_name ?? match?.fullName ?? ''}`.trim()
  return name || fallback
}

// Deleted employees keep their name on the membership row, so their kept
// hours still say who it was (the employee link is gone after delete).
export function entryPersonName(entry, employees) {
  const memberName = `${entry?.member?.display_name ?? ''}`.trim()
  if (entry?.employee_id) return personName(employees, entry.employee_id, memberName || t("Team member"))
  return memberName || t("Team member")
}

function formatEntryDateTime(value, timeZone) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(uiLocale('en-GB'), {
    weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hour12: false,
    timeZone: timeZone || 'Europe/Nicosia',
  })
}

export function AttendanceBoard({
  workspaceId = '',
  actorMemberId = '',
  isOwner = false,
  timeZone = 'Europe/Nicosia',
  employees = [],
  initialTab = 'today',
  hoursFixture = null,
  fixture = null,
}) {
  const [entries, setEntries] = useState(fixture?.entries ?? [])
  const [breaks, setBreaks] = useState(fixture?.breaks ?? [])
  const [exceptions, setExceptions] = useState(fixture?.exceptions ?? [])
  const [shifts, setShifts] = useState([])
  const [graceMinutes, setGraceMinutes] = useState(DEFAULT_LATE_GRACE_MINUTES)
  const [settingsRow, setSettingsRow] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState('')
  const [notes, setNotes] = useState({})
  const [selectedKey, setSelectedKey] = useState('')
  const [fixEntry, setFixEntry] = useState(null)
  const [fixClockIn, setFixClockIn] = useState('')
  const [fixClockOut, setFixClockOut] = useState('')
  const [fixNote, setFixNote] = useState('')
  const [audit, setAudit] = useState([])
  const [now, setNow] = useState(() => fixture?.now ?? new Date())
  const [tab, setTab] = useState(initialTab === 'hours' ? 'hours' : 'today')
  const [pendingHours, setPendingHours] = useState(0)

  const reload = useCallback(async () => {
    if (!`${workspaceId ?? ''}`.trim()) return
    const range = attendanceRange(new Date(), timeZone)
    const [settings, nextEntries, nextExceptions, nextShifts] = await Promise.all([
      loadAttendanceSettings(workspaceId),
      loadAttendanceEntries(workspaceId, { fromDate: range.fromDate, toDate: range.toDate }),
      loadAttendanceExceptions(workspaceId, { status: 'pending' }),
      loadAttendanceShifts(workspaceId, range.fromDate, range.toDate),
    ])
    const nextBreaks = await loadAttendanceBreaks(nextEntries.map((entry) => entry.id))
    setEntries(nextEntries)
    setBreaks(nextBreaks)
    setExceptions(nextExceptions)
    setShifts(nextShifts)
    setSettingsRow(settings ?? null)
    setGraceMinutes(Number.isFinite(Number(settings?.late_grace_minutes))
      ? Number(settings.late_grace_minutes)
      : DEFAULT_LATE_GRACE_MINUTES)
    setLoadError('')
  }, [timeZone, workspaceId])

  useEffect(() => {
    if (fixture) return undefined
    let cancelled = false
    reload().catch((error) => {
      if (!cancelled) setLoadError(attendanceErrorMessage(error))
    })
    return () => {
      cancelled = true
    }
  }, [fixture, reload])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (initialTab === 'hours') setTab('hours')
  }, [initialTab])

  const breaksByEntry = useMemo(() => indexBreaksByEntry(breaks), [breaks])
  const todayKey = dateKeyInZone(now, timeZone)
  const range = attendanceRange(now, timeZone)

  const forgottenEntries = entries.filter((entry) => isForgottenClockIn(entry, now))
  const workingNow = entries.filter((entry) => isOpenEntry(entry) && !isForgottenClockIn(entry, now))

  const lateRows = useMemo(() => {
    const rows = []
    for (const entry of entries) {
      if (`${entry.work_date ?? ''}`.slice(0, 10) === todayKey && entry.is_late) {
        rows.push({
          id: `late-${entry.id}`,
          name: entryPersonName(entry, employees),
          employeeId: entry.employee_id,
          memberId: entry.member_id,
          detail: t('Late by {{count}} min', { count: entry.late_minutes ?? 0 }),
        })
      }
    }
    const seenShift = new Set(entries.map((entry) => `${entry.shift_id ?? ''}`).filter(Boolean))
    for (const shift of shifts) {
      if (!countsForLateToday(shift, todayKey)) continue
      if (shiftStartsBeforeAttendanceLive(shift, {
        settings: settingsRow,
        entries,
        todayKey,
        timeZone,
      })) continue
      if (seenShift.has(`${shift.id}`)) continue
      const covered = entries.some((entry) => (
        `${entry.employee_id ?? ''}` === `${shift.employee_id ?? ''}`
        && `${entry.work_date ?? ''}`.slice(0, 10) === shiftDateKey(shift)
      ))
      if (covered) continue
      const status = classifyUnclockedShift(shift, { now, graceMinutes, timeZone })
      if (status !== 'not-clocked-in' && status !== 'no-show') continue
      rows.push({
        id: `shift-${shift.id}`,
        name: personName(employees, shift.employee_id, t('Team member')),
        employeeId: shift.employee_id,
        detail: lateTodayDetail(shift, status, minutesAfterShiftStart(shift, now, timeZone)),
      })
    }
    return rows
  }, [employees, entries, graceMinutes, now, settingsRow, shifts, timeZone, todayKey])

  const people = useMemo(() => {
    const keys = new Map()
    for (const shift of shifts) {
      if (!range.dates.includes(shiftDateKey(shift))) continue
      const key = `${shift.employee_id ?? ''}`
      if (!key) continue
      keys.set(key, { name: personName(employees, key, t('Team member')), employeeId: shift.employee_id, memberId: '' })
    }
    for (const entry of entries) {
      if (!range.dates.includes(`${entry.work_date ?? ''}`.slice(0, 10)) && !isOpenEntry(entry)) continue
      const key = personKeyForEntry(entry)
      if (!key || keys.has(key)) continue
      keys.set(key, {
        name: entryPersonName(entry, employees),
        employeeId: entry.employee_id,
        memberId: entry.member_id,
      })
    }
    return [...keys.entries()].map(([id, person]) => ({ id, ...person })).sort((left, right) => left.name.localeCompare(right.name))
  }, [employees, entries, range.dates, shifts])

  const activeKey = selectedKey || people[0]?.id || ''
  const personShifts = shifts.filter((shift) => `${shift.employee_id ?? ''}` === activeKey && range.dates.includes(shiftDateKey(shift)))
  const personEntries = entries.filter((entry) => personKeyForEntry(entry) === activeKey && (
    range.dates.includes(`${entry.work_date ?? ''}`.slice(0, 10)) || isOpenEntry(entry)
  ))
  const hours = summarizeHours({
    shifts: personShifts,
    // personEntries already includes still-open entries from before this
    // week, so a forgotten clock-out is reported as not counted instead
    // of silently vanishing from the weekly total.
    entries: personEntries,
    breaksByEntryId: breaksByEntry,
    now,
  })

  async function decide(exception, approve) {
    const note = `${notes[exception.id] ?? ''}`.trim()
    if (!note) {
      setNotice(t('Add a note before you approve or reject.'))
      return
    }
    if (!canDecideOwnAttendance({ isOwner, actorMemberId, targetMemberId: exception.member_id })) {
      setNotice(t('You cannot approve your own request. The owner can.'))
      return
    }
    setBusyId(exception.id)
    setNotice('')
    try {
      await decideException({ exceptionId: exception.id, approve, note })
      setNotice(approve ? t("Request approved.") : t("Request rejected."))
      await reload()
    } catch (error) {
      setNotice(attendanceErrorMessage(error))
    } finally {
      setBusyId('')
    }
  }

  function openFix(entry) {
    if (!canDecideOwnAttendance({ isOwner, actorMemberId, targetMemberId: entry.member_id })) {
      setNotice(t('You cannot change your own time. The owner can.'))
      return
    }
    setFixEntry(entry)
    setFixClockIn(toDateTimeLocalValue(entry.clock_in_at, timeZone))
    // Forgotten clock-out: suggest clock-in + 8h; the manager picks the
    // real date/time before saving.
    const suggestedOut = entry.clock_out_at
      ?? new Date(new Date(entry.clock_in_at).getTime() + 8 * 60 * 60 * 1000).toISOString()
    setFixClockOut(toDateTimeLocalValue(suggestedOut, timeZone))
    setFixNote('')
    setAudit([])
    loadAttendanceAudit(entry.id).then(setAudit).catch(() => setAudit([]))
  }

  async function saveFix(event) {
    event.preventDefault()
    const note = fixNote.trim()
    if (!note) {
      setNotice(t('Add a note so the change is recorded.'))
      return
    }
    setBusyId(fixEntry.id)
    try {
      await editEntry({
        entryId: fixEntry.id,
        clockInAt: fromDateTimeLocalValue(fixClockIn, timeZone),
        clockOutAt: fixClockOut ? fromDateTimeLocalValue(fixClockOut, timeZone) : null,
        note,
      })
      setNotice(t('Time updated.'))
      setFixEntry(null)
      await reload()
    } catch (error) {
      setNotice(attendanceErrorMessage(error))
    } finally {
      setBusyId('')
    }
  }

  return (
    <section className="attendance-board" aria-label={t("Time clock")}>
      <div className="attendance-person-row" role="tablist" aria-label={t("Time clock")}>
        <button type="button" role="tab" aria-selected={tab === 'today'} className={`attendance-choice${tab === 'today' ? ' is-selected' : ''}`} onClick={function showToday() { setTab('today') }}>
          {t("Today")}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'hours'} className={`attendance-choice${tab === 'hours' ? ' is-selected' : ''}`} onClick={function showHours() { setTab('hours') }}>
          {t("Hours")}{pendingHours > 0 ? ` ${pendingHours}` : ''}
        </button>
      </div>
      {loadError ? <p className="attendance-clock-banner is-alert" role="alert">{loadError}</p> : null}
      {notice ? <p className="attendance-clock-message" role="status">{notice}</p> : null}
      {tab === 'hours' ? (
        <HoursReview
          workspaceId={workspaceId}
          actorMemberId={actorMemberId}
          isOwner={isOwner}
          timeZone={timeZone}
          employees={employees}
          fixture={hoursFixture}
          onPendingCount={setPendingHours}
        />
      ) : null}
      {tab === 'hours' ? null : (<>

      {forgottenEntries.length > 0 ? (
        <article className="attendance-panel attendance-forgotten" aria-label={t("Forgotten clock-out")}>
          <h3><AttendanceIcon name="warning" />{t("Forgotten clock-out")}</h3>
          <ul className="attendance-list">
            {forgottenEntries.map((entry) => (
              <li key={entry.id}>
                <AttendanceFace
                  employeeId={entry.employee_id}
                  memberId={entry.member_id}
                  name={entryPersonName(entry, employees)}
                />
                <span className="attendance-pill is-gold">{t("Forgotten clock-out")}</span>
                <span>
                  {t("Clocked in {{when}} · still open ({{hours}})", {
                    when: formatEntryDateTime(entry.clock_in_at, timeZone),
                    hours: formatHoursMinutes(actualWorkedMinutes(entry, breaksByEntry[entry.id] ?? [], now)),
                  })}
                </span>
                <span>{t("No clock-out recorded. Close it with the real date and time.")}</span>
                <div className="attendance-row-actions">
                  <button type="button" className="attendance-choice" onClick={() => openFix(entry)}>
                    {t("Close with date and time")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      <div className="attendance-board-grid">
        <article className="attendance-panel" aria-label={t("Working now")}>
          <h3><AttendanceIcon name="play" />{t("Working now")}</h3>
          {workingNow.length === 0 ? <p className="attendance-empty">{t("Nobody is clocked in.")}</p> : null}
          <ul className="attendance-list">
            {workingNow.map((entry) => {
              const onBreak = (breaksByEntry[entry.id] ?? []).some((item) => isOpenBreak(item))
              return (
                <li key={entry.id}>
                  <AttendanceFace
                    employeeId={entry.employee_id}
                    memberId={entry.member_id}
                    name={entryPersonName(entry, employees)}
                  />
                  <span>{t("Since {{time}}", { time: formatClockTime(entry.clock_in_at, timeZone) })}</span>
                  {onBreak ? <span className="attendance-pill"><AttendanceIcon name="coffee" />{t("On break")}</span> : null}
                  <span className="attendance-distance-row"><DistanceChip entry={entry} stamp="in" /></span>
                  <span>{formatHoursMinutes(actualWorkedMinutes(entry, breaksByEntry[entry.id] ?? [], now))}</span>
                </li>
              )
            })}
          </ul>
        </article>

        <article className="attendance-panel" aria-label={t("Late today")}>
          <h3><AttendanceIcon name="clock" />{t("Late today")}</h3>
          {lateRows.length === 0 ? <p className="attendance-empty">{t("No late arrivals or no-shows.")}</p> : null}
          <ul className="attendance-list">
            {lateRows.map((row) => (
              <li key={row.id}>
                <AttendanceFace employeeId={row.employeeId} memberId={row.memberId} name={row.name} />
                <span>{row.detail}</span>
              </li>
            ))}
          </ul>
        </article>

        <article className="attendance-panel" aria-label={t("Requests")}>
          <h3><AttendanceIcon name="mail" />{t("Requests")}</h3>
          {exceptions.length === 0 ? <p className="attendance-empty">{t("No requests waiting.")}</p> : null}
          <ul className="attendance-list">
            {exceptions.map((exception) => {
              const allowed = canDecideOwnAttendance({
                isOwner,
                actorMemberId,
                targetMemberId: exception.member_id,
              })
              return (
                <li key={exception.id}>
                  <AttendanceFace
                    employeeId={exception.employee_id}
                    memberId={exception.member_id}
                    name={entryPersonName(exception, employees)}
                  />
                  <span>{exceptionKindLabel(exception.kind)}</span>
                  <span>{formatEntryDateTime(exception.proposed_clock_in_at ?? exception.created_at, timeZone)}</span>
                  {exception.proposed_clock_in_at || exception.proposed_clock_out_at ? (
                    <span>
                      {t("Clock in")} {exception.proposed_clock_in_at ? formatEntryDateTime(exception.proposed_clock_in_at, timeZone) : '—'}
                      {' · '}
                      {t("Clock out")} {exception.proposed_clock_out_at ? formatEntryDateTime(exception.proposed_clock_out_at, timeZone) : t("No clock-out recorded")}
                    </span>
                  ) : null}
                  {exception.kind === 'missed_clock_out'
                    && !exception.proposed_clock_in_at
                    && !exception.proposed_clock_out_at ? (
                    <span>{t("No clock-out recorded")}</span>
                  ) : null}
                  {exception.distance_m != null ? <span>{t('About {{distance}} m away', { distance: exception.distance_m })}</span> : null}
                  {exception.reason ? <span>{exception.reason}</span> : null}
                  {allowed ? (
                    <>
                      <label className="attendance-field">
                        {t("Note")}
                        <textarea
                          value={notes[exception.id] ?? ''}
                          onChange={(event) => setNotes((current) => ({ ...current, [exception.id]: event.target.value }))}
                          rows={2}
                        />
                      </label>
                      <div className="attendance-row-actions">
                        <button type="button" className="attendance-choice" onClick={() => decide(exception, true)} disabled={busyId === exception.id}>
                          <AttendanceIcon name="check" />{t('Approve')}
                        </button>
                        <button type="button" className="attendance-choice" onClick={() => decide(exception, false)} disabled={busyId === exception.id}>
                          <AttendanceIcon name="x" />{t('Reject')}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="attendance-empty">{t("Your own request. The owner can decide it.")}</p>
                  )}
                </li>
              )
            })}
          </ul>
        </article>
      </div>

      <article className="attendance-panel attendance-timesheet" aria-label={t("Weekly timesheet")}>
        <h3><AttendanceIcon name="clock" />{t("Hours this week")}</h3>
        {people.length === 0 ? <p className="attendance-empty">{t("No shifts or clock times this week.")}</p> : null}
        <div className="attendance-person-row" role="tablist" aria-label={t("People")}>
          {people.map((person) => (
            <button
              key={person.id}
              type="button"
              role="tab"
              aria-selected={person.id === activeKey}
              className={`attendance-choice${person.id === activeKey ? ' is-selected' : ''}`}
              onClick={() => setSelectedKey(person.id)}
            >
              <span className="attendance-avatar attendance-avatar-small" aria-hidden="true">
                <PersonAvatar employeeId={person.employeeId || person.id} memberId={person.memberId} name={person.name} />
              </span>
              {person.name}
            </button>
          ))}
        </div>
        {activeKey ? (
          <>
            <dl className="attendance-hours-inline">
              <div>
                <dt>{t("Scheduled")}</dt>
                <dd>{formatHoursMinutes(hours.scheduled)}</dd>
              </div>
              <div>
                <dt>{t("Actual")}</dt>
                <dd>{formatHoursMinutes(hours.actual)}</dd>
              </div>
              <div>
                <dt>{t("Difference")}</dt>
                <dd>{formatSignedHours(hours.difference)}</dd>
              </div>
            </dl>
            {hours.forgottenCount > 0 ? (
              <p className="attendance-empty">
                {t('{{count}} entry over 16 hours not counted. Fix the time to include it.', { count: hours.forgottenCount })}
              </p>
            ) : null}
            <ul className="attendance-list">
              {personEntries.map((entry) => (
                <li key={entry.id}>
                  <strong>{formatEntryDateTime(entry.clock_in_at, timeZone)}–{entry.clock_out_at ? formatClockTime(entry.clock_out_at, timeZone) : t('now')}</strong>
                  {isForgottenClockIn(entry, now) ? <span className="attendance-pill is-gold">{t("Forgotten clock-out")}</span> : null}
                  <span>{formatHoursMinutes(actualWorkedMinutes(entry, breaksByEntry[entry.id] ?? [], now))}</span>
                  <span className="attendance-distance-row">
                    <DistanceChip entry={entry} stamp="in" />
                    <DistanceChip entry={entry} stamp="out" />
                  </span>
                  <button type="button" className="attendance-text-btn" onClick={() => { openFix(entry) }}>
                    <AttendanceIcon name="pencil" />{t('Fix time')}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </article>
      </>)}

      {fixEntry ? (
        <div className="attendance-consent" role="dialog" aria-modal="true" aria-labelledby="attendance-fix-title">
          <form className="attendance-consent-card" onSubmit={saveFix}>
            <h3 id="attendance-fix-title"><AttendanceIcon name="pencil" />{t('Fix time')}</h3>
            <label className="attendance-field">
              {t("Clock in")}
              <input type="datetime-local" lang="en-GB" value={fixClockIn} onChange={(event) => setFixClockIn(event.target.value)} required />
            </label>
            <label className="attendance-field">
              {t("Clock out")}
              <input type="datetime-local" lang="en-GB" value={fixClockOut} onChange={(event) => setFixClockOut(event.target.value)} />
            </label>
            <label className="attendance-field">
              {t("Note")}
              <textarea value={fixNote} onChange={(event) => setFixNote(event.target.value)} rows={3} required />
            </label>
            {audit.length > 0 ? (
              <ul className="attendance-audit" aria-label={t("Change history")}>
                {audit.map((row) => (
                  <li key={row.id}>
                    <span>{row.field}</span>
                    <span>{row.old_value || '—'} → {row.new_value || '—'}</span>
                    <span>{row.note}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="attendance-empty">{t("No changes recorded yet.")}</p>}
            <div className="attendance-consent-actions">
              <button type="submit" className="attendance-action attendance-action-in" disabled={busyId === fixEntry.id}>
                {t("Save")}
              </button>
              <button type="button" className="attendance-action attendance-action-break" onClick={() => setFixEntry(null)}>
                {t("Cancel")}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  )
}

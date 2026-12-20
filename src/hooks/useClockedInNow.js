import { startVisibleInterval } from '../lib/visibleInterval'
import { useEffect, useState } from 'react'
import { countClockedInNow, countForgottenClockOuts } from '../lib/attendance'
import { attendanceRange, loadAttendanceEntries } from '../services/attendanceService'

const REFRESH_MS = 60000

const UNKNOWN = { clockedInCount: null, forgottenClockOutCount: null, status: 'loading' }

/**
 * Attendance numbers for Today from one entries query (the same one the
 * On shift sheet uses, so every surface shows the same numbers): people
 * clocked in right now (forgotten clock-ins excluded) and forgotten
 * clock-outs awaiting a fix. The query returns every still-open entry, so
 * a forgotten clock-out from an earlier week is counted too.
 *
 * Counts are null while unknown — first load, a failed load, or when the
 * reader cannot see attendance (enabled=false, status 'disabled') — so
 * callers never present an unknown as zero. status is
 * 'loading' | 'ready' | 'error' | 'disabled'.
 */
export function useClockedInNow(workspaceId = '', timeZone = '', enabled = true, retryToken = 0) {
  const [result, setResult] = useState(UNKNOWN)

  useEffect(() => {
    const id = `${workspaceId ?? ''}`.trim()
    if (!enabled) {
      setResult({ clockedInCount: null, forgottenClockOutCount: null, status: 'disabled' })
      return undefined
    }
    if (!id) {
      setResult(UNKNOWN)
      return undefined
    }
    let cancelled = false
    const load = () => {
      const range = attendanceRange(new Date(), timeZone)
      loadAttendanceEntries(id, { fromDate: range.fromDate, toDate: range.toDate })
        .then((entries) => {
          if (cancelled) return
          const now = new Date()
          setResult({
            clockedInCount: countClockedInNow(entries, now),
            forgottenClockOutCount: countForgottenClockOuts(entries, now),
            status: 'ready',
          })
        })
        .catch(() => {
          if (cancelled) return
          // A background refresh failing keeps the last good numbers
          // (same rule as loadStatus); only a first load can error.
          setResult((current) => (current.status === 'ready'
            ? current
            : { clockedInCount: null, forgottenClockOutCount: null, status: 'error' }))
        })
    }
    load()
    const stopInterval = startVisibleInterval(load, REFRESH_MS)
    return () => {
      cancelled = true
      stopInterval()
    }
  }, [enabled, timeZone, workspaceId, retryToken])

  return result
}

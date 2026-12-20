import { startVisibleInterval } from '../lib/visibleInterval'
import { useEffect, useState } from 'react'
import { fetchPendingLeaveForWorkspace } from '../services/leaveService'

const REFRESH_MS = 60000

/**
 * How many leave requests are waiting for approval — the same pending
 * queue the manager leave inbox shows. Only loaded when the reader may
 * see that queue (enabled); staff never fetch other people's requests.
 *
 * count is null while unknown — first load, a failed load, or disabled —
 * so callers never present an unknown as zero. status is
 * 'loading' | 'ready' | 'error' | 'disabled'.
 */
export function usePendingLeaveCount(workspaceId = '', enabled = true, retryToken = 0) {
  const [result, setResult] = useState({ count: null, status: 'loading' })

  useEffect(() => {
    const id = `${workspaceId ?? ''}`.trim()
    if (!enabled) {
      setResult({ count: null, status: 'disabled' })
      return undefined
    }
    if (!id) {
      setResult({ count: null, status: 'loading' })
      return undefined
    }
    let cancelled = false
    const load = () => {
      fetchPendingLeaveForWorkspace(id)
        .then((records) => {
          if (!cancelled) setResult({ count: (records ?? []).length, status: 'ready' })
        })
        .catch(() => {
          if (cancelled) return
          // A background refresh failing keeps the last good count
          // (same rule as loadStatus); only a first load can error.
          setResult((current) => (current.status === 'ready'
            ? current
            : { count: null, status: 'error' }))
        })
    }
    load()
    const stopInterval = startVisibleInterval(load, REFRESH_MS)
    return () => {
      cancelled = true
      stopInterval()
    }
  }, [enabled, workspaceId, retryToken])

  return result
}

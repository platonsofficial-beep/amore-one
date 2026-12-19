import { describe, expect, it } from 'vitest'
import {
  combineLoadStatus,
  nextLoadStatus,
  shouldAutoRetryToday,
  TODAY_AUTO_RETRY_LIMIT,
} from './loadStatus'

describe('loadStatus', () => {
  it('keeps ready data ready during a background refresh', () => {
    expect(nextLoadStatus('ready', 'start')).toBe('ready')
    expect(nextLoadStatus('error', 'start')).toBe('loading')
    expect(nextLoadStatus(undefined, 'failure')).toBe('error')
    expect(nextLoadStatus('ready', 'failure')).toBe('ready')
  })

  it('any error wins when combining areas', () => {
    expect(combineLoadStatus('ready', 'loading')).toBe('loading')
    expect(combineLoadStatus('ready', 'error', 'loading')).toBe('error')
    expect(combineLoadStatus('ready', 'ready')).toBe('ready')
  })

  it('auto-retries a failed Today load only a bounded number of times', () => {
    expect(shouldAutoRetryToday('error', 0)).toBe(true)
    expect(shouldAutoRetryToday('error', TODAY_AUTO_RETRY_LIMIT - 1)).toBe(true)
    expect(shouldAutoRetryToday('error', TODAY_AUTO_RETRY_LIMIT)).toBe(false)
    expect(shouldAutoRetryToday('loading', 0)).toBe(false)
    expect(shouldAutoRetryToday('ready', 0)).toBe(false)
  })
})

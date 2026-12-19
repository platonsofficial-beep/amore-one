/**
 * @vitest-environment jsdom
 *
 * Regression guard (2026-12-19): the CI phone-viewport and service-worker
 * checks run the app with no database configured, so the Supabase client
 * is null. startUiLocaleSync() runs at startup, before the service worker
 * registers and before first render — it must quietly do nothing instead
 * of crashing the whole app to a blank page.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../lib/supabaseClient', () => ({
  supabase: null,
}))

import { startUiLocaleSync, syncUiLocale } from './uiLocaleService'

describe('ui locale sync without a database', () => {
  it('starts without throwing when supabase is null', () => {
    expect(() => startUiLocaleSync()).not.toThrow()
  })

  it('syncs as a no-op when supabase is null', async () => {
    await expect(syncUiLocale('el')).resolves.toBeUndefined()
    await expect(syncUiLocale('en')).resolves.toBeUndefined()
  })
})

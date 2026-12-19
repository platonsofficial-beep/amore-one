import { supabase } from '../lib/supabaseClient'
import { getLocale, subscribeLocale } from '../i18n/i18n'

/**
 * Tell the database which language this person reads, so push
 * notifications (written by SQL triggers, outside the app) can be sent
 * in that language. Needs supabase/push_notifications_locale.sql; until
 * Platon applies it the RPC does not exist and this quietly does nothing.
 * The in-app bell already re-words stored notifications client-side.
 */
let lastSynced = ''
let started = false

export async function syncUiLocale(locale = getLocale()) {
  // No database configured (CI viewport/service-worker checks run without
  // one): nothing to sync, and startup must not crash on a null client.
  if (!supabase) return
  const next = locale === 'el' ? 'el' : 'en'
  if (next === lastSynced) return
  try {
    const { error } = await supabase.rpc('set_my_ui_locale', { p_locale: next })
    if (!error) lastSynced = next
  } catch {
    // Offline or not signed in yet; the next sign-in or switch retries.
  }
}

export function startUiLocaleSync() {
  if (started) return
  started = true
  syncUiLocale()
  subscribeLocale(() => syncUiLocale())
  supabase?.auth?.onAuthStateChange?.((_event, session) => {
    if (session?.user) {
      lastSynced = ''
      syncUiLocale()
    }
  })
}

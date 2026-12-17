import { t } from '../i18n/i18n'
function normalizeSupabaseUrl(url) {
  if (!url) return ''

  return url
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/rest\/v1\//i, '/')
    .replace(/\/$/, '')
}

function processEnv(name) {
  // In the browser there is no `process` global. Reading it unguarded
  // throws a ReferenceError and blanks the app when the Vite variables
  // are missing, instead of showing the setup error below.
  if (typeof process === 'undefined' || !process?.env) return undefined
  return process.env[name]
}

function readSupabaseAnonKey() {
  return import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY
    ?? import.meta.env?.VITE_SUPABASE_ANON_KEY
    ?? processEnv('VITE_SUPABASE_PUBLISHABLE_KEY')
    ?? processEnv('VITE_SUPABASE_ANON_KEY')
    ?? ''
}

export function readSupabaseEnv() {
  const url = normalizeSupabaseUrl(
    import.meta.env?.VITE_SUPABASE_URL ?? processEnv('VITE_SUPABASE_URL') ?? '',
  )
  const anonKey = `${readSupabaseAnonKey()}`.trim()

  return {
    url,
    anonKey,
    isConfigured: Boolean(url && anonKey),
  }
}

export function getSupabaseSetupError() {
  const { url, anonKey } = readSupabaseEnv()

  if (!url && !anonKey) {
    return t("Missing Supabase environment variables. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).")
  }

  if (!url) {
    return t("Missing VITE_SUPABASE_URL. Add your Supabase project URL to the deployment environment.")
  }

  if (!anonKey) {
    return t("Missing Supabase anon key. Set VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY in the deployment environment.")
  }

  return null
}

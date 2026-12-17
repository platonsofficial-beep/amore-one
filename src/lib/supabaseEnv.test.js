import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getSupabaseSetupError, readSupabaseEnv } from './supabaseEnv'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('supabase env', () => {
  it('guards process access so the browser does not blank when vars are missing', () => {
    // In the browser there is no `process` global; an unguarded
    // `process.env` read throws a ReferenceError before the setup
    // error can render. Vitest rewrites import.meta.env to process.env,
    // so the guard itself is asserted on the source.
    const source = readFileSync(new URL('./supabaseEnv.js', import.meta.url), 'utf8')
    expect(source).toContain("typeof process === 'undefined'")
    expect(source).not.toMatch(/\?\?\s*process\.env/)
  })

  it('reports not configured when the variables are empty', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')

    expect(readSupabaseEnv().isConfigured).toBe(false)
    expect(getSupabaseSetupError()).toBeTruthy()
  })

  it('reads the Vite variables when they are set', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co/')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test-key')

    const env = readSupabaseEnv()
    expect(env.url).toBe('https://example.supabase.co')
    expect(env.anonKey).toBe('test-key')
    expect(env.isConfigured).toBe(true)
    expect(getSupabaseSetupError()).toBeNull()
  })
})

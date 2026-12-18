import { afterEach, describe, expect, it } from 'vitest'
import { liveLabels, setLocale, t } from './i18n'

afterEach(() => {
  setLocale('en')
})

describe('liveLabels', () => {
  it('rebuilds module-level label tables in the current language', () => {
    const options = liveLabels(() => [
      { id: 'all', label: t('All') },
      { id: 'pending', label: t('Pending') },
    ])
    setLocale('en')
    expect(options.map((option) => option.label)).toEqual(['All', 'Pending'])
    setLocale('el')
    expect(options.map((option) => option.label)).toEqual(['Όλα', 'Εκκρεμεί'])
    expect(options).toHaveLength(2)
    expect([...options][1].id).toBe('pending')
    expect(options.find((option) => option.id === 'all').label).toBe('Όλα')
    expect(Array.isArray(options)).toBe(true)
  })

  it('keeps object tables, frozen values, keys and JSON working', () => {
    const meta = liveLabels(() => Object.freeze({
      pending: Object.freeze({ label: t('Pending') }),
    }))
    setLocale('el')
    expect(meta.pending.label).toBe('Εκκρεμεί')
    expect(Object.keys(meta)).toEqual(['pending'])
    expect('pending' in meta).toBe(true)
    expect(JSON.stringify(meta)).toBe('{"pending":{"label":"Εκκρεμεί"}}')
    setLocale('en')
    expect(meta.pending.label).toBe('Pending')
  })

  it('keeps derived Maps reading fresh labels', () => {
    const defs = liveLabels(() => [{ id: 'pending', label: t('Pending') }])
    const byId = liveLabels(() => new Map(defs.map((entry) => [entry.id, entry])))
    setLocale('el')
    expect(byId.get('pending').label).toBe('Εκκρεμεί')
    expect(byId.size).toBe(1)
    expect([...byId.keys()]).toEqual(['pending'])
  })
})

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
    expect(Object.isFrozen(meta)).toBe(true)
    expect(Object.isFrozen(meta.pending)).toBe(true)
  })

  it('keeps frozen arrays reporting frozen across language switches', () => {
    const palette = liveLabels(() => Object.freeze([
      Object.freeze({ id: 'pending', label: t('Pending') }),
    ]))
    expect(Object.isFrozen(palette)).toBe(true)
    expect(Object.isFrozen(palette[0])).toBe(true)
    setLocale('el')
    expect(palette[0].label).toBe('Εκκρεμεί')
    expect(Object.isFrozen(palette)).toBe(true)
    expect(palette.map((entry) => entry.id)).toEqual(['pending'])
    expect(() => { palette.push({ id: 'x' }) }).toThrow()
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

import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLocale, t } from '../i18n/i18n'
import { localizedErrorMessage, localizedPlanCapMessage } from './localizedErrorMessage'

const GREEK = /[Α-ωΆ-ώ]/

afterEach(() => {
  setLocale('en')
  vi.restoreAllMocks()
})

describe('localizedErrorMessage', () => {
  it('shows a generic Greek fallback for an unknown raw error in Greek UI', () => {
    setLocale('el')
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const message = localizedErrorMessage(
      new Error('relation "stock_items" does not exist at character 42'),
      t('Unable to update stock item right now.'),
    )
    expect(message).toBe(t('This is not available yet. Try again later.'))
    expect(message).toMatch(GREEK)
    expect(message).not.toContain('relation')
    expect(spy).toHaveBeenCalled()
  })

  it('shows the generic localized sentence when there is no fallback', () => {
    setLocale('el')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(localizedErrorMessage(new Error('boom from the server'))).toBe(
      'Κάτι πήγε στραβά. Δοκίμασε ξανά.',
    )
    setLocale('en')
    expect(localizedErrorMessage(new Error('boom from the server'))).toBe(
      'Something went wrong. Try again.',
    )
  })

  it('shows a generic English fallback for an unknown raw error in English UI', () => {
    setLocale('en')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const message = localizedErrorMessage(
      new Error('duplicate key value violates unique constraint "x"'),
      t('Unable to create supplier right now.'),
    )
    // Known shape (duplicate) maps to its own plain English sentence.
    expect(message).toBe('This already exists.')
    expect(message).not.toContain('unique constraint')
  })

  it('maps known errors to localized sentences in both languages', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setLocale('el')
    expect(localizedErrorMessage(new Error('Failed to fetch'))).toBe(
      'Έλεγξε τη σύνδεση και δοκίμασε ξανά.',
    )
    expect(localizedErrorMessage({ code: '42501', message: 'permission denied for table stock_orders' })).toBe(
      'Δεν έχεις πρόσβαση να το κάνεις αυτό.',
    )
    expect(localizedErrorMessage(new Error('Only draft orders can be cancelled.'))).toBe(
      'Μόνο πρόχειρες παραγγελίες ακυρώνονται.',
    )
    setLocale('en')
    expect(localizedErrorMessage(new Error('Failed to fetch'))).toBe(
      'Check your connection and try again.',
    )
    expect(localizedErrorMessage(new Error('Only draft orders can be cancelled.'))).toBe(
      'Only draft orders can be cancelled.',
    )
  })

  it('translates a known catalog sentence and keeps an already-Greek one', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setLocale('el')
    expect(localizedErrorMessage(new Error('Choose an invoice file first.'))).toMatch(GREEK)
    const greek = t('Unable to save order right now.')
    expect(localizedErrorMessage(new Error(greek), t('Something went wrong. Try again.'))).toBe(greek)
    setLocale('en')
    expect(localizedErrorMessage(new Error(greek))).toBe('Unable to save order right now.')
  })

  it('never returns an untranslated English fallback in Greek UI', () => {
    setLocale('el')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const message = localizedErrorMessage(new Error('mystery'), 'Some English fallback.')
    expect(message).toMatch(GREEK)
    expect(message).not.toContain('English')
  })

  it('does not log when mapping during render', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    localizedErrorMessage('mystery', 'Fallback.', { log: false })
    expect(spy).not.toHaveBeenCalled()
  })

  it('turns raw plan-cap codes into friendly sentences in both languages', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setLocale('en')
    expect(localizedErrorMessage(new Error('plan_venue_cap'))).toBe(
      'Your plan does not include another venue. Upgrade your plan to add one.',
    )
    expect(localizedErrorMessage({ code: 'P0001', message: 'plan_staff_cap' })).toBe(
      "Your plan's staff limit is full. Upgrade your plan to add more people.",
    )
    setLocale('el')
    const venue = localizedErrorMessage(new Error('plan_venue_cap'))
    const staff = localizedPlanCapMessage(new Error('plan_staff_cap'))
    expect(venue).toMatch(GREEK)
    expect(venue).not.toContain('plan_venue_cap')
    expect(staff).toMatch(GREEK)
    expect(staff).not.toContain('plan_staff_cap')
    expect(localizedPlanCapMessage(new Error('something else'))).toBe('')
  })
})

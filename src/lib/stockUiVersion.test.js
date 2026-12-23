import { describe, expect, it } from 'vitest'
import { isNewStockUi, resolveStockUiVersion } from './stockUiVersion'

describe('resolveStockUiVersion', () => {
  it('keeps new only when explicitly new', () => {
    expect(resolveStockUiVersion('new')).toBe('new')
    expect(isNewStockUi('new')).toBe(true)
  })

  it.each([undefined, null, '', 'old', 'NEW', 'yes', 1, {}, []])(
    'fails safe to old for %s',
    (value) => {
      expect(resolveStockUiVersion(value)).toBe('old')
      expect(isNewStockUi(value)).toBe(false)
    },
  )
})

/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STOCK_SECTIONS, getModuleTitle, getModuleSubtitle } from './appNavigation'
import { readPersistedNavigation } from './navigationPersistence'

const appSource = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8')
const inventoryCountSource = readFileSync(
  resolve(process.cwd(), 'src/components/stock/InventoryCountView.jsx'),
  'utf8',
)

describe('Inventory Count section foundation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('registers Inventory Count in the Stock section navigation', () => {
    expect(STOCK_SECTIONS).toEqual(expect.arrayContaining([
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'take', label: 'Take' },
      { id: 'count', label: 'Counts' },
      { id: 'storages', label: 'Storages' },
      { id: 'suppliers', label: 'Suppliers' },
      { id: 'orders', label: 'Orders' },
      { id: 'migration', label: 'Import' },
    ]))
    expect(STOCK_SECTIONS.map((section) => section.id)).toEqual([
      'dashboard',
      'take',
      'count',
      'storages',
      'suppliers',
      'orders',
      'migration',
    ])
    expect(STOCK_SECTIONS.find((section) => section.id === 'migration')?.id).toBe('migration')
  })

  it('accepts count in Stock section persistence normalization', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => JSON.stringify({ activeView: 'stock', stockSection: 'count' }),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
    })

    expect(readPersistedNavigation()).toMatchObject({
      activeView: 'stock',
      stockSection: 'count',
    })
  })

  it('rejects unknown Stock sections without affecting count allowlist', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => JSON.stringify({ activeView: 'stock', stockSection: 'not-a-section' }),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
    })

    expect(readPersistedNavigation().stockSection).toBe('dashboard')
  })

  it('wires InventoryCountView into the Stock workspace section switch', () => {
    expect(appSource).toContain("import { InventoryCountView } from './components/stock/InventoryCountView'")
    expect(appSource).toContain("activeView === 'stock' && !showNewStockUi && !isStockUiVersionLoading && stockSection === 'count'")
    expect(appSource).toContain('<InventoryCountView')
    expect(appSource).toContain('initialOpenSessionId={inventoryCountOpenSessionId}')
    expect(appSource).toContain('onOpenInventoryCountSession={handleOpenInventoryCountSession}')
    expect(appSource).toContain("activeView === 'stock' && !showNewStockUi && !isStockUiVersionLoading && stockSection === 'dashboard'")
    expect(appSource).toContain("activeView === 'stock' && !showNewStockUi && !isStockUiVersionLoading && stockSection === 'migration'")
  })

  it('keeps the foundation free of session creation, posting, and local persistence', () => {
    expect(inventoryCountSource).toContain('Start count')
    expect(inventoryCountSource).toContain('InventoryCountWizard')
    expect(inventoryCountSource).toContain('onClick')
    expect(inventoryCountSource).toContain('useState')
    expect(inventoryCountSource).toContain('listInventoryCountHomeSessions')
    expect(inventoryCountSource).not.toMatch(/recordStockMovement|createCount|postCount|localStorage/i)
    expect(inventoryCountSource).toContain('No active counts.')
    expect(inventoryCountSource).toContain('No paused counts.')
    expect(inventoryCountSource).toContain('No completed counts yet.')
  })

  it('exposes Inventory Count module chrome copy', () => {
    expect(getModuleTitle('stock', { stockSection: 'count' })).toBe('Counts')
    expect(getModuleSubtitle('stock', 'Friday', { stockSection: 'count' })).toContain('review variances')
  })
})

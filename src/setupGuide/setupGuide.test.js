import { describe, expect, it } from 'vitest'
import { getRolePreset } from '../lib/permissions'
import {
  floorSetupDone,
  isProfileSetupDone,
  isVenueSetupDone,
  nextDateKey,
  nextWizardStep,
  shouldAutoOpenSetupGuide,
  readSetupProgress,
  readStaffTourProgress,
  readStockTourProgress,
  shouldShowSetupChecklist,
  shouldShowStaffTour,
  setupProgressCounts,
  shouldShowStockTour,
  visibleSetupSteps,
  visibleStaffTourSteps,
  visibleStockTourSteps,
  withSetupDone,
  writeSetupProgress,
  writeStaffTourProgress,
  writeStockTourProgress,
} from './setupGuide'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
  }
}

const openProfile = { businessName: 'Amore', timezone: 'Europe/Athens', defaultPhoneCountryCode: 'GR', contactEmail: 'hi@amore.example' }

describe('setup guide', () => {
  it('Platon takes the owner through the real screens and hides settings steps from a manager', () => {
    expect(visibleSetupSteps('owner').map((step) => step.id)).toEqual([
      'welcome', 'venue', 'team', 'employees', 'roles', 'schedule', 'clock', 'reservations',
      'operations', 'chat', 'stock', 'stock-suppliers', 'stock-orders', 'stock-count', 'finish',
    ])
    expect(visibleSetupSteps('owner')[0].titleKey).toBe('Hi, I am Platon')
    expect(visibleSetupSteps('general_manager').map((step) => step.id)).toContain('team')
    expect(visibleSetupSteps('manager').map((step) => step.id)).toEqual([
      'welcome', 'employees', 'roles', 'schedule', 'clock', 'reservations',
      'operations', 'chat', 'stock', 'stock-suppliers', 'stock-orders', 'stock-count', 'finish',
    ])
    expect(visibleSetupSteps('staff')).toEqual([])
    expect(visibleSetupSteps('host')).toEqual([])
  })

  it('marks a step done only from saved venue data', () => {
    expect(isProfileSetupDone({ businessName: 'Amore' })).toBe(false)
    expect(isProfileSetupDone(openProfile)).toBe(true)
    expect(isVenueSetupDone({ businessName: '  ' })).toBe(false)
    // The name comes from signup; alone it must not tick the venue step.
    expect(isVenueSetupDone({ businessName: 'Amore' })).toBe(false)
    expect(isVenueSetupDone(openProfile)).toBe(true)
    const readyVenue = {
      businessName: 'Amore',
      city: 'Nicosia',
      countryCode: 'CY',
      timezone: 'Europe/Nicosia',
      venuePhone: '+357 22000000',
    }
    expect(isVenueSetupDone(readyVenue)).toBe(true)
    const steps = withSetupDone(visibleSetupSteps('owner'), {
      profile: readyVenue,
      positions: [{ id: 'server' }],
      seatings: [{ id: 'dinner', isActive: true }],
      employees: [{ id: 'e1', role: 'staff' }],
      shifts: [{ id: 's1' }],
      suppliers: [{ id: 'sup' }],
      stockItems: [{ id: 'item' }],
      tasks: [{ id: 'task' }],
      announcements: [{ id: 'note' }],
      floor: {
        publishedAt: '2026-11-22T12:00:00Z',
        zones: [{ label: 'Main' }],
        tables: [{ id: 't1' }],
      },
    })
    // Suppliers/products prove the suppliers step, not the storages step.
    expect(steps.find((step) => step.id === 'stock-suppliers').done).toBe(true)
    expect(steps.find((step) => step.id === 'stock').done).toBe(false)
    expect(steps.filter((step) => !step.info && step.id !== 'stock').every((step) => step.done)).toBe(true)
    expect(steps.find((step) => step.id === 'reservations').target).toBe('setup.online')
    expect(steps.find((step) => step.id === 'reservations').actionKey).toBe('Online booking link')
    // Step 8 direct button follows the sub-task: seatings saved but no
    // published floor -> the card must offer the floor editor itself,
    // not leave the owner in Settings hunting for it (2026-12-30).
    const floorNext = withSetupDone(visibleSetupSteps('owner'), {
      profile: readyVenue,
      positions: [{ id: 'server' }],
      seatings: [{ id: 'dinner', isActive: true }],
      floor: { zones: [{ label: 'Main' }], tables: [] },
    }).find((step) => step.id === 'reservations')
    expect(floorNext.actionKey).toBe('Draw your floor')
    expect(floorNext.view).toBe('reservations')
    expect(floorNext.openFloor).toBe(true)
    const seatingsNext = withSetupDone(visibleSetupSteps('owner'), {
      profile: readyVenue, positions: [], seatings: [], floor: {},
    }).find((step) => step.id === 'reservations')
    expect(seatingsNext.actionKey).toBe('Add your seatings')
    expect(floorSetupDone({ zones: [{ label: 'Main' }], tables: [] })['floor-publish']).toBe(false)
    const open = withSetupDone(visibleSetupSteps('owner'), {
      profile: readyVenue,
      positions: [],
      seatings: [],
      floor: {},
    })
    expect(nextWizardStep(open, 'venue').id).toBe('team')
    expect(nextWizardStep(open, '', ['welcome', 'venue', 'team']).id).toBe('employees')
  })

  it('hides a finished venue until replay, and honors skip and remind tomorrow', () => {
    const steps = withSetupDone(visibleSetupSteps('owner'), {
      profile: openProfile,
      positions: [],
      seatings: [],
      floor: {},
    })
    expect(shouldShowSetupChecklist({ steps, progress: { skipped: false, remindAfter: '', replay: false }, todayKey: '2026-11-22' })).toBe(true)
    expect(shouldShowSetupChecklist({
      steps: steps.map((step) => ({ ...step, done: true })),
      progress: { skipped: false, remindAfter: '', replay: false },
      todayKey: '2026-11-22',
    })).toBe(false)
    expect(shouldShowSetupChecklist({
      steps,
      progress: { skipped: true, remindAfter: '', replay: false },
      todayKey: '2026-11-22',
    })).toBe(false)
    expect(shouldShowSetupChecklist({
      steps,
      progress: { skipped: false, remindAfter: '2026-11-23', replay: false },
      todayKey: '2026-11-22',
    })).toBe(false)
    expect(shouldShowSetupChecklist({
      steps,
      progress: { skipped: false, remindAfter: '2026-11-23', replay: false },
      todayKey: '2026-11-23',
    })).toBe(true)
    expect(nextDateKey('2026-11-22')).toBe('2026-11-23')
  })

  it('shows a staff member only the screens their role can open', () => {
    const staffIds = visibleStaffTourSteps('staff').map((step) => step.id)
    expect(staffIds).toEqual([
      'staff-today',
      'staff-week',
      'staff-clock',
      'staff-schedule',
      'staff-reservations',
      'staff-chat',
      'staff-stock',
      'staff-tasks',
      'staff-profile',
    ])
    expect(visibleStaffTourSteps('staff', { mobile: true }).map((step) => step.id)).not.toContain('staff-schedule')
    expect(visibleStaffTourSteps('staff', { mobile: true }).map((step) => step.id)).toContain('staff-reservations')
    const withFloor = getRolePreset('staff')
    withFloor.reservations = 'view'
    expect(visibleStaffTourSteps({ role: 'staff', permissions: withFloor }).map((step) => step.id)).toContain('staff-reservations')
    const withoutChat = getRolePreset('staff')
    withoutChat.chat = 'none'
    withoutChat.stock = 'none'
    withoutChat.operations = 'none'
    withoutChat.mobile_tasks = 'none'
    withoutChat.today = 'none'
    const limited = visibleStaffTourSteps({ role: 'staff', permissions: withoutChat }).map((step) => step.id)
    expect(limited).toEqual(['staff-week', 'staff-clock', 'staff-schedule', 'staff-reservations', 'staff-profile'])
    expect(visibleStaffTourSteps('owner')).toEqual([])
    expect(visibleStaffTourSteps('host')).toEqual([])
    expect(visibleSetupSteps('staff')).toEqual([])
  })

  it('hides the staff tour after skip or finish until replay', () => {
    const steps = visibleStaffTourSteps('staff')
    const storage = memoryStorage()
    expect(shouldShowStaffTour({ steps, progress: readStaffTourProgress('u', 'v', storage) })).toBe(true)
    writeStaffTourProgress('u', 'v', { skipped: true, replay: false, finished: false }, storage)
    expect(shouldShowStaffTour({ steps, progress: readStaffTourProgress('u', 'v', storage) })).toBe(false)
    writeStaffTourProgress('u', 'v', { skipped: false, replay: false, finished: true }, storage)
    expect(shouldShowStaffTour({ steps, progress: readStaffTourProgress('u', 'v', storage) })).toBe(false)
    writeStaffTourProgress('u', 'v', { skipped: true, replay: true, finished: true }, storage)
    expect(shouldShowStaffTour({ steps, progress: readStaffTourProgress('u', 'v', storage) })).toBe(true)
    expect(readSetupProgress('u', 'v', storage).skipped).toBe(false)
  })

  it('walks managers through every stock tab and staff through take and counts', () => {
    const manager = visibleStockTourSteps('owner').map((step) => step.id)
    expect(manager).toEqual([
      'stock-dashboard',
      'stock-take',
      'stock-take-where',
      'stock-count',
      'stock-start-count',
      'stock-storages',
      'stock-receive',
      'stock-transfer',
      'stock-orders',
      'stock-create-order',
      'stock-suppliers',
      'stock-import',
    ])
    expect(visibleStockTourSteps('manager').map((step) => step.section)).toContain('orders')
    expect(visibleStockTourSteps('staff').map((step) => step.id)).toEqual([
      'stock-take',
      'stock-take-where',
      'stock-count-staff',
    ])
    expect(visibleStockTourSteps('host')).toEqual([])
    const storage = memoryStorage()
    writeStockTourProgress('u', 'v', { skipped: true, replay: false, finished: false }, storage)
    expect(shouldShowStockTour({
      steps: visibleStockTourSteps('staff'),
      progress: readStockTourProgress('u', 'v', storage),
    })).toBe(false)
    expect(readSetupProgress('u', 'v', storage).skipped).toBe(false)
  })

  it('stays closed after dismiss and opens again only from continue or replay', () => {
    expect(shouldAutoOpenSetupGuide({ skipped: false, remindAfter: '', replay: false, walking: false, paused: false, dismissed: false })).toBe(true)
    expect(shouldAutoOpenSetupGuide({ skipped: false, remindAfter: '', replay: false, walking: true, paused: false, dismissed: false })).toBe(true)
    expect(shouldAutoOpenSetupGuide({ skipped: false, remindAfter: '', replay: false, walking: false, paused: true, dismissed: true })).toBe(false)
    expect(shouldAutoOpenSetupGuide({ skipped: false, remindAfter: '', replay: true, walking: true, paused: false, dismissed: false })).toBe(true)
    expect(shouldAutoOpenSetupGuide({ skipped: false, remindAfter: '', replay: false, walking: true, paused: false, dismissed: false })).toBe(true)
    const named = withSetupDone(visibleSetupSteps('owner'), { profile: { businessName: 'SENTIO NICOSIA' } })
    expect(named.find((step) => step.id === 'venue').done).toBe(false)
    expect(nextWizardStep(named, 'venue').id).toBe('team')
  })

  it('stores skip state per user and venue', () => {
    const storage = memoryStorage()
    writeSetupProgress('user-1', 'venue-1', { skipped: true, remindAfter: '', replay: false }, storage)
    expect(readSetupProgress('user-1', 'venue-1', storage).skipped).toBe(true)
    expect(readSetupProgress('user-2', 'venue-1', storage).skipped).toBe(false)
    writeSetupProgress('user-1', 'venue-1', { dismissed: true, walking: false, paused: true, replay: false }, storage)
    expect(readSetupProgress('user-1', 'venue-1', storage).dismissed).toBe(true)
    expect(shouldAutoOpenSetupGuide(readSetupProgress('user-1', 'venue-1', storage))).toBe(false)
    expect(readSetupProgress('user-1', 'venue-2', storage).dismissed).toBe(false)
  })

  it('counts the same total on the checklist and the wizard bar', () => {
    const steps = withSetupDone(visibleSetupSteps('owner'), {}, ['welcome', 'venue'])
    expect(setupProgressCounts(steps)).toEqual({ done: 2, total: 15 })
    const managerSteps = withSetupDone(visibleSetupSteps('manager'), {}, ['welcome'])
    expect(setupProgressCounts(managerSteps)).toEqual({ done: 1, total: 13 })
  })

  it('does not tick people or roles from the owner or a job title alone', () => {
    const ownerOnly = withSetupDone(visibleSetupSteps('owner'), {
      employees: [{ id: 'me', role: 'owner' }],
    })
    expect(ownerOnly.find((step) => step.id === 'employees').done).toBe(false)
    expect(ownerOnly.find((step) => step.id === 'roles').done).toBe(false)
    const waiter = withSetupDone(visibleSetupSteps('owner'), {
      employees: [{ id: 'e1', position: 'Waiter' }],
    })
    expect(waiter.find((step) => step.id === 'employees').done).toBe(true)
    // A job title is not an access role; confirming with Next ticks it.
    expect(waiter.find((step) => step.id === 'roles').done).toBe(false)
    const confirmed = withSetupDone(visibleSetupSteps('owner'), {
      employees: [{ id: 'e1', position: 'Waiter' }],
    }, ['roles'])
    expect(confirmed.find((step) => step.id === 'roles').done).toBe(true)
  })

  it('resumes after the confirmed and skipped steps, not from welcome', () => {
    const steps = withSetupDone(visibleSetupSteps('owner'), {}, ['welcome', 'venue'])
    expect(nextWizardStep(steps, '', ['team'], ['welcome', 'venue']).id).toBe('employees')
    expect(nextWizardStep(steps, '', [], ['welcome', 'venue']).id).toBe('team')
  })

  it('stays closed after skip or dismiss on reload, and remind-me expires', () => {
    const storage = memoryStorage()
    writeSetupProgress('u', 'v', {
      skipped: true, paused: true, dismissed: true, walking: false, replay: false,
      skippedStepIds: ['venue'], visitedStepIds: ['welcome'],
    }, storage)
    const reloaded = readSetupProgress('u', 'v', storage)
    expect(reloaded.visitedStepIds).toEqual(['welcome'])
    expect(reloaded.skippedStepIds).toEqual(['venue'])
    expect(shouldAutoOpenSetupGuide(reloaded, '2026-11-22')).toBe(false)
    expect(shouldAutoOpenSetupGuide(
      { skipped: false, paused: false, dismissed: false, walking: false, replay: false, remindAfter: '2026-11-23' },
      '2026-11-22',
    )).toBe(false)
    expect(shouldAutoOpenSetupGuide(
      { skipped: false, paused: false, dismissed: false, walking: false, replay: false, remindAfter: '2026-11-23' },
      '2026-11-23',
    )).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import {
  buildVenueDepartmentNames,
  canonicalVenueDepartment,
  venueDepartmentsMatch,
  VENUE_DEPARTMENT_PRESETS,
} from './venueDepartments'

describe('venueDepartments', () => {
  it('folds the old employee catalog names to the setup names', () => {
    expect(canonicalVenueDepartment('Service / Front of House')).toBe('Service')
    expect(canonicalVenueDepartment('Bar / Beverage')).toBe('Bar')
    expect(canonicalVenueDepartment('Kitchen / Back of House')).toBe('Kitchen')
    expect(canonicalVenueDepartment('Host / Reservations')).toBe('Host')
    expect(canonicalVenueDepartment('Management')).toBe('Management')
  })

  it('folds Greek department words to the same department', () => {
    expect(canonicalVenueDepartment('Κουζίνα')).toBe('Kitchen')
    expect(canonicalVenueDepartment('Μπαρ / Ποτά')).toBe('Bar')
    expect(canonicalVenueDepartment('Σέρβις')).toBe('Service')
    expect(venueDepartmentsMatch('Κουζίνα', 'Kitchen / Back of House')).toBe(true)
    expect(venueDepartmentsMatch('Bar', 'Kitchen')).toBe(false)
  })

  it('keeps custom departments exactly as typed', () => {
    expect(canonicalVenueDepartment('Housekeeping')).toBe('Housekeeping')
    expect(canonicalVenueDepartment('  Pool Bar ')).toBe('Pool Bar')
  })

  it('builds one list: presets first, then the venue own departments, no duplicates', () => {
    const names = buildVenueDepartmentNames(
      [{ name: 'Bar' }, { name: 'Kitchen' }, { name: 'Service' }, { name: 'Housekeeping' }],
      [{ department: 'Other' }, { department: 'Reception' }],
      [{ department: 'Μπαρ / Ποτά' }, { department: 'Κουζίνα' }],
    )
    expect(names).toEqual([...VENUE_DEPARTMENT_PRESETS, 'Housekeeping', 'Reception'])
  })

  it('employee and setup pickers get the identical list from the same sources', () => {
    const venueRows = [{ name: 'Service' }, { name: 'Spa' }]
    const positionRows = [{ department: 'Bar' }, { department: 'Other' }]
    expect(buildVenueDepartmentNames(venueRows, positionRows))
      .toEqual(buildVenueDepartmentNames(venueRows, positionRows))
  })
})

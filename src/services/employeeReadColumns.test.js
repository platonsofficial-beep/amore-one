import { describe, expect, it } from 'vitest'
import {
  EMPLOYEE_LEGACY_PUBLIC_COLUMNS,
  EMPLOYEE_PUBLIC_COLUMNS,
  isDaysPerMonthUnavailableError,
} from './employeeReadColumns'

describe('employeeReadColumns', () => {
  it('legacy columns drop only days_per_month', () => {
    expect(EMPLOYEE_PUBLIC_COLUMNS).toContain('days_per_month')
    expect(EMPLOYEE_LEGACY_PUBLIC_COLUMNS).not.toContain('days_per_month')
    expect(EMPLOYEE_LEGACY_PUBLIC_COLUMNS.split(', ')).toEqual(
      EMPLOYEE_PUBLIC_COLUMNS.split(', ').filter((c) => c !== 'days_per_month'),
    )
  })

  it('detects missing column and column-grant permission denial', () => {
    expect(isDaysPerMonthUnavailableError({ message: 'column employees.days_per_month does not exist' })).toBe(true)
    // Postgres privilege denial names the table only.
    expect(isDaysPerMonthUnavailableError({ code: '42501', message: 'permission denied for table employees' })).toBe(true)
    expect(isDaysPerMonthUnavailableError({ message: 'permission denied for table employees' })).toBe(true)
    expect(isDaysPerMonthUnavailableError({ message: 'network timeout' })).toBe(false)
    expect(isDaysPerMonthUnavailableError(null)).toBe(false)
  })
})

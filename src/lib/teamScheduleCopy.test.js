import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { setLocale, translate } from '../i18n/i18n'
import { translateKnownLabel, translatePlaceLabel } from './areaLabels'
import { dayMonthYearToIso, isoToDayMonthYear } from './localeDate'

const GREEK = /[Α-ωΆ-ώ]/

describe('team and schedule copy', () => {
  beforeEach(() => {
    setLocale('en')
  })

  it('keeps the English directory line and translates it in Greek', () => {
    const vars = [
      ['{{count}} Employee', 8],
      ['{{count}} working now', 3],
      ['{{count}} department', 4],
    ]
    const english = vars.map(([key, count]) => translate(key, { count }, 'en')).join(' • ')
    const greek = vars.map(([key, count]) => translate(key, { count }, 'el')).join(' • ')
    expect(english).toBe('8 Employees • 3 Working now • 4 Departments')
    expect(greek).toBe('8 άτομα • 3 δουλεύουν τώρα • 4 τμήματα')
    expect(translate('+ Add Employee', {}, 'en')).toBe('+ Add Employee')
    expect(translate('+ Add Employee', {}, 'el')).toMatch(GREEK)
  })

  it('translates areas, today lines, and leave types without changing English', () => {
    expect(translateKnownLabel('Kitchen')).toBe('Kitchen')
    expect(translate('Kitchen', {}, 'el')).toBe('Κουζίνα')
    expect(translatePlaceLabel('Bar / Beverage')).toBe('Bar / Beverage')
    expect(translate('Bar / Beverage', {}, 'el')).toBe('Μπαρ / Ποτά')
    expect(translate('Until {{time}}', { time: '00:30' }, 'en')).toBe('Until 00:30')
    expect(translate('Until {{time}}', { time: '00:30' }, 'el')).toBe('Έως 00:30')
    expect(translate('{{count}} team members on shift', { count: 3 }, 'en')).toBe('3 team members on shift')
    expect(translate('{{count}} team members on shift', { count: 1 }, 'en')).toBe('1 team member on shift')
    expect(translate('Vacation', {}, 'en')).toBe('Vacation')
    expect(translate('Vacation', {}, 'el')).toMatch(GREEK)
    expect(translate('Off', {}, 'en')).toBe('Off')
    expect(translate('Off', {}, 'el')).toBe('Ρεπό')
    expect(translate('Access off', {}, 'en')).toBe('Off')
    expect(translate('Access off', {}, 'el')).toBe('Όχι')
  })

  it('translates stored Greek system values into English and back', () => {
    setLocale('en')
    expect(translateKnownLabel('Υποδοχή')).toBe('Host')
    expect(translateKnownLabel('Ευέλικτο / Κυλιόμενο')).toBe('Flexible / Rotating')
    expect(translateKnownLabel('Αρχισερβιτόρος')).toBe('Head Waiter')
    expect(translateKnownLabel('Ρεπό')).toBe('Day Off')
    expect(translateKnownLabel('Αρχιμπάρμαν')).toBe('Head Bartender')
    expect(translatePlaceLabel('Μπαρ / Ποτά')).toBe('Bar / Beverage')
    expect(translateKnownLabel('Δικό μου πόστο')).toBe('Δικό μου πόστο')
    setLocale('el')
    expect(translateKnownLabel('Host')).toBe('Υποδοχή')
    expect(translateKnownLabel('Reception')).toBe('Υποδοχή')
    expect(translateKnownLabel('Flexible / Rotating')).toBe('Ευέλικτο / Κυλιόμενο')
    expect(translateKnownLabel('Waiter')).toBe('Σερβιτόρος')
    expect(translatePlaceLabel('Bar / Beverage')).toBe('Μπαρ / Ποτά')
    expect(translateKnownLabel('Ευέλικτο / Κυλιόμενο')).toBe('Ευέλικτο / Κυλιόμενο')
  })

  it('uses dd/mm/yyyy for Greek date fields', () => {
    expect(isoToDayMonthYear('2026-11-16')).toBe('16/11/2026')
    expect(dayMonthYearToIso('16/11/2026')).toBe('2026-11-16')
    expect(dayMonthYearToIso('11/16/2026')).toBe('')
    expect(dayMonthYearToIso('31/02/2026')).toBe('')
  })

  it('lets iPad portrait week titles wrap instead of ellipsizing', () => {
    const css = readFileSync(new URL('../safeOverlay.css', import.meta.url), 'utf8')
    const start = css.indexOf('iPad portrait week cards')
    const block = css.slice(start, start + 900)
    expect(block).toContain('orientation: portrait')
    expect(block).toContain('overflow-wrap: normal')
    expect(block).toContain('word-break: normal')
    expect(block).toContain('text-overflow: unset')
    expect(block).not.toContain('text-overflow: ellipsis')
  })

  it('translates stored position names in every position picker, not only the profile', () => {
    const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
    // Primary position trigger + dropdown options (legacy stored «Υποδοχή»)
    expect(app).toContain('translateKnownLabel(option.name)')
    expect(app).not.toContain('>\n                {option.name}\n')
    // Additional positions picker + closed label
    expect(app).toContain('translateKnownLabel(position.label)')
    expect(app).toContain('translateKnownLabel(storedLabel)')
    const positions = readFileSync(new URL('../components/workspace/WorkspacePositionsSection.jsx', import.meta.url), 'utf8')
    expect(positions).toContain('translateKnownLabel(position.name)')
  })

  it('translates stored Greek positions in Assign employees list and filter', () => {
    setLocale('en')
    for (const [stored, shown] of [
      ['Αρχιμπάρμαν', 'Head Bartender'],
      ['Αρχισερβιτόρος', 'Head Waiter'],
      ['Αρχισέφ', 'Head Chef'],
      ['Κομι σεφ', 'Commis Chef'],
      ['Σερβιτόρος', 'Waiter'],
      ['Σεφ παρτί', 'Chef de Partie'],
      ['Σου σεφ', 'Sous Chef'],
      ['Υποδοχή', 'Host'],
    ]) {
      expect(translateKnownLabel(stored)).toBe(shown)
    }
    const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
    // Both position filters (Staff availability + Assign employees) display
    // the translated label while keeping the stored value for matching.
    expect(app.match(/option === 'All' \? t\("All positions"\) : translateKnownLabel\(option\)/g)).toHaveLength(2)
    expect(app).not.toContain("option === 'All' ? t(\"All positions\") : option}")
    // Assign employees rows + staff availability chips
    expect(app).toContain('rawPositionLabel ? translateKnownLabel(rawPositionLabel)')
    expect(app).toContain('const positionLabel = translateKnownLabel(getEmployeePrimaryPosition(employee))')
  })

  it('translates stored values in roster list and shift details both ways', () => {
    setLocale('en')
    expect(translateKnownLabel('Σερβιτόρος')).toBe('Waiter')
    expect(translateKnownLabel('Προγραμματισμένο')).toBe('Scheduled')
    expect(translatePlaceLabel('Μπαρ / Ποτά')).toBe('Bar / Beverage')
    setLocale('el')
    expect(translateKnownLabel('Waiter')).toBe('Σερβιτόρος')
    expect(translateKnownLabel('Scheduled')).toBe('Προγραμματισμένο')
    expect(translatePlaceLabel('Bar / Beverage')).toBe('Μπαρ / Ποτά')
    expect(translateKnownLabel('Δικό μου πόστο')).toBe('Δικό μου πόστο')
    const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
    // Roster-by-department rows + employee week role
    expect(app).toContain('rawEmployeePosition ? translateKnownLabel(rawEmployeePosition)')
    expect(app).toContain('employee-week-shift-role">{translateKnownLabel(shift.role)}')
    expect(app).not.toContain('employee-week-shift-role">{shift.role}')
    // Shift details drawer: position, department, area, status
    expect(app).toContain('translateKnownLabel(selectedShift.role || selectedShift.employeeRecord?.position)')
    expect(app).toContain("translatePlaceLabel(selectedShift.employeeRecord?.department || 'Service')")
    expect(app).toContain('selectedShift.area ? translateKnownLabel(selectedShift.area)')
    expect(app).toContain("translateKnownLabel(selectedShift.status || 'Scheduled')")
    expect(app).not.toContain("{selectedShift.status || 'Scheduled'}")
    // Shift form position picker displays translated, keeps stored value
    expect(app).toContain('value={name}>{translateKnownLabel(name)}</option>')
  })
})

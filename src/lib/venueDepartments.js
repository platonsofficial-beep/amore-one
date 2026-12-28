// One department list for the whole venue (Platon 2026-12-28).
//
// Setup positions showed Bar / Service / Kitchen / Management / Other
// while Add employee showed a different catalog list (Service / Front
// of House, Bar / Beverage, Kitchen / Back of House, Host /
// Reservations). Same venue, two lists — confusing and it stored
// different words for the same department.
//
// Every picker now builds from buildVenueDepartmentNames(): the shared
// presets first, then the venue's own departments (workspace_departments
// from stock setup, departments already used by positions/employees),
// with known long/Greek aliases folded to the short preset name so
// "Service / Front of House", "Σέρβις" and "Service" are one department.
// Custom names a person typed stay exactly as typed.

export const VENUE_DEPARTMENT_PRESETS = ['Bar', 'Service', 'Kitchen', 'Management', 'Host', 'Other']

const DEPARTMENT_ALIASES = new Map(Object.entries({
  bar: 'Bar',
  'bar / beverage': 'Bar',
  'bar/beverage': 'Bar',
  beverage: 'Bar',
  drinks: 'Bar',
  'μπαρ': 'Bar',
  'μπαρ / ποτά': 'Bar',
  'μπαρ/ποτά': 'Bar',
  service: 'Service',
  'service / front of house': 'Service',
  'front of house': 'Service',
  foh: 'Service',
  'σέρβις': 'Service',
  'σερβίρισμα': 'Service',
  kitchen: 'Kitchen',
  'kitchen / back of house': 'Kitchen',
  'back of house': 'Kitchen',
  boh: 'Kitchen',
  culinary: 'Kitchen',
  'κουζίνα': 'Kitchen',
  management: 'Management',
  'διοίκηση': 'Management',
  host: 'Host',
  'host / reservations': 'Host',
  reservations: 'Host',
  hosting: 'Host',
  'υποδοχή': 'Host',
  other: 'Other',
  'άλλο': 'Other',
}))

/** Fold a known alias to its short preset name; custom names stay as typed. */
export function canonicalVenueDepartment(value) {
  const raw = `${value ?? ''}`.trim()
  if (!raw) return ''
  return DEPARTMENT_ALIASES.get(raw.toLowerCase()) ?? raw
}

export function venueDepartmentsMatch(left, right) {
  const a = canonicalVenueDepartment(left)
  const b = canonicalVenueDepartment(right)
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase())
}

/**
 * The venue's departments, one list for every picker: shared presets in
 * setup order, then the venue's own departments in the order given
 * (workspace_departments, position departments, employee departments…).
 * Accepts strings or rows with a name/department field.
 */
export function buildVenueDepartmentNames(...sources) {
  const names = []
  const seen = new Set()
  const push = (value) => {
    const name = canonicalVenueDepartment(value)
    if (!name) return
    const key = name.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    names.push(name)
  }
  VENUE_DEPARTMENT_PRESETS.forEach(push)
  for (const source of sources) {
    for (const entry of source ?? []) {
      if (typeof entry === 'string') push(entry)
      else if (entry && typeof entry === 'object') push(entry.department ?? entry.name ?? '')
    }
  }
  return names
}

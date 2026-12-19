import { resolveUserFirstName } from './operationalSnapshotUtils'
import { getLocale, t } from '../i18n/i18n'

export function getProfileInitials(name) {
  const trimmed = `${name ?? ''}`.trim()
  if (!trimmed) return '?'

  const initials = trimmed
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  return initials || '?'
}

export function getBrandInitial(name) {
  const trimmed = `${name ?? ''}`.trim()
  if (!trimmed) return '?'
  return trimmed[0]?.toUpperCase() ?? '?'
}

// Greek vocative for the greeting («Καλησπέρα, Πλάτωνα»), only where the
// ending rule is safe. Anything unsure stays exactly as the person typed it.
const LATIN_GREEK_VOCATIVE = {
  platon: 'Πλάτωνα',
  nikos: 'Νίκο',
  giorgos: 'Γιώργο',
  yiorgos: 'Γιώργο',
  giannis: 'Γιάννη',
  yiannis: 'Γιάννη',
  dimitris: 'Δημήτρη',
  andreas: 'Ανδρέα',
  kostas: 'Κώστα',
  christos: 'Χρήστο',
  vasilis: 'Βασίλη',
  michalis: 'Μιχάλη',
  stelios: 'Στέλιο',
  maria: 'Μαρία',
  elena: 'Έλενα',
  katerina: 'Κατερίνα',
}

export function greekVocativeFirstName(firstName) {
  const name = `${firstName ?? ''}`.trim()
  if (!name) return name
  const latin = LATIN_GREEK_VOCATIVE[name.toLowerCase()]
  if (latin) return latin
  if (!/^[\u0370-\u03FF\u1F00-\u1FFF]+$/.test(name)) return name
  if (/ων$/u.test(name)) return `${name}α`
  if (/ης$/u.test(name)) return name.replace(/ης$/u, 'η')
  if (/ας$/u.test(name)) return name.replace(/ας$/u, 'α')
  if (/ος$/u.test(name)) return name.replace(/ος$/u, 'ο')
  return name
}

export function buildDashboardGreeting(timeGreeting, managerName) {
  const trimmedName = `${managerName ?? ''}`.trim()
  if (!trimmedName) return `${timeGreeting}.`
  const firstName = resolveUserFirstName(trimmedName)
  let formattedName = firstName
    ? `${firstName.charAt(0).toUpperCase()}${firstName.slice(1).toLowerCase()}`
    : trimmedName
  if (firstName && getLocale() === 'el') {
    formattedName = greekVocativeFirstName(formattedName)
  }
  return `${timeGreeting}, ${formattedName}.`
}

export function buildProfileChipDisplay(profile) {
  const managerName = `${profile?.managerName ?? ''}`.trim()
  const managerRole = `${profile?.managerRole ?? ''}`.trim()
  const logoUrl = `${profile?.logoUrl ?? ''}`.trim()

  if (!managerName) {
    return {
      initials: '?',
      name: t("Profile not set"),
      role: t("Set up in Workspace Settings"),
      logoUrl: '',
      isConfigured: false,
    }
  }

  return {
    initials: getProfileInitials(managerName),
    name: managerName,
    role: managerRole || t("No role set"),
    logoUrl,
    isConfigured: true,
  }
}

export function resolveDisplayBusinessName(profile, fallbackName = '') {
  const businessName = `${profile?.businessName ?? ''}`.trim()
  return businessName || `${fallbackName ?? ''}`.trim()
}

export function buildBrandDisplay(profile) {
  const businessName = `${profile?.businessName ?? ''}`.trim()
  const logoUrl = `${profile?.logoUrl ?? ''}`.trim()

  return {
    businessName,
    businessNameLabel: businessName || t("Workspace not set"),
    logoUrl,
    mark: logoUrl ? '' : (businessName ? getBrandInitial(businessName) : '?'),
  }
}

/**
 * Dashboard identity uses the business profile name, then the same workspace
 * record Stock uses for its id. An empty profile must not hide that name.
 *
 * @param {object} [profile]
 * @param {unknown} [workspaceName]
 */
export function resolveDashboardBrandDisplay(profile, workspaceName = '') {
  const businessName = resolveDisplayBusinessName(profile, workspaceName)
  return buildBrandDisplay({
    ...(profile ?? {}),
    businessName,
  })
}

const WORKSPACE_PROFILE_FIELDS = [
  'businessName',
  'managerName',
  'managerRole',
  'timezone',
  'currency',
  'logoUrl',
  'countryCode',
  'countryName',
  'city',
  'defaultPhoneCountryCode',
  'venuePhone',
  'venueAddress',
  'contactEmail',
  'venueLat',
  'venueLng',
  'reservationAutoCloseTime',
]

function normalizeProfileField(value) {
  return `${value ?? ''}`.trim()
}

export function normalizeLocationDisplayValue(value) {
  const trimmed = normalizeProfileField(value)
  if (!trimmed) return ''

  return trimmed
    .split(/\s+/)
    .map((word) => word.replace(
      /^(\p{L})(\p{L}*)/u,
      (_, first, rest) => first.toLocaleUpperCase(undefined) + rest.toLocaleLowerCase(undefined),
    ))
    .join(' ')
}

export function areWorkspaceProfilesEqual(left = {}, right = {}) {
  return WORKSPACE_PROFILE_FIELDS.every((field) => (
    normalizeProfileField(left?.[field]) === normalizeProfileField(right?.[field])
  ))
}

export function isWorkspaceProfileConfigured(profile = {}) {
  return Boolean(normalizeProfileField(profile.businessName))
}

const PLACEHOLDER_VENUE_NAMES = new Set([
  'workspace',
  'workspace not set',
  '—',
  '-',
])

function readableVenueName(value) {
  const name = normalizeProfileField(value)
  if (!name) return ''
  if (PLACEHOLDER_VENUE_NAMES.has(name.toLocaleLowerCase('en-US'))) return ''
  return name
}

export function buildWorkspaceIdentityLines({
  workspaceName = '',
  businessName = '',
} = {}) {
  const technicalName = readableVenueName(workspaceName)
  const displayBusinessName = readableVenueName(businessName)
  const primary = displayBusinessName || technicalName || 'Venue'
  const showTechnicalName = Boolean(
    technicalName
    && displayBusinessName
    && technicalName !== displayBusinessName,
  )

  return {
    primary,
    technicalName: showTechnicalName ? technicalName : '',
    hint: showTechnicalName
      ? t("Business name is shown across ONE. Update it in Business Profile.")
      : (!displayBusinessName && technicalName
        ? t("Set a business name in Business Profile.")
        : ''),
  }
}

export function shouldInitializeWorkspaceProfileDraft(previousActiveView, nextActiveView) {
  return nextActiveView === 'settings' && previousActiveView !== 'settings'
}

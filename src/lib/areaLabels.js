import { t } from '../i18n/i18n'

const AREA_KEYS = {
  all: 'All',
  bar: 'Bar',
  beverage: 'Beverage',
  'bar / beverage': 'Bar / Beverage',
  service: 'Service',
  kitchen: 'Kitchen',
  management: 'Management',
  terrace: 'Terrace',
  'main dining': 'Main Dining',
  private: 'Private',
  'private dining': 'Private Dining',
  dining: 'Dining',
  patio: 'Patio',
  rooftop: 'Rooftop',
  courtyard: 'Courtyard',
  balcony: 'Balcony',
  poolside: 'Poolside',
  beach: 'Beach',
  vip: 'VIP',
  lounge: 'Lounge',
  'vip lounge': 'VIP Lounge',
  garden: 'Garden',
  reception: 'Reception',
  host: 'Host',
  other: 'Other',
  general: 'General',
}

const CHOICE_KEYS = {
  active: 'Active',
  working: 'Working',
  evening: 'Evening',
  morning: 'Morning',
  night: 'Night',
  break: 'Break',
  leave: 'Leave',
  disabled: 'Disabled',
  'flexible / rotating': 'Flexible / Rotating',
  'day off': 'Day Off',
  scheduled: 'Scheduled',
  confirmed: 'Confirmed',
  completed: 'Completed',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

// Known system values (positions, shift/status choices) stored in Greek by
// an earlier save must read back in the app language, and the reverse.
// Typed names that are not known system words stay exactly as written.
const POSITION_KEYS = {
  waiter: 'Waiter',
  waitress: 'Waiter',
  'head waiter': 'Head Waiter',
  bartender: 'Bartender',
  'head bartender': 'Head Bartender',
  barback: 'Barback',
  runner: 'Runner',
  'food runner': 'Food Runner',
  host: 'Host',
  receptionist: 'Host',
  chef: 'Chef',
  cook: 'Cook',
  'head chef': 'Head Chef',
  'executive chef': 'Executive Chef',
  'sous chef': 'Sous Chef',
  'chef de partie': 'Chef de Partie',
  'commis chef': 'Commis Chef',
  dishwasher: 'Dishwasher',
  cleaner: 'Cleaner',
  housekeeper: 'Housekeeper',
  security: 'Security',
  cashier: 'Cashier',
  barista: 'Barista',
  sommelier: 'Sommelier',
  manager: 'Manager',
  'general manager': 'General Manager',
}

// Greek stored values, accent-insensitive, mapped to the canonical key.
const GREEK_ALIASES = {
  'υποδοχη': 'Host',
  'οικοδεσποτης': 'Host',
  'ρεσεψιονιστ': 'Host',
  'σερβιτορος': 'Waiter',
  'σερβιτορα': 'Waiter',
  'αρχισερβιτορος': 'Head Waiter',
  'μπαρμαν': 'Bartender',
  'αρχιμπαρμαν': 'Head Bartender',
  'runner φαγητου': 'Food Runner',
  'σεφ': 'Chef',
  'μαγειρας': 'Cook',
  'αρχισεφ': 'Head Chef',
  'σου σεφ': 'Sous Chef',
  'σεφ παρτι': 'Chef de Partie',
  'κομι σεφ': 'Commis Chef',
  'λαντζερης': 'Dishwasher',
  'καθαριστης': 'Cleaner',
  'καθαριστρια': 'Cleaner',
  'καμαριερα': 'Housekeeper',
  'ασφαλεια': 'Security',
  'ταμιας': 'Cashier',
  'μπαριστα': 'Barista',
  'υπευθυνος': 'Manager',
  'γενικος διευθυντης': 'General Manager',
  'ευελικτο / κυλιομενο': 'Flexible / Rotating',
  'ευελικτο': 'Flexible / Rotating',
  'κυλιομενο': 'Flexible / Rotating',
  'πρωι': 'Morning',
  'πρωινο': 'Morning',
  'απογευμα': 'Evening',
  'απογευματινο': 'Evening',
  'νυχτα': 'Night',
  'βραδινο': 'Night',
  'ρεπο': 'Day Off',
  'δουλευει': 'Working',
  'διαλειμμα': 'Break',
  'αδεια': 'Leave',
  'κουζινα': 'Kitchen',
  'σερβιρισμα': 'Service',
  'σερβις': 'Service',
  'μπαρ': 'Bar',
  'ποτα': 'Beverage',
  'μπαρ / ποτα': 'Bar / Beverage',
  'διοικηση': 'Management',
  'αλλο': 'Other',
  'προγραμματισμενο': 'Scheduled',
  'προγραμματισμενη': 'Scheduled',
  'επιβεβαιωμενο': 'Confirmed',
  'ολοκληρωμενο': 'Completed',
  'εκκρεμες': 'Pending',
  'εγκεκριμενο': 'Approved',
  'ακυρωμενο': 'Cancelled',
  'ενεργο': 'Active',
  'ανενεργο': 'Disabled',
}

function normalizeLabel(raw) {
  return `${raw ?? ''}`.trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function lookupKey(raw) {
  const normalized = normalizeLabel(raw)
  return AREA_KEYS[normalized] || CHOICE_KEYS[normalized]
    || POSITION_KEYS[normalized] || GREEK_ALIASES[normalized] || ''
}

/** Translate a known area, department, or status word. Unknown text stays as stored. */
export function translateKnownLabel(value) {
  const raw = `${value ?? ''}`.trim()
  if (!raw) return ''
  const key = lookupKey(raw)
  return key ? t(key) : raw
}

/** Translate "Bar / Beverage" style labels, leaving the stored separators in place. */
export function translatePlaceLabel(value) {
  const raw = `${value ?? ''}`.trim()
  if (!raw) return ''
  const whole = lookupKey(raw)
  if (whole) return t(whole)

  return raw.split(/(\s*\/\s*)/).map((part) => {
    if (!part || part.includes('/')) return part
    return translateKnownLabel(part.trim())
  }).join('')
}

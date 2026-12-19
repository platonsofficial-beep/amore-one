import { t } from '../i18n/i18n'
import { formatNextBookingLine, formatReservationPeakLine } from './reservationPeakUtils'

function asCount(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function buildTeamTodayCard(statusSummary = {}) {
  const card = statusSummary.teamTodayCard
  if (card?.primary) {
    return {
      id: 'team',
      icon: '👥',
      title: t("Team today"),
      primary: card.primary,
      secondary: card.secondary ?? '',
      tone: card.tone === 'live' ? 'live' : (card.tone ?? 'default'),
    }
  }
  const count = asCount(statusSummary.onShiftScheduledCount)
  const scheduled = asCount(statusSummary.scheduledStaff)
  const gaps = asCount(statusSummary.coverageGaps)
  if (statusSummary.scheduleState === 'unpublished') {
    return {
      id: 'team',
      icon: '👥',
      title: t("Team today"),
      primary: t("Schedule not published"),
      secondary: '',
      tone: 'warning',
    }
  }
  return {
    id: 'team',
    icon: '👥',
    title: t("Team today"),
    primary: count > 0 ? t('{{count}} on shift', { count }) : t("No one on shift now"),
    secondary: [
      scheduled > 0 ? t('{{count}} scheduled today', { count: scheduled }) : '',
      gaps > 0 ? t('{{count}} uncovered shift', { count: gaps }) : '',
    ].filter(Boolean).join(' · '),
    tone: gaps > 0 ? 'warning' : (count > 0 ? 'live' : 'muted'),
  }
}

function buildReservationsCard(statusSummary = {}) {
  const card = statusSummary.reservationsCard
  if (card?.primary) {
    return {
      id: 'reservations',
      icon: '🍽',
      title: t("Reservations"),
      primary: card.primary,
      secondary: card.secondary ?? '',
      lines: Array.isArray(card.lines) ? card.lines : [],
      tone: card.tone ?? 'default',
    }
  }
  const bookings = asCount(statusSummary.reservationBookings)
  const covers = asCount(statusSummary.reservationCovers)
  const nextTime = `${statusSummary.reservationNextTime ?? ''}`.trim()
  const lines = bookings > 0
    ? [
      nextTime ? formatNextBookingLine(nextTime) : t("No upcoming reservations"),
      statusSummary.reservationPeakLine || formatReservationPeakLine(statusSummary.reservationPeak ?? null),
    ].filter(Boolean)
    : []
  return {
    id: 'reservations',
    icon: '🍽',
    title: t("Reservations"),
    primary: [
      t('{{count}} booking', { count: bookings }),
      covers > 0 ? t('{{count}} guest', { count: covers }) : '',
    ].filter(Boolean).join(' · '),
    secondary: lines.join(' · '),
    lines,
    tone: 'default',
  }
}

function buildTasksCard(statusSummary = {}) {
  const card = statusSummary.tasksCard
  if (card?.primary) {
    return {
      id: 'tasks',
      icon: '✅',
      title: t("Tasks"),
      primary: card.primary,
      secondary: card.secondary ?? '',
      tone: card.tone ?? 'default',
    }
  }
  const open = asCount(statusSummary.tasksOpen)
  return {
    id: 'tasks',
    icon: '✅',
    title: t("Tasks"),
    primary: open > 0 ? t('{{count}} open task', { count: open }) : t("No open tasks today"),
    secondary: '',
    tone: open > 0 ? 'warning' : 'default',
  }
}

function buildStockCard(statusSummary = {}) {
  if (!`${statusSummary.stockSummaryLine ?? ''}`.trim() && statusSummary.stockOut == null && statusSummary.stockLow == null) {
    return null
  }
  const card = statusSummary.stockCard
  if (card?.primary) {
    return {
      id: 'stock',
      icon: '📦',
      title: t("Stock"),
      primary: card.primary,
      secondary: card.secondary ?? '',
      tone: card.tone === 'critical' ? 'alert' : (card.tone ?? 'default'),
    }
  }
  const out = asCount(statusSummary.stockOut)
  const low = asCount(statusSummary.stockLow)
  return {
    id: 'stock',
    icon: '📦',
    title: t("Stock"),
    primary: out > 0 ? t('{{count}} out', { count: out }) : t("Stock levels OK"),
    secondary: low > 0 ? t('{{count}} low', { count: low }) : '',
    tone: out > 0 ? 'alert' : 'default',
  }
}

export function buildTodayStatusCardsFromSummary(statusSummary = {}, { showStock = false } = {}) {
  const cards = [
    buildTeamTodayCard(statusSummary),
    buildReservationsCard(statusSummary),
    buildTasksCard(statusSummary),
  ]

  if (showStock) {
    const stockCard = buildStockCard(statusSummary)
    if (stockCard) cards.push(stockCard)
  }

  return cards
}

export function shouldShowAnnouncementPreviewToggle(message = '', maxPreviewLength = 120) {
  const normalized = `${message ?? ''}`.trim()
  if (!normalized) return false
  if (normalized.length > maxPreviewLength) return true
  return normalized.split('\n').length > 2
}

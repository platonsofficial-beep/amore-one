import { t, liveLabels } from '../i18n/i18n'
export const TODAY_ATTENTION_GROUP_ORDER = [
  'needs-action',
  'reservation-service',
  'schedule',
  'operations',
]

export const TODAY_ATTENTION_GROUP_META = liveLabels(() => ({
  'needs-action': {
    id: 'needs-action',
    icon: '🔴',
    title: t("Needs Action"),
    accent: 'critical',
  },
  'reservation-service': {
    id: 'reservation-service',
    icon: '🟠',
    title: t("Reservation Service"),
    accent: 'warning',
  },
  schedule: {
    id: 'schedule',
    icon: '🟡',
    title: t("Schedule"),
    accent: 'warning',
  },
  operations: {
    id: 'operations',
    icon: '🔵',
    title: t("Tasks"),
    accent: 'info',
  },
}))

export function resolveTodayAttentionGroupId(item) {
  const category = `${item?.category ?? ''}`.trim().toLowerCase()
  const key = `${item?.key ?? ''}`

  if (category === 'reservation' || key.startsWith('reservation:')) {
    return 'reservation-service'
  }

  if (category === 'schedule' || key === 'schedule-issues') {
    return 'schedule'
  }

  if (
    category === 'stock'
    || category === 'announcement'
    || key.startsWith('stock:')
    || key.startsWith('stock-module:')
    || key.startsWith('orders:')
  ) {
    return 'needs-action'
  }

  if (category === 'task' || key.startsWith('task:') || key.startsWith('task-due:')) {
    if (key.startsWith('task:') && `${item?.priority ?? ''}` === 'urgent') {
      return 'needs-action'
    }
    return 'operations'
  }

  return 'needs-action'
}

export function groupTodayAttentionItems(items = []) {
  const buckets = Object.fromEntries(
    TODAY_ATTENTION_GROUP_ORDER.map((groupId) => [groupId, []]),
  )

  ;(items ?? []).forEach((item) => {
    const groupId = resolveTodayAttentionGroupId(item)
    buckets[groupId].push(item)
  })

  return TODAY_ATTENTION_GROUP_ORDER
    .map((groupId) => ({
      ...TODAY_ATTENTION_GROUP_META[groupId],
      items: buckets[groupId],
    }))
    .filter((group) => group.items.length > 0)
}

export function getTodayAttentionRowBadge(item) {
  // Severity, not everything urgent: critical rows say so, urgent rows
  // say "Urgent", the rest stay quiet.
  if (`${item?.tone ?? ''}` === 'critical') return t('Critical')
  if (`${item?.priority ?? ''}` === 'urgent') return t('Urgent')
  return ''
}

/**
 * The Attention header: how many TOPICS need the manager («3 θέματα»),
 * not the sum of unlike units (tasks + products + issues).
 */
export function countAttentionTopics(items = []) {
  return (items ?? []).length
}

export function formatAttentionTopicsLabel(items = []) {
  const count = countAttentionTopics(items)
  return count > 0 ? t('{{count}} topic', { count }) : ''
}

/**
 * The Attention header number: how many underlying things need
 * attention, i.e. the sum of each row's count ("4 schedule issues" is
 * 4, not 1 row). Rows without a count represent one thing.
 */
export function sumAttentionItemCounts(items = []) {
  return (items ?? []).reduce((sum, item) => {
    const count = Number(item?.count)
    return sum + (Number.isFinite(count) && count > 0 ? count : 1)
  }, 0)
}

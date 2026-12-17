import { t } from '../i18n/i18n'
export function formatTodayAnnouncementsCollapsedSummary(announcements = []) {
  const items = announcements ?? []
  if (items.length === 0) return t("No announcements")

  const unreadCount = items.filter((announcement) => !announcement?.isRead).length
  if (unreadCount > 0) return t('{{count}} unread announcement', { count: unreadCount })

  return t('{{count}} announcement', { count: items.length })
}

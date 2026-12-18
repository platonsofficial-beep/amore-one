import { liveLabels, t, uiLocale } from '../i18n/i18n'
import { translateKnownLabel } from './areaLabels'
export const NOTIFICATION_NOT_NOW_MS = 7 * 24 * 60 * 60 * 1000

export const QUIET_HOUR_DEFAULTS = {
  pushEnabled: true,
  quietEnabled: true,
  quietStart: '23:00',
  quietEnd: '08:00',
  timezone: 'Europe/Nicosia',
}

export const NOTIFICATION_GROUPS = liveLabels(() => ([
  {
    id: 'clockin',
    label: t('Clock-in reminders'),
    detail: t('A nudge if you have not clocked in.'),
    icon: '⏰',
    types: ['clockin_reminder_10', 'clockin_reminder_20'],
    managerOnly: false,
  },
  {
    id: 'hours_review',
    label: t('Hours to review'),
    detail: t('When clocked hours are waiting for approval.'),
    icon: '◷',
    types: ['hours_review_unscheduled', 'hours_review_digest'],
    managerOnly: true,
  },
  {
    id: 'timeclock_request',
    label: t('Time clock requests'),
    detail: t('When someone asks to fix a clock-in or clock-out.'),
    icon: '📋',
    types: ['timeclock_request'],
    managerOnly: true,
  },
  {
    id: 'late_team',
    label: t('Late team members'),
    detail: t('When someone is still not clocked in 20 minutes after the shift starts.'),
    icon: '⏱️',
    types: ['clockin_reminder_20_manager'],
    managerOnly: true,
  },
  {
    id: 'schedule',
    label: t('Schedule published'),
    detail: t('When a new week goes out.'),
    icon: '📅',
    types: ['schedule_published'],
    managerOnly: false,
  },
  {
    id: 'announcements',
    label: t('Announcements'),
    detail: t('When a new announcement is posted for you.'),
    icon: '📣',
    types: ['announcement'],
    managerOnly: false,
  },
  {
    id: 'tasks',
    label: t('Tasks'),
    detail: t('When a task is assigned to you or added for your department.'),
    icon: '✓',
    types: ['task_assigned', 'task_new'],
    managerOnly: false,
  },
  {
    id: 'checklists',
    label: t('Checklists'),
    detail: t('When a checklist starts for today.'),
    icon: '☑️',
    types: ['checklist_started'],
    managerOnly: false,
  },
  {
    id: 'chat_message',
    label: t('Team & group chats'),
    detail: t('Messages in Team and group channels.'),
    icon: '💬',
    types: ['chat_message'],
    managerOnly: false,
  },
  {
    id: 'chat_direct',
    label: t('Direct messages'),
    detail: t('Private messages sent to you.'),
    icon: '✉️',
    types: ['chat_direct'],
    managerOnly: false,
  },
]))

const VIEW_BY_TYPE = {
  clockin_reminder_10: 'clock',
  clockin_reminder_20: 'clock',
  clockin_reminder_20_manager: 'attendance',
  timeclock_request: 'attendance',
  hours_review_unscheduled: 'attendance',
  hours_review_digest: 'attendance',
  schedule_published: 'schedule',
  task_assigned: 'tasks',
  task_new: 'tasks',
  announcement: 'announcement',
  checklist_started: 'checklist',
  chat_message: 'chat',
  chat_direct: 'chat',
}

const KNOWN_VIEWS = new Set(['clock', 'attendance', 'schedule', 'tasks', 'home', 'chat', 'announcement', 'checklist'])

function storageKey(prefix, userId) {
  return `${prefix}.${userId}`
}

export function urlBase64ToUint8Array(base64String) {
  const normalized = `${base64String ?? ''}`.trim()
  if (!normalized) return new Uint8Array()
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4)
  const base64 = (normalized + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const output = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index)
  }
  return output
}

export function normalizeClockTime(value) {
  const match = `${value ?? ''}`.trim().match(/^(\d{2}):(\d{2})/)
  return match ? `${match[1]}:${match[2]}` : ''
}

export function readQuietHours(rows) {
  const master = (rows ?? []).find((row) => row?.type === 'all')
  return {
    pushEnabled: master ? master.push_enabled !== false : QUIET_HOUR_DEFAULTS.pushEnabled,
    quietEnabled: master ? master.quiet_enabled !== false : QUIET_HOUR_DEFAULTS.quietEnabled,
    quietStart: normalizeClockTime(master?.quiet_start) || QUIET_HOUR_DEFAULTS.quietStart,
    quietEnd: normalizeClockTime(master?.quiet_end) || QUIET_HOUR_DEFAULTS.quietEnd,
    timezone: `${master?.timezone ?? ''}`.trim() || QUIET_HOUR_DEFAULTS.timezone,
  }
}

export function isGroupPushEnabled(rows, types) {
  return (types ?? []).every((type) => {
    const row = (rows ?? []).find((entry) => entry?.type === type)
    if (!row) return true
    return row.push_enabled !== false
  })
}

export function visibleNotificationGroups(canManageAttendance) {
  return NOTIFICATION_GROUPS.filter((group) => !group.managerOnly || canManageAttendance)
}

export function readReminderDismissState(storage, userId, now = Date.now()) {
  if (!storage || !userId) return { dismissedForever: false, snoozed: false }
  const dismissedForever = storage.getItem(storageKey('one.notifications.dismissed', userId)) === '1'
  const raw = Number(storage.getItem(storageKey('one.notifications.notNowAt', userId)))
  const snoozed = Number.isFinite(raw) && raw > 0 && (now - raw) < NOTIFICATION_NOT_NOW_MS
  return { dismissedForever, snoozed }
}

export function rememberReminderNotNow(storage, userId, now = Date.now()) {
  if (!storage || !userId) return
  storage.setItem(storageKey('one.notifications.notNowAt', userId), String(now))
}

export function dismissReminderForever(storage, userId) {
  if (!storage || !userId) return
  storage.setItem(storageKey('one.notifications.dismissed', userId), '1')
}

export function shouldShowShiftReminderOffer({
  signedIn = false,
  alreadySubscribed = false,
  permission = 'default',
  dismissedForever = false,
  snoozed = false,
  iosGuide = false,
}) {
  if (!signedIn || alreadySubscribed || dismissedForever || snoozed) return false
  if (iosGuide) return true
  if (permission === 'denied' || permission === 'unsupported') return false
  return true
}

export function shouldShowIosHomeScreenGuide({ isIos = false, isStandalone = false } = {}) {
  return Boolean(isIos) && !isStandalone
}

export function notificationIcon(type) {
  if (type === 'schedule_published') return '📅'
  if (type === 'task_assigned' || type === 'task_new') return '✓'
  if (type === 'announcement') return '📣'
  if (type === 'checklist_started') return '☑️'
  if (type === 'timeclock_request') return '📋'
  if (type === 'clockin_reminder_20_manager') return '⏱️'
  return '⏰'
}

export function formatNotificationTimeAgo(iso, now = Date.now()) {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return ''
  const seconds = Math.max(0, Math.round((now - then) / 1000))
  if (seconds < 60) return t("Just now")
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('{{count}} min ago', { count: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return t('{{count}} hr ago', { count: hours })
  const days = Math.round(hours / 24)
  return t('{{count}} days ago', { count: days })
}

export function deviceLabelFromAgent(userAgent = '', deviceLabel = '') {
  const named = `${deviceLabel ?? ''}`.trim()
  if (named) return named
  const agent = `${userAgent ?? ''}`
  if (/iPhone|iPad|iPod/i.test(agent)) return 'iPhone'
  if (/Android/i.test(agent)) return 'Android'
  if (/Mac/i.test(agent)) return 'Mac'
  if (/Windows/i.test(agent)) return 'Windows'
  return 'Browser'
}

export function resolveNotificationTarget(row) {
  const data = row?.data && typeof row.data === 'object' ? row.data : {}
  const requested = `${data.view || row?.view || VIEW_BY_TYPE[row?.type] || 'home'}`.trim()
  return {
    view: KNOWN_VIEWS.has(requested) ? requested : 'home',
    weekStartDate: `${data.week_start_date ?? ''}`.trim(),
    taskId: `${data.task_id ?? ''}`.trim(),
    announcementId: `${data.announcement_id ?? ''}`.trim(),
    runId: `${data.run_id ?? ''}`.trim(),
    templateId: `${data.template_id ?? ''}`.trim(),
    conversationId: `${data.conversation_id ?? row?.conversation_id ?? ''}`.trim(),
    messageId: `${data.message_id ?? row?.message_id ?? ''}`.trim(),
    notificationId: `${row?.id ?? ''}`.trim(),
    tab: `${data.tab ?? ''}`.trim(),
  }
}

export function planNotificationOpen(target, { useMobileExperience = false, isManagerMobile = false } = {}) {
  const view = target?.view || 'home'
  const weekStartDate = `${target?.weekStartDate ?? ''}`.trim()
  const taskId = `${target?.taskId ?? ''}`.trim()

  if (view === 'chat') {
    return {
      action: 'chat',
      conversationId: `${target?.conversationId ?? ''}`.trim(),
    }
  }

  if (view === 'clock') {
    if (useMobileExperience && !isManagerMobile) return { action: 'staff-clock' }
    if (useMobileExperience && isManagerMobile) return { action: 'manager-home' }
    return { action: 'today' }
  }

  if (view === 'attendance') return { action: 'attendance', tab: `${target?.tab ?? ''}`.trim() }

  if (view === 'schedule') {
    return {
      action: useMobileExperience && !isManagerMobile ? 'staff-schedule' : 'workspace-schedule',
      weekStartDate,
    }
  }

  if (view === 'tasks') {
    if (useMobileExperience && !isManagerMobile) return { action: 'staff-tasks', taskId }
    if (useMobileExperience && isManagerMobile) return { action: 'manager-tasks', taskId }
    return { action: 'workspace-tasks', taskId }
  }

  if (view === 'announcement') {
    const announcementId = `${target?.announcementId ?? ''}`.trim()
    if (useMobileExperience && isManagerMobile) return { action: 'manager-home', announcementId }
    if (useMobileExperience) return { action: 'staff-home', announcementId }
    return { action: 'operations-dashboard', announcementId }
  }

  if (view === 'checklist') {
    const templateId = `${target?.templateId ?? ''}`.trim()
    const runId = `${target?.runId ?? ''}`.trim()
    if (useMobileExperience && !isManagerMobile) return { action: 'staff-tasks', taskId: '' }
    if (useMobileExperience && isManagerMobile) return { action: 'manager-checklist', templateId, runId }
    return { action: 'workspace-checklist', templateId, runId }
  }

  if (useMobileExperience && isManagerMobile) return { action: 'manager-home' }
  if (useMobileExperience) return { action: 'staff-home' }
  return { action: 'today' }
}

export function buildNotificationOpenUrl(url, notificationId) {
  const base = `${url || '/'}`.trim() || '/'
  if (!notificationId) return base
  try {
    const parsed = new URL(base, 'https://one.local')
    parsed.searchParams.set('notif', notificationId)
    if (/^https?:/i.test(base)) return parsed.toString()
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    const joiner = base.includes('?') ? '&' : '?'
    return `${base}${joiner}notif=${encodeURIComponent(notificationId)}`
  }
}

export function readNotifIdFromSearch(search = '') {
  const params = new URLSearchParams(`${search ?? ''}`.replace(/^\?/, ''))
  return `${params.get('notif') ?? ''}`.trim()
}

export function pushSetupMessage(error) {
  const text = `${error?.message ?? ''}`.toLowerCase()
  if (!text) return t("Unable to turn on reminders right now.")
  if (text.includes('not configured') || text.includes('vapid')) {
    return t("Reminders are not ready on this app yet. You can still see them in the bell.")
  }
  if (text.includes('service worker') || text.includes('not supported') || text.includes('not active')) {
    return t("Turn reminders on from the installed ONE app. The bell still works here.")
  }
  return error.message
}

export function deniedNotificationHelp() {
  return t('Notifications are blocked in your phone settings. On iPhone, open Settings, then Notifications, then ONE, and allow them. On Android or a computer, allow notifications for this site in the browser settings.')
}

/**
 * Notification title/body are stored as English text by the database.
 * Known app templates are re-worded in the app language at render time;
 * anything a person typed (announcement/task titles, names) stays as written.
 */
const NOTIFICATION_TITLE_KEYS = {
  'New Time clock request': 'New Time clock request',
  'Time clock request': 'Time clock request',
  'Hours to review': 'Hours to review',
  'Urgent announcement': 'Urgent announcement',
  'New announcement': 'New announcement',
  'New task': 'New task',
  'New task for you': 'New task for you',
  'Online reservation': 'Online reservation',
  'Schedule published': 'Schedule published',
}

export function localizeNotificationText(item) {
  const title = `${item?.title ?? ''}`.trim()
  const body = `${item?.body ?? ''}`.trim()
  let localizedTitle = title
  let localizedBody = body

  const clockIn = /^(.+) hasn't clocked in$/.exec(title)
  if (clockIn) {
    localizedTitle = t("{{name}} hasn't clocked in", { name: clockIn[1] })
  } else if (NOTIFICATION_TITLE_KEYS[title]) {
    localizedTitle = t(NOTIFICATION_TITLE_KEYS[title])
  } else {
    const checklist = /^Checklist: (.+)$/.exec(title)
    const newTaskDept = /^New task for (.+)$/.exec(title)
    if (checklist) localizedTitle = t('Checklist: {{name}}', { name: checklist[1] })
    else if (newTaskDept) localizedTitle = t('New task for {{name}}', { name: translateKnownLabel(newTaskDept[1]) })
  }

  const shiftStarted = /^Shift started at (\d{1,2}:\d{2}), (\d+) min ago\.?$/.exec(body)
  const dueAt = /^(.+) · due (\d{1,2}:\d{2})$/.exec(body)
  const checklistBody = /^For today · (\d+) steps?$/.exec(body)
  const hoursUnscheduled = /^(.+) worked (\d{1,2}:\d{2})–(\d{1,2}:\d{2}) without a scheduled shift\. Tap to accept or decline\.$/.exec(body)
  const hoursDigest = /^(\d+) entries for (\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \((\d+) unscheduled\)$/.exec(body)
  if (body === 'Announcement') {
    localizedBody = t('Announcement')
  } else if (hoursUnscheduled) {
    localizedBody = t('{{name}} worked {{from}}–{{to}} without a scheduled shift. Tap to accept or decline.', {
      name: hoursUnscheduled[1] === 'A team member' ? t('A team member') : hoursUnscheduled[1],
      from: hoursUnscheduled[2],
      to: hoursUnscheduled[3],
    })
  } else if (hoursDigest) {
    const monthIndex = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(hoursDigest[3])
    const dayLabel = new Date(Date.UTC(2024, monthIndex, Number(hoursDigest[2])))
      .toLocaleDateString(uiLocale('en-GB'), { day: 'numeric', month: 'short', timeZone: 'UTC' })
    localizedBody = t('{{count}} entries for {{day}} ({{unscheduled}} unscheduled)', {
      count: Number(hoursDigest[1]),
      day: dayLabel,
      unscheduled: Number(hoursDigest[4]),
    })
  } else if (shiftStarted) {
    localizedBody = t('Shift started at {{time}}, {{count}} min ago.', {
      time: shiftStarted[1],
      count: Number(shiftStarted[2]),
    })
  } else if (dueAt) {
    localizedBody = t('{{title}} · due {{time}}', { title: dueAt[1], time: dueAt[2] })
  } else if (checklistBody) {
    localizedBody = t('For today · {{count}} step', { count: Number(checklistBody[1]) })
  }

  return { title: localizedTitle, body: localizedBody }
}

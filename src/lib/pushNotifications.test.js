import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '../i18n/i18n'
import {
  notificationIcon,
  buildNotificationOpenUrl,
  deviceLabelFromAgent,
  formatNotificationTimeAgo,
  isGroupPushEnabled,
  localizeNotificationText,
  NOTIFICATION_NOT_NOW_MS,
  planNotificationOpen,
  readNotifIdFromSearch,
  readQuietHours,
  readReminderDismissState,
  rememberReminderNotNow,
  resolveNotificationTarget,
  shouldShowIosHomeScreenGuide,
  shouldShowShiftReminderOffer,
  urlBase64ToUint8Array,
  visibleNotificationGroups,
} from './pushNotifications'

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
  }
}

describe('push notification helpers', () => {
  afterEach(() => setLocale('en'))
  it('converts a base64url VAPID key into bytes', () => {
    const bytes = urlBase64ToUint8Array('AQIDBA')
    expect(Array.from(bytes)).toEqual([1, 2, 3, 4])
  })

  it('treats a missing preference row as on, and reads quiet hours only from type all', () => {
    expect(readQuietHours([])).toMatchObject({
      pushEnabled: true,
      quietEnabled: true,
      quietStart: '23:00',
      quietEnd: '08:00',
      timezone: 'Europe/Nicosia',
    })
    expect(readQuietHours([
      { type: 'all', push_enabled: false, quiet_enabled: true, quiet_start: '22:15:00', quiet_end: '07:00:00', timezone: 'Asia/Nicosia' },
      { type: 'task_assigned', quiet_start: '01:00' },
    ])).toMatchObject({
      pushEnabled: false,
      quietStart: '22:15',
      quietEnd: '07:00',
      timezone: 'Asia/Nicosia',
    })
  })

  it('groups clock-in reminders and hides manager types from staff', () => {
    const rows = [{ type: 'clockin_reminder_10', push_enabled: false }]
    const clockin = visibleNotificationGroups(false).find((group) => group.id === 'clockin')
    expect(clockin.types).toEqual(['clockin_reminder_10', 'clockin_reminder_20'])
    expect(isGroupPushEnabled(rows, clockin.types)).toBe(false)
    expect(isGroupPushEnabled([], clockin.types)).toBe(true)
    expect(visibleNotificationGroups(false).map((group) => group.id)).toEqual([
      'clockin',
      'schedule',
      'announcements',
      'tasks',
      'checklists',
      'chat_message',
      'chat_direct',
    ])
    expect(visibleNotificationGroups(true).map((group) => group.id)).toContain('timeclock_request')
    expect(visibleNotificationGroups(true).map((group) => group.id)).toContain('late_team')
  })

  it('remembers Not now for 7 days and can dismiss the card for good', () => {
    const storage = memoryStorage()
    const now = Date.parse('2026-10-27T10:00:00Z')
    rememberReminderNotNow(storage, 'user-1', now)
    expect(readReminderDismissState(storage, 'user-1', now + NOTIFICATION_NOT_NOW_MS - 1000).snoozed).toBe(true)
    expect(readReminderDismissState(storage, 'user-1', now + NOTIFICATION_NOT_NOW_MS + 1000).snoozed).toBe(false)
    expect(readReminderDismissState(storage, 'user-2', now).snoozed).toBe(false)
    storage.setItem('one.notifications.dismissed.user-1', '1')
    expect(readReminderDismissState(storage, 'user-1', now).dismissedForever).toBe(true)
  })

  it('offers the card only before permission, and the iPhone guide when the app is not installed', () => {
    expect(shouldShowShiftReminderOffer({ signedIn: true, permission: 'default' })).toBe(true)
    expect(shouldShowShiftReminderOffer({ signedIn: true, permission: 'denied' })).toBe(false)
    expect(shouldShowShiftReminderOffer({ signedIn: true, alreadySubscribed: true })).toBe(false)
    expect(shouldShowShiftReminderOffer({ signedIn: true, snoozed: true })).toBe(false)
    expect(shouldShowShiftReminderOffer({
      signedIn: true,
      permission: 'unsupported',
      iosGuide: true,
    })).toBe(true)
    expect(shouldShowIosHomeScreenGuide({ isIos: true, isStandalone: false })).toBe(true)
    expect(shouldShowIosHomeScreenGuide({ isIos: true, isStandalone: true })).toBe(false)
    expect(shouldShowIosHomeScreenGuide({ isIos: false, isStandalone: false })).toBe(false)
  })

  it('maps payload views, including attendance to the manager time clock plan', () => {
    expect(resolveNotificationTarget({
      id: 'n1',
      type: 'clockin_reminder_10',
      data: { view: 'clock', shift_id: 's1' },
    })).toMatchObject({ view: 'clock', notificationId: 'n1' })

    expect(resolveNotificationTarget({
      type: 'schedule_published',
      data: { view: 'schedule', week_start_date: '2026-10-26' },
    })).toMatchObject({ view: 'schedule', weekStartDate: '2026-10-26' })

    expect(resolveNotificationTarget({
      type: 'task_assigned',
      data: { view: 'tasks', task_id: 'task-1' },
    }).taskId).toBe('task-1')

    expect(resolveNotificationTarget({ type: 'timeclock_request', data: { view: 'attendance' } }).view).toBe('attendance')
    expect(resolveNotificationTarget({ type: 'clockin_reminder_20' }).view).toBe('clock')
    expect(resolveNotificationTarget({ type: 'clockin_reminder_20_manager' }).view).toBe('attendance')

    expect(planNotificationOpen({ view: 'attendance', tab: 'hours' }, { useMobileExperience: true, isManagerMobile: true })).toMatchObject({
      action: 'attendance',
      tab: 'hours',
    })
    expect(visibleNotificationGroups(true).map((group) => group.id)).toContain('hours_review')
    expect(visibleNotificationGroups(false).map((group) => group.id)).not.toContain('hours_review')
    expect(planNotificationOpen({ view: 'clock' }, { useMobileExperience: true, isManagerMobile: false }).action).toBe('staff-clock')
    expect(planNotificationOpen({ view: 'clock' }, { useMobileExperience: false }).action).toBe('today')
    expect(planNotificationOpen({ view: 'schedule', weekStartDate: '2026-10-26' }, { useMobileExperience: true, isManagerMobile: true })).toMatchObject({
      action: 'workspace-schedule',
      weekStartDate: '2026-10-26',
    })
    expect(planNotificationOpen({ view: 'tasks', taskId: 'task-1' }, { useMobileExperience: true, isManagerMobile: false }).action).toBe('staff-tasks')
    expect(planNotificationOpen({ view: 'home' }, { useMobileExperience: true, isManagerMobile: true }).action).toBe('manager-home')
    expect(resolveNotificationTarget({
      type: 'chat_direct',
      data: { view: 'chat', conversation_id: 'conv-1', message_id: 'msg-1' },
    })).toMatchObject({ view: 'chat', conversationId: 'conv-1', messageId: 'msg-1' })
    expect(planNotificationOpen({ view: 'chat', conversationId: 'conv-1' }).action).toBe('chat')
    expect(visibleNotificationGroups(false).find((group) => group.id === 'chat_message').label).toBe('Team & group chats')
    expect(visibleNotificationGroups(false).find((group) => group.id === 'chat_direct').label).toBe('Direct messages')
  })

  it('routes the Operations notification types', () => {
    expect(resolveNotificationTarget({ type: 'announcement', data: { view: 'announcement', announcement_id: 'a1' } }))
      .toMatchObject({ view: 'announcement', announcementId: 'a1' })
    expect(resolveNotificationTarget({ type: 'task_new', data: { task_id: 't1' } })).toMatchObject({ view: 'tasks', taskId: 't1' })
    expect(resolveNotificationTarget({ type: 'checklist_started', data: { view: 'checklist', run_id: 'r1', template_id: 'tp1' } }))
      .toMatchObject({ view: 'checklist', runId: 'r1', templateId: 'tp1' })
    expect(resolveNotificationTarget({ type: 'checklist_started' }).view).toBe('checklist')

    expect(planNotificationOpen({ view: 'announcement' }, { useMobileExperience: false }).action).toBe('operations-dashboard')
    expect(planNotificationOpen({ view: 'announcement' }, { useMobileExperience: true, isManagerMobile: true }).action).toBe('manager-home')
    expect(planNotificationOpen({ view: 'announcement' }, { useMobileExperience: true, isManagerMobile: false }).action).toBe('staff-home')
    expect(planNotificationOpen({ view: 'checklist', templateId: 'tp1' }, { useMobileExperience: false }))
      .toMatchObject({ action: 'workspace-checklist', templateId: 'tp1' })
    expect(planNotificationOpen({ view: 'checklist', templateId: 'tp1' }, { useMobileExperience: true, isManagerMobile: true }))
      .toMatchObject({ action: 'manager-checklist', templateId: 'tp1' })
    expect(planNotificationOpen({ view: 'checklist' }, { useMobileExperience: true, isManagerMobile: false }).action).toBe('staff-tasks')
  })

  it('lists the Operations types in notification settings', () => {
    const groups = visibleNotificationGroups(false)
    expect(groups.find((group) => group.id === 'announcements')).toMatchObject({ label: 'Announcements', types: ['announcement'] })
    expect(groups.find((group) => group.id === 'tasks')).toMatchObject({ label: 'Tasks', types: ['task_assigned', 'task_new'] })
    expect(groups.find((group) => group.id === 'checklists')).toMatchObject({ label: 'Checklists', types: ['checklist_started'] })
    expect(notificationIcon('announcement')).toBe('📣')
    expect(notificationIcon('task_new')).toBe('✓')
  })

  it('localizes known stored notification templates and preserves typed content', () => {
    expect(localizeNotificationText({
      title: "Maria hasn't clocked in",
      body: 'Shift started at 18:00, 20 min ago.',
    })).toEqual({
      title: "Maria hasn't clocked in",
      body: 'Shift started at 18:00, 20 min ago.',
    })
    expect(localizeNotificationText({ title: 'New Time clock request', body: 'Please check my hours' }))
      .toEqual({ title: 'New Time clock request', body: 'Please check my hours' })
    expect(localizeNotificationText({ title: 'Checklist: Opening', body: 'For today · 3 steps' }))
      .toEqual({ title: 'Checklist: Opening', body: 'For today · 3 steps' })
  })

  it('localizes stored English bodies into Greek and keeps typed titles', () => {
    setLocale('el')
    expect(localizeNotificationText({ title: 'New announcement', body: 'Announcement' }))
      .toEqual({ title: 'Νέα ανακοίνωση', body: 'Ανακοίνωση' })
    expect(localizeNotificationText({ title: 'New task for Kitchen', body: 'Prep · due 17:00' }))
      .toEqual({ title: 'Νέα εργασία για Κουζίνα', body: 'Prep · έως 17:00' })
    expect(localizeNotificationText({
      title: 'Hours to review',
      body: 'Maria worked 18:00–02:00 without a scheduled shift. Tap to accept or decline.',
    }).body).toContain('χωρίς προγραμματισμένη βάρδια')
    const digest = localizeNotificationText({
      title: 'Hours to review',
      body: '3 entries for 18 Dec (1 unscheduled)',
    })
    expect(digest.body).toContain('3 εγγραφές')
    expect(digest.body).not.toContain('Dec')
    expect(localizeNotificationText({ title: 'Checklist: Opening', body: 'For today · 1 step' }).body)
      .toBe('Για σήμερα · 1 βήμα')
  })

  it('localizes every live stored template into Greek', () => {
    setLocale('el')
    const cases = [
      [{ type: 'attendance_unscheduled_clock_out', title: 'Unscheduled clock-out', body: 'Maria clocked out at 23:10 (not on the schedule).' },
        { title: 'Λήξη βάρδιας εκτός προγράμματος', body: 'Ο/Η Maria έκανε λήξη βάρδιας στις 23:10 (δεν ήταν στο πρόγραμμα).' }],
      [{ type: 'attendance_exception', title: 'Attendance needs review', body: 'Maria: missed clock out' },
        { title: 'Παρουσία για έλεγχο', body: 'Maria: Ξέχασε λήξη βάρδιας' }],
      [{ type: 'announcement', title: 'Announcement', body: 'New announcement' },
        { title: 'Ανακοίνωση', body: 'Νέα ανακοίνωση' }],
      [{ type: 'chat_message', title: 'New message', body: 'Γεια σας' },
        { title: 'Νέο μήνυμα', body: 'Γεια σας' }],
      [{ type: 'checklist_assigned', title: 'Checklist: Opening', body: 'You have checklist steps to complete.' },
        { title: 'Λίστα ελέγχου: Opening', body: 'Έχεις βήματα λίστας ελέγχου να ολοκληρώσεις.' }],
      [{ type: 'schedule_published', title: 'Schedule published', body: 'The rota for 21 Dec – 27 Dec is published.' },
        { title: 'Το πρόγραμμα δημοσιεύτηκε', body: 'Το πρόγραμμα 21 Δεκ – 27 Δεκ δημοσιεύτηκε.' }],
      [{ type: 'task_assigned', title: 'Prep the bar', body: 'Due 20 Dec 17:00' },
        { title: 'Prep the bar', body: 'Έως 20 Δεκ 17:00' }],
      [{ type: 'task_assigned', title: 'Task assigned', body: 'New task assigned to you.' },
        { title: 'Σου ανατέθηκε εργασία', body: 'Σου ανατέθηκε νέα εργασία.' }],
      [{ type: 'clockin_reminder_20', title: 'Shift starting soon', body: 'Your shift starts at 18:00. Tap to clock in.' },
        { title: 'Η βάρδιά σου ξεκινάει σύντομα', body: 'Η βάρδιά σου ξεκινάει στις 18:00. Πάτα για έναρξη βάρδιας.' }],
      [{ type: 'clockin_reminder_20_manager', title: 'Shift starting soon', body: 'Maria starts at 18:00 and has not clocked in yet.' },
        { title: 'Βάρδια ξεκινάει σύντομα', body: 'Ο/Η Maria ξεκινάει στις 18:00 και δεν έχει κάνει ακόμα έναρξη βάρδιας.' }],
      [{ type: 'clockin_reminder_10', title: 'Shift starting in 10 minutes', body: 'Your shift starts at 18:00. Tap to clock in.' },
        { title: 'Η βάρδιά σου ξεκινάει σε 10 λεπτά', body: 'Η βάρδιά σου ξεκινάει στις 18:00. Πάτα για έναρξη βάρδιας.' }],
      [{ type: 'hours_review_digest', title: 'Hours to review', body: '3 attendance items from yesterday need review.' },
        { title: 'Ώρες για έλεγχο', body: '3 εγγραφές παρουσίας από χθες θέλουν έλεγχο.' }],
      [{ type: 'hours_review_digest', title: 'Hours to review', body: '1 attendance item from yesterday need review.' },
        { title: 'Ώρες για έλεγχο', body: '1 εγγραφή παρουσίας από χθες θέλει έλεγχο.' }],
      [{ type: 'reservation_created', title: 'New reservation request', body: 'Nikos Papas · 4 guests · 20 Dec 19:30' },
        { title: 'Νέο αίτημα κράτησης', body: 'Nikos Papas · 4 άτομα · 20 Δεκ 19:30' }],
      [{ type: 'reservation_created', title: 'New reservation confirmed', body: 'Nikos Papas · 1 guests · 20 Dec 19:30' },
        { title: 'Νέα κράτηση επιβεβαιώθηκε', body: 'Nikos Papas · 1 άτομο · 20 Δεκ 19:30' }],
    ]
    for (const [item, expected] of cases) {
      expect(localizeNotificationText(item)).toEqual(expected)
    }
  })

  it('localizes stored Greek templates back into English', () => {
    setLocale('en')
    const cases = [
      [{ type: 'schedule_published', title: 'Το πρόγραμμα δημοσιεύτηκε', body: 'Το πρόγραμμα 21 Δεκ – 27 Δεκ δημοσιεύτηκε.' },
        { title: 'Schedule published', body: 'The rota for 21 Dec – 27 Dec is published.' }],
      [{ type: 'task_assigned', title: 'Prep the bar', body: 'Έως 20 Δεκ 17:00' },
        { title: 'Prep the bar', body: 'Due 20 Dec 17:00' }],
      [{ type: 'clockin_reminder_20_manager', title: 'Βάρδια ξεκινάει σύντομα', body: 'Maria ξεκινάει στις 18:00 και δεν έχει κάνει ακόμα έναρξη βάρδιας.' },
        { title: 'A shift is starting soon', body: 'Maria starts at 18:00 and has not clocked in yet.' }],
      [{ type: 'attendance_exception', title: 'Παρουσία για έλεγχο', body: 'Maria: Ξέχασε λήξη βάρδιας' },
        { title: 'Attendance needs review', body: 'Maria: Missed clock out' }],
      [{ type: 'reservation_created', title: 'Νέο αίτημα κράτησης', body: 'Nikos Papas · 4 άτομα · 20 Δεκ 19:30' },
        { title: 'New reservation request', body: 'Nikos Papas · 4 guests · 20 Dec 19:30' }],
      [{ type: 'checklist_assigned', title: 'Λίστα ελέγχου', body: 'Έχεις βήματα λίστας ελέγχου να ολοκληρώσεις.' },
        { title: 'Checklist', body: 'You have checklist steps to complete.' }],
    ]
    for (const [item, expected] of cases) {
      expect(localizeNotificationText(item)).toEqual(expected)
    }
    // Typed content is never re-worded, whichever language it is in.
    expect(localizeNotificationText({ type: 'chat_message', title: 'Maria · #bar', body: 'Τα λέμε στις 18:00' }))
      .toEqual({ title: 'Maria · #bar', body: 'Τα λέμε στις 18:00' })
  })

  it('builds the open url and reads the notif id', () => {
    expect(buildNotificationOpenUrl('/', 'abc')).toBe('/?notif=abc')
    expect(buildNotificationOpenUrl('/team?week=1', 'abc')).toBe('/team?week=1&notif=abc')
    expect(readNotifIdFromSearch('?notif=abc&x=1')).toBe('abc')
    expect(deviceLabelFromAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('iPhone')
    expect(formatNotificationTimeAgo('2026-10-27T09:00:00Z', Date.parse('2026-10-27T10:00:00Z'))).toBe('1 hr ago')
  })
})

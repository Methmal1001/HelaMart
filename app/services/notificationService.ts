import type { NotificationCount, NotificationList, NotificationSettings, NotificationSide } from '~/types/notifications'
import { api } from './http'

/**
 * The bell (HelaMart API): GET …/notifications · GET …/count · POST …/read · GET|PUT …/settings,
 * under /me for shoppers and /admin for staff.
 */
const base = (side: NotificationSide) => (side === 'customer' ? '/me/notifications' : '/admin/notifications')

export function notificationCount(side: NotificationSide, token: string): Promise<NotificationCount> {
  return api<NotificationCount>(`${base(side)}/count`, { token })
}

export function listNotifications(side: NotificationSide, token: string, category = 'all'): Promise<NotificationList> {
  return api<NotificationList>(base(side), { token, query: { category, take: 50 } })
}

/** Ids, or a whole category, or everything (all: true). */
export function markNotificationsRead(side: NotificationSide, token: string, input: { ids?: number[]; category?: string; all?: boolean }): Promise<{ marked: number }> {
  return api<{ marked: number }>(`${base(side)}/read`, { method: 'POST', body: input, token })
}

export function notificationSettings(side: NotificationSide, token: string): Promise<NotificationSettings> {
  return api<NotificationSettings>(`${base(side)}/settings`, { token })
}

export function saveNotificationSettings(side: NotificationSide, token: string, muted: string[]): Promise<NotificationSettings> {
  return api<NotificationSettings>(`${base(side)}/settings`, { method: 'PUT', body: { muted }, token })
}

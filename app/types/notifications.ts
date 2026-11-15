/** Bell notifications (HelaMart API /me/notifications and /admin/notifications). */
export type NotificationSide = 'customer' | 'staff'
/** urgent, important and action are counted in the bell; info is listed only. */
export type NotificationSeverity = 'urgent' | 'important' | 'action' | 'info'

export interface AppNotification {
  id: number
  kind: string
  category: string
  severity: NotificationSeverity
  title: string
  body: string
  /** A page path, or (storefront) "order:{id}" / "panel:{name}". */
  link?: string | null
  ref?: string | null
  /** Merged repeats ("5 new orders"). */
  count: number
  at: string
  read: boolean
}

export interface NotificationList {
  items: AppNotification[]
  unread: number
  urgent: number
  unreadByCategory: Record<string, number>
}

export interface NotificationCount {
  unread: number
  urgent: number
  latestAt?: string | null
  latestUrgentAt?: string | null
}

export interface NotificationSettings {
  categories: { id: string; label: string; hint: string; alwaysOn: boolean }[]
  muted: string[]
}

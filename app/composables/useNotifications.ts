import type { NotificationCount, NotificationList, NotificationSettings, NotificationSide } from '~/types/notifications'
import { listNotifications, markNotificationsRead, notificationCount, notificationSettings, saveNotificationSettings } from '~/services/notificationService'

const POLL_MS = 25000
/** One poller per side, however many bells are on the page (the store has one for phones and one for desktops). */
const pollers: Partial<Record<NotificationSide, { users: number; timer: ReturnType<typeof setInterval> | null }>> = {}
const SOUND_KEY = 'helamart:bell-sound'
const SIGN_IN_SOUND_KEY = 'helamart:bell-signin-sound'
/** Seconds between strikes when the bell rings more than once (matches the shake in NotificationBell). */
export const RING_GAP_S = 0.9
/** Most strikes at sign-in, however many items are pending (the badge still shows the real count). */
const MAX_RINGS = 8

/**
 * The bell's state for shoppers ("customer") or staff: the unread count (polled every 25 s, and when the tab comes back
 * into view), the list, mark-as-read and which categories are turned off. Staff can switch on a sound for urgent alerts.
 */
export function useNotifications(side: NotificationSide) {
  const count = useState<NotificationCount>(`bell-${side}-count`, () => ({ unread: 0, urgent: 0 }))
  const list = useState<NotificationList | null>(`bell-${side}-list`, () => null)
  const settings = useState<NotificationSettings | null>(`bell-${side}-settings`, () => null)
  const loading = useState(`bell-${side}-loading`, () => false)
  const sound = useState(`bell-${side}-sound`, () => false)
  /** The bell tone when signing in (on unless the person turned it off). */
  const signInSound = useState(`bell-${side}-signin-sound`, () => true)
  /** When this person just signed in (set by useAuth / useAdminAuth); the bell rings once and resets it. */
  const signedInAt = useState(`bell-signed-in-${side}`, () => 0)
  /** Briefly true while the bell shakes. */
  const ringing = useState(`bell-${side}-ringing`, () => false)
  /** How many times the bell shakes while `ringing` (one per pending item at sign-in, 1 to MAX_RINGS). */
  const rings = useState(`bell-${side}-rings`, () => 1)

  const access = side === 'customer'
    ? (() => {
        const a = useAuth()
        return { run: a.authorized, ready: computed(() => a.isAuthenticated.value) }
      })()
    : (() => {
        const a = useAdminAuth()
        return { run: a.call, ready: computed(() => !!a.user.value) }
      })()

  async function refreshCount() {
    if (!access.ready.value || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return
    try {
      const next = await access.run((t) => notificationCount(side, t))
      const newUrgent = !!next.latestUrgentAt && next.latestUrgentAt !== count.value.latestUrgentAt && !!count.value.latestAt
      const changed = next.latestAt !== count.value.latestAt
      count.value = next
      if (newUrgent && sound.value) beep()
      if (changed && list.value) void load()
    } catch {
      /* offline or signed out: try again next time */
    }
  }

  const category = useState(`bell-${side}-category`, () => 'all')
  async function load(cat = category.value) {
    if (!access.ready.value) return
    category.value = cat
    loading.value = true
    try {
      const l = await access.run((t) => listNotifications(side, t, cat))
      list.value = l
      count.value = { ...count.value, unread: l.unread, urgent: l.urgent }
    } catch {
      /* keep what we had */
    } finally {
      loading.value = false
    }
  }

  async function markRead(input: { ids?: number[]; category?: string; all?: boolean }) {
    if (list.value) {
      // Show it straight away; the server confirms.
      const hit = (id: number, cat: string) => input.all || (input.ids?.includes(id) ?? false) || (!!input.category && input.category === cat)
      list.value = { ...list.value, items: list.value.items.map((n) => (hit(n.id, n.category) ? { ...n, read: true } : n)) }
    }
    try {
      await access.run((t) => markNotificationsRead(side, t, input))
    } finally {
      void load()
    }
  }

  async function loadSettings() {
    settings.value = await access.run((t) => notificationSettings(side, t))
  }
  async function saveSettings(muted: string[]) {
    settings.value = await access.run((t) => saveNotificationSettings(side, t, muted))
  }

  function setSignInSound(on: boolean) {
    signInSound.value = on
    try {
      localStorage.setItem(SIGN_IN_SOUND_KEY, on ? '1' : '0')
    } catch {
      /* private mode: just for this visit */
    }
    if (on) bellTone()
  }

  function setSound(on: boolean) {
    sound.value = on
    try {
      localStorage.setItem(SOUND_KEY, on ? '1' : '0')
    } catch {
      /* private mode: just for this visit */
    }
    if (on) beep()
  }

  /** Start polling while a bell is on screen; returns the stop function. */
  function watchCount() {
    if (import.meta.server) return () => {}
    try {
      if (side === 'staff') sound.value = localStorage.getItem(SOUND_KEY) === '1'
      signInSound.value = localStorage.getItem(SIGN_IN_SOUND_KEY) !== '0'
    } catch {
      /* no storage */
    }
    const p = (pollers[side] ??= { users: 0, timer: null })
    p.users++
    if (!p.timer) {
      void refreshCount()
      p.timer = setInterval(refreshCount, POLL_MS)
      document.addEventListener('visibilitychange', refreshCount)
    }
    const stopReady = watch(access.ready, (r) => (r ? void refreshCount() : ((count.value = { unread: 0, urgent: 0 }), (list.value = null))))
    // Just signed in: ring once per pending (unread) item, up to MAX_RINGS, or once when there are none
    // (the first bell on the page takes it; the flag is cleared straight away).
    const stopSignIn = watch(signedInAt, async (at) => {
      if (!at) return
      signedInAt.value = 0
      if (Date.now() - at > 20000) return
      await refreshCount()
      const n = Math.min(Math.max(count.value.unread, 1), MAX_RINGS)
      if (signInSound.value) bellTone(n)
      rings.value = n
      ringing.value = true
      setTimeout(() => (ringing.value = false), n * RING_GAP_S * 1000 + 300)
    }, { immediate: true })
    return () => {
      stopReady()
      stopSignIn()
      if (--p.users === 0 && p.timer) {
        clearInterval(p.timer)
        p.timer = null
        document.removeEventListener('visibilitychange', refreshCount)
      }
    }
  }

  return { count, list, settings, loading, category, sound, signInSound, ringing, rings, ready: access.ready, load, markRead, refreshCount, loadSettings, saveSettings, setSound, setSignInSound, watchCount }
}

/** A bell: a struck tone with overtones that rings out, struck `times` times RING_GAP_S apart (signing in). */
function bellTone(times = 1) {
  try {
    const ctx = new AudioContext()
    for (let i = 0; i < times; i++) {
      const t0 = ctx.currentTime + i * RING_GAP_S
      for (const [freq, level, decay] of [[1046.5, 0.22, 1.6], [2093, 0.08, 1.0], [2637, 0.05, 0.7], [1318.5, 0.07, 1.2]] as const) {
        const o = ctx.createOscillator()
        const g = ctx.createGain()
        o.type = 'sine'
        o.frequency.value = freq
        g.gain.setValueAtTime(0.0001, t0)
        g.gain.exponentialRampToValueAtTime(level, t0 + 0.01)
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay)
        o.connect(g).connect(ctx.destination)
        o.start(t0)
        o.stop(t0 + decay + 0.05)
      }
    }
    setTimeout(() => ctx.close(), (times - 1) * RING_GAP_S * 1000 + 2000)
  } catch {
    /* no audio */
  }
}

/** A short two-tone chime for urgent alerts (only after the user has interacted with the page, as browsers require). */
function beep() {
  try {
    const ctx = new AudioContext()
    for (const [i, f] of [880, 660].entries()) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = f
      g.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.16)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + i * 0.18)
      o.stop(ctx.currentTime + i * 0.18 + 0.17)
    }
    setTimeout(() => ctx.close(), 600)
  } catch {
    /* no audio */
  }
}

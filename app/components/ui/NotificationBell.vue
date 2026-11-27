<script setup lang="ts">
import type { AppNotification, NotificationSide } from '~/types/notifications'
import { RING_GAP_S } from '~/composables/useNotifications'

/**
 * The bell: unread count (urgent shows red), a list with category tabs, mark-as-read, and which categories to turn
 * off. Tapping a notification opens what it's about. Shown only when signed in. On phones the list opens full width.
 */
const { side = 'customer', surface = 'hud' } = defineProps<{ side?: NotificationSide; surface?: 'hud' | 'plain' }>()
const bell = useNotifications(side)
const open = ref(false)
const view = ref<'list' | 'settings'>('list')
const root = ref<HTMLElement | null>(null)
const busy = ref(false)

const LABELS: Record<string, string> = {
  orders: 'Orders', returns: 'Returns', money: 'Credit', offers: 'Offers', reviews: 'Reviews', security: 'Security',
  stock: 'Stock', tasks: 'Tasks', finance: 'Finance', platform: side === 'staff' ? 'HelaMart' : 'Store',
}
const TONE: Record<string, { dot: string; chip: string; label: string }> = {
  urgent: { dot: 'bg-[#D64545]', chip: 'bg-[#FBEAEA] text-[#8A2E2E]', label: 'Urgent' },
  important: { dot: 'bg-hela-gold', chip: 'bg-hela-gold-100 text-[#6d5622]', label: 'Important' },
  action: { dot: 'bg-[#2F6E8F]', chip: 'bg-[#E3EEF9] text-[#1F4E7A]', label: 'To do' },
  info: { dot: 'bg-line', chip: 'bg-cream text-muted', label: '' },
}
const tabs = computed(() => {
  const counts = bell.list.value?.unreadByCategory ?? {}
  const seen = new Set([...(bell.list.value?.items.map((n) => n.category) ?? []), ...Object.keys(counts)])
  return [{ id: 'all', label: 'All', count: Object.values(counts).reduce((a, b) => a + b, 0) }, ...[...seen].filter((c) => c in LABELS).map((c) => ({ id: c, label: LABELS[c]!, count: counts[c] ?? 0 }))]
})

let stop: (() => void) | null = null
/** This bell's id: the bell that takes a sign-in shows its popup (pages with two bells show it once). */
const uid = `bell-${useId()}`
onMounted(() => {
  stop = bell.watchCount(uid)
  // Arriving with ?notifications=open (e.g. "See all" from the finance portal) opens the list.
  if (useRoute().query.notifications === 'open') void toggle()
})
function openList() {
  if (!open.value) void toggle()
}
onBeforeUnmount(() => stop?.())

async function toggle() {
  open.value = !open.value
  if (!open.value) return
  view.value = 'list'
  await bell.load()
}
function close() {
  open.value = false
}
function onDown(e: PointerEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) close()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) close()
}
onMounted(() => {
  document.addEventListener('pointerdown', onDown)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDown)
  document.removeEventListener('keydown', onKey)
})

// ---- where a notification goes (the storefront's panels, or a page)
const storefront = side === 'customer'
  ? { orders: useMyOrders(), ui: useStoreUi(), area: useShoppingArea() }
  : null
async function follow(link?: string | null) {
  if (!link) return
  if (storefront && link.startsWith('order:')) return storefront.orders.openOrders(link.slice(6))
  if (storefront && link === 'panel:area') return storefront.area.openFinder()
  if (storefront && link.startsWith('panel:')) return storefront.ui.openPanel(link.slice(6) as 'account')
  await navigateTo(link)
}
async function choose(n: AppNotification) {
  close()
  if (!n.read) void bell.markRead({ ids: [n.id] })
  await follow(n.link)
}

// ---- settings
const muted = ref<string[]>([])
async function openSettings() {
  view.value = 'settings'
  busy.value = true
  try {
    await bell.loadSettings()
    muted.value = [...(bell.settings.value?.muted ?? [])]
  } finally {
    busy.value = false
  }
}
async function toggleMute(id: string) {
  muted.value = muted.value.includes(id) ? muted.value.filter((x) => x !== id) : [...muted.value, id]
  await bell.saveSettings(muted.value)
}

const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`
  return new Date(iso).toLocaleDateString('en-LK', { day: 'numeric', month: 'short' })
}
const badge = computed(() => (bell.count.value.unread > 99 ? '99+' : String(bell.count.value.unread)))
</script>

<template>
  <div v-if="bell.ready.value" ref="root" class="relative shrink-0" data-testid="notification-bell">
    <button
      type="button"
      class="relative inline-flex items-center justify-center transition"
      :class="surface === 'hud' ? 'btn-icon hud-surface' : 'btn-icon size-9'"
      :aria-label="`Notifications${bell.count.value.unread ? `, ${bell.count.value.unread} unread` : ''}`"
      :aria-expanded="open"
      data-testid="bell-button"
      @click="toggle"
    >
      <AppIcon name="bell" :size="surface === 'hud' ? 19 : 17" :class="bell.ringing.value ? 'bell-ring' : ''" :style="bell.ringing.value ? { '--rings': bell.rings.value, '--ring-gap': `${RING_GAP_S}s` } : undefined" />
      <span
        v-if="bell.count.value.unread"
        class="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[0.65rem] font-extrabold text-white ring-2 ring-white"
        :class="bell.count.value.urgent ? 'animate-pulse bg-[#D64545]' : 'bg-[#E23B3B]'"
        data-testid="bell-count"
      >{{ badge }}</span>
    </button>

    <Transition enter-active-class="transition duration-150" enter-from-class="opacity-0 -translate-y-1" leave-active-class="transition duration-100" leave-to-class="opacity-0">
      <section
        v-if="open"
        class="pointer-events-auto z-50 flex max-h-[min(36rem,calc(100dvh-5rem))] flex-col overflow-hidden rounded-2xl bg-warm-white text-left shadow-float ring-1 ring-black/10 max-sm:fixed max-sm:inset-x-2 max-sm:top-[max(4rem,env(safe-area-inset-top))] sm:absolute sm:top-full sm:right-0 sm:mt-2 sm:w-[24rem]"
        role="dialog"
        aria-label="Notifications"
        data-testid="bell-panel"
      >
        <header class="flex shrink-0 items-center gap-2 border-b border-line bg-white px-4 py-3">
          <button v-if="view === 'settings'" type="button" class="grid size-8 place-items-center rounded-lg text-muted hover:bg-hela-green-50" aria-label="Back to notifications" @click="view = 'list'"><AppIcon name="arrow-left" :size="16" /></button>
          <h2 class="min-w-0 flex-1 truncate text-sm font-extrabold text-ink">{{ view === 'list' ? 'Notifications' : 'Notification settings' }}</h2>
          <template v-if="view === 'list'">
            <button v-if="bell.list.value?.items.some((n) => !n.read)" type="button" class="text-xs font-bold text-hela-green hover:underline" data-testid="bell-read-all" @click="bell.markRead(bell.category.value === 'all' ? { all: true } : { category: bell.category.value })">Mark all read</button>
            <button type="button" class="grid size-8 place-items-center rounded-lg text-muted hover:bg-hela-green-50" aria-label="Notification settings" data-testid="bell-settings" @click="openSettings"><AppIcon name="settings" :size="16" /></button>
          </template>
          <button type="button" class="grid size-8 place-items-center rounded-lg text-muted hover:bg-hela-green-50 sm:hidden" aria-label="Close" @click="close"><AppIcon name="close" :size="16" /></button>
        </header>

        <template v-if="view === 'list'">
          <nav v-if="tabs.length > 2" class="flex shrink-0 gap-1.5 overflow-x-auto border-b border-line px-3 py-2" aria-label="Categories">
            <button
              v-for="t in tabs"
              :key="t.id"
              type="button"
              class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ring-1 transition"
              :class="bell.category.value === t.id ? 'bg-hela-green text-white ring-hela-green' : 'bg-white text-ink ring-line hover:bg-hela-green-50'"
              :data-testid="`bell-tab-${t.id}`"
              @click="bell.load(t.id)"
            >{{ t.label }}<span v-if="t.count" class="rounded-full px-1.5 text-[0.65rem]" :class="bell.category.value === t.id ? 'bg-white/20' : 'bg-hela-green-50 text-hela-green'">{{ t.count }}</span></button>
          </nav>
          <ul class="min-h-0 flex-1 overflow-y-auto" data-testid="bell-list">
            <li v-if="bell.loading.value && !bell.list.value" class="px-4 py-8 text-center text-sm text-muted">Loading…</li>
            <li v-else-if="!bell.list.value?.items.length" class="px-6 py-10 text-center">
              <AppIcon name="bell" :size="28" class="mx-auto text-hela-green/40" />
              <p class="mt-2 text-sm font-bold text-ink">You’re all caught up</p>
              <p class="mt-0.5 text-xs text-muted">{{ side === 'customer' ? 'Updates about your orders, refunds and offers appear here.' : 'New work, delays, returns and alerts for your team appear here.' }}</p>
            </li>
            <li v-for="n in bell.list.value?.items ?? []" :key="n.id" class="border-b border-line/70 last:border-0">
              <button type="button" class="flex w-full gap-3 px-4 py-3 text-left transition hover:bg-hela-green-50/60" :class="n.read ? '' : 'bg-white'" :data-testid="`bell-item-${n.kind}`" @click="choose(n)">
                <span class="mt-1.5 size-2.5 shrink-0 rounded-full" :class="n.read ? 'bg-transparent ring-1 ring-line' : TONE[n.severity]!.dot" aria-hidden="true" />
                <span class="min-w-0 flex-1">
                  <span class="flex items-start gap-2">
                    <span class="min-w-0 flex-1 text-sm leading-snug" :class="n.read ? 'text-muted' : 'font-bold text-ink'">{{ n.title }}</span>
                    <span v-if="TONE[n.severity]!.label && !n.read" class="shrink-0 rounded-full px-1.5 py-0.5 text-[0.6rem] font-bold" :class="TONE[n.severity]!.chip">{{ TONE[n.severity]!.label }}</span>
                  </span>
                  <span v-if="n.body" class="mt-0.5 line-clamp-2 block text-xs text-muted">{{ n.body }}</span>
                  <span class="mt-1 block text-[0.68rem] text-muted">{{ LABELS[n.category] ?? n.category }} · {{ ago(n.at) }}</span>
                </span>
              </button>
            </li>
          </ul>
        </template>

        <div v-else class="min-h-0 flex-1 overflow-y-auto px-4 py-3" data-testid="bell-settings-panel">
          <p v-if="busy && !bell.settings.value" class="py-6 text-center text-sm text-muted">Loading…</p>
          <template v-else>
            <p class="mb-2 text-xs text-muted">Choose what appears here. Urgent alerts and security alerts always come through. Your orders’ progress is in Your orders{{ side === 'staff' ? ' and on the order desk' : '' }}, not here.</p>
            <ul class="space-y-1.5">
              <li v-for="c in bell.settings.value?.categories ?? []" :key="c.id">
                <label class="flex items-start gap-3 rounded-xl bg-white p-3 ring-1 ring-line" :class="c.alwaysOn ? 'opacity-70' : 'cursor-pointer'">
                  <input type="checkbox" class="mt-0.5 size-4 accent-hela-green" :checked="c.alwaysOn || !muted.includes(c.id)" :disabled="c.alwaysOn" :data-testid="`bell-cat-${c.id}`" @change="toggleMute(c.id)">
                  <span class="min-w-0"><b class="block text-sm text-ink">{{ c.label }}</b><span class="text-xs text-muted">{{ c.hint }}</span></span>
                </label>
              </li>
            </ul>
            <label class="mt-3 flex cursor-pointer items-start gap-3 rounded-xl bg-white p-3 ring-1 ring-line">
              <input type="checkbox" class="mt-0.5 size-4 accent-hela-green" :checked="bell.signInSound.value" data-testid="bell-signin-sound" @change="bell.setSignInSound(!bell.signInSound.value)">
              <span><b class="block text-sm text-ink">Bell tone when I sign in</b><span class="text-xs text-muted">Rings once on this device each time you sign in, followed by a short pop if you have unread notifications.</span></span>
            </label>
            <label v-if="side === 'staff'" class="mt-1.5 flex cursor-pointer items-start gap-3 rounded-xl bg-white p-3 ring-1 ring-line">
              <input type="checkbox" class="mt-0.5 size-4 accent-hela-green" :checked="bell.sound.value" data-testid="bell-sound" @change="bell.setSound(!bell.sound.value)">
              <span><b class="block text-sm text-ink">Sound for urgent alerts</b><span class="text-xs text-muted">A short chime on this device when something urgent arrives (useful on the order desk).</span></span>
            </label>
          </template>
        </div>
      </section>
    </Transition>
    <NotificationPopup :side="side" :owner="uid" @choose="choose" @view-all="openList" />
  </div>
</template>

<style scoped>
/* A short swing, like a bell being struck (signing in): once per strike. */
.bell-ring {
  animation: bell-ring var(--ring-gap, 0.9s) ease-in-out var(--rings, 1);
  transform-origin: 50% 10%;
}
@keyframes bell-ring {
  0%, 100% { transform: rotate(0); }
  15% { transform: rotate(16deg); }
  30% { transform: rotate(-14deg); }
  45% { transform: rotate(10deg); }
  60% { transform: rotate(-7deg); }
  75% { transform: rotate(3deg); }
}
@media (prefers-reduced-motion: reduce) {
  .bell-ring { animation: none; }
}
</style>

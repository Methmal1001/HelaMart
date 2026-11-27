<script setup lang="ts">
import type { AppNotification, NotificationSide } from '~/types/notifications'

/**
 * Sign-in popup: slides in with the "pop" sound when the person signing in has unread notifications.
 * Shows the count (and urgent ones) with the latest few; closes itself after a few seconds unless hovered.
 * Rendered by whoever took the sign-in (`owner`), so a page with two bells shows it once.
 */
const { side, owner } = defineProps<{ side: NotificationSide; owner: string }>()
const emit = defineEmits<{ choose: [n: AppNotification]; viewAll: [] }>()
const bell = useNotifications(side)
const show = computed(() => !!bell.popup.value && bell.popup.value.owner === owner)
const latest = computed(() => (bell.list.value?.items ?? []).filter((n) => !n.read).slice(0, 3))
const SHOW_MS = 10000
let timer: ReturnType<typeof setTimeout> | null = null
const paused = ref(false)
/** Restarts the countdown bar together with the timer. */
const cycle = ref(0)

function close() {
  if (timer) clearTimeout(timer)
  timer = null
  bell.popup.value = null
}
function arm() {
  if (timer) clearTimeout(timer)
  cycle.value++
  timer = setTimeout(() => !paused.value && close(), SHOW_MS)
}
watch(show, (s) => {
  if (!s) return
  void bell.load('all')
  arm()
}, { immediate: true })
function hold(on: boolean) {
  paused.value = on
  if (!on && show.value) arm()
}
function choose(n: AppNotification) {
  close()
  emit('choose', n)
}
function viewAll() {
  close()
  emit('viewAll')
}
onBeforeUnmount(() => timer && clearTimeout(timer))
const TONE: Record<string, string> = { urgent: 'bg-[#D64545]', important: 'bg-hela-gold', action: 'bg-[#2F6E8F]', info: 'bg-line' }
</script>

<template>
  <Teleport to="body">
    <Transition enter-active-class="transition duration-300 ease-out" enter-from-class="translate-x-6 opacity-0" leave-active-class="transition duration-200" leave-to-class="translate-x-6 opacity-0">
      <section
        v-if="show && bell.popup.value"
        class="fixed top-[4.25rem] right-3 left-3 z-[80] overflow-hidden rounded-2xl bg-white text-left shadow-float ring-1 ring-black/10 sm:left-auto sm:w-[23rem]"
        role="status"
        aria-live="polite"
        data-testid="notification-popup"
        @mouseenter="hold(true)"
        @mouseleave="hold(false)"
        @focusin="hold(true)"
        @focusout="hold(false)"
      >
        <header class="flex items-start gap-3 px-4 pt-3.5 pb-2.5">
          <span class="relative mt-0.5 grid size-9 shrink-0 place-items-center rounded-full" :class="bell.popup.value.urgent ? 'bg-[#FBEAEA] text-[#B42318]' : 'bg-hela-green-50 text-hela-green'">
            <AppIcon name="bell" :size="18" />
            <span class="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#E23B3B] px-1 text-[0.62rem] font-extrabold text-white ring-2 ring-white">{{ bell.popup.value.unread > 99 ? '99+' : bell.popup.value.unread }}</span>
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-extrabold text-ink">You have {{ bell.popup.value.unread }} unread notification{{ bell.popup.value.unread === 1 ? '' : 's' }}</p>
            <p v-if="bell.popup.value.urgent" class="text-xs font-semibold text-[#B42318]">{{ bell.popup.value.urgent }} urgent — please check them first</p>
            <p v-else class="text-xs text-muted">Here’s what’s new since you were away.</p>
          </div>
          <button type="button" class="grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-cream" aria-label="Dismiss" data-testid="notification-popup-close" @click="close"><AppIcon name="close" :size="15" /></button>
        </header>
        <ul v-if="latest.length" class="border-t border-line/70">
          <li v-for="n in latest" :key="n.id" class="border-b border-line/60 last:border-0">
            <button type="button" class="flex w-full gap-2.5 px-4 py-2.5 text-left transition hover:bg-hela-green-50/60" @click="choose(n)">
              <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="TONE[n.severity] ?? 'bg-line'" aria-hidden="true" />
              <span class="min-w-0">
                <span class="line-clamp-1 block text-[0.82rem] font-bold text-ink">{{ n.title }}</span>
                <span v-if="n.body" class="line-clamp-1 block text-xs text-muted">{{ n.body }}</span>
              </span>
            </button>
          </li>
        </ul>
        <footer class="flex items-center gap-2 bg-cream/60 px-4 py-2.5">
          <button type="button" class="text-xs font-bold text-hela-green hover:underline" data-testid="notification-popup-all" @click="viewAll">See all notifications</button>
          <div class="ml-auto h-1 w-16 overflow-hidden rounded-full bg-line" aria-hidden="true"><div :key="cycle" class="popup-timer h-full bg-hela-green/60" :class="{ paused }" /></div>
        </footer>
      </section>
    </Transition>
  </Teleport>
</template>

<style scoped>
.popup-timer {
  animation: popup-timer 10s linear forwards;
  transform-origin: left;
}
.popup-timer.paused {
  animation-play-state: paused;
}
@keyframes popup-timer {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}
@media (prefers-reduced-motion: reduce) {
  .popup-timer { animation: none; }
}
</style>

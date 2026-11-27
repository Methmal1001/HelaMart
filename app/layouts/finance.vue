<script setup lang="ts">
/**
 * HelaMart Finance — the finance department's own portal, separate from the store and /admin.
 * Frontend prototype: generated sample data, simulated roles, no backend calls.
 */
useHead({
  titleTemplate: (t) => (t ? `${t} · HelaMart Finance` : 'HelaMart Finance'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap' },
  ],
})
const fin = useFinance()
const ui = useFinanceUi()
const route = useRoute()
const collapsed = ref(false)
const mobileOpen = ref(false)
const failed = ref('')

onMounted(() => {
  try {
    collapsed.value = localStorage.getItem('helamart:finance-sidebar') === '1'
  } catch {
    /* ignore */
  }
  // The dataset is normally loaded by the finance middleware before this renders.
  if (!fin.ready.value) {
    try {
      fin.load()
    } catch (e) {
      failed.value = e instanceof Error ? e.message : String(e)
    }
  }
})
watch(collapsed, (c) => {
  try {
    localStorage.setItem('helamart:finance-sidebar', c ? '1' : '0')
  } catch {
    /* ignore */
  }
})
watch(() => route.path, () => {
  ui.crumb.value = ''
  ui.closeDrawer()
})
function retry() {
  failed.value = ''
  location.reload()
}
</script>

<template>
  <div class="fin-root min-h-dvh bg-fin-bg text-fin-ink" style="font-family: Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif">
    <template v-if="fin.ready.value">
      <FinSidebar v-model:collapsed="collapsed" v-model:mobile-open="mobileOpen" />
      <div class="transition-[padding] duration-200" :class="collapsed ? 'lg:pl-[4.25rem]' : 'lg:pl-64'">
        <FinTopbar @menu="mobileOpen = true" />
        <main class="mx-auto w-full max-w-[1600px] px-3 py-4 sm:px-5 sm:py-5 lg:px-7">
          <FinBreadcrumbs />
          <slot />
        </main>
        <footer class="px-7 pb-6 text-center text-[0.7rem] text-fin-muted">HelaMart Finance · prototype on generated sample data · amounts in LKR</footer>
      </div>
      <FinOrderDrawer />
      <FinConfirm />
      <!-- Shared staff session: inactivity warning and password step-up, as in /admin. -->
      <AdminSecurityDialogs />
    </template>
    <div v-else class="grid min-h-dvh place-items-center p-6">
      <div v-if="failed" class="fin-card max-w-md p-6 text-center">
        <FinEmpty tone="error" title="The finance workspace couldn't start" :body="failed"><button type="button" class="fin-btn-primary" @click="retry">Reload</button></FinEmpty>
      </div>
      <div v-else class="text-center" role="status">
        <span class="mx-auto grid size-12 place-items-center rounded-xl bg-gradient-to-br from-fin-teal to-fin-blue text-lg font-extrabold text-white">H</span>
        <p class="mt-4 text-sm font-bold text-fin-ink">Opening HelaMart Finance…</p>
        <p class="mt-1 text-xs text-fin-muted">Preparing ledgers, payments and reports</p>
        <div class="mx-auto mt-4 h-1 w-48 overflow-hidden rounded-full bg-fin-line"><div class="h-full w-1/3 animate-[fin-load_1.1s_ease-in-out_infinite] rounded-full bg-fin-blue" /></div>
      </div>
    </div>
  </div>
</template>

<style>
@keyframes fin-load {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(300%); }
}
.fin-root .chip { display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 9999px; padding: 0.15rem 0.6rem; font-size: 0.7rem; font-weight: 600; }
</style>

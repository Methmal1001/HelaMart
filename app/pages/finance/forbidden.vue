<script setup lang="ts">
import { routePermission, finPermissionLabel } from '~/data/finance/access'
import { FIN_NAV } from '~/lib/finance/nav'
import { setFinanceDataMode } from '~/services/finance/financeApi'

/** Shown when a signed-in staff member can't open the finance portal or one of its sections. */
definePageMeta({ layout: false })
useHead({ title: 'No access · HelaMart Finance', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })
const route = useRoute()
const auth = useAdminAuth()
const access = useFinanceAccess()
const reason = computed(() => String(route.query.reason ?? 'none'))
const from = computed(() => (typeof route.query.from === 'string' ? route.query.from : ''))
const needed = computed(() => (from.value ? routePermission(from.value.split('?')[0]!) : null))
const firstAllowed = computed(() => FIN_NAV.flatMap((g) => g.items).find((i) => i.perm && access.can(i.perm)))
const TEXT: Record<string, { title: string; body: string }> = {
  tenant: { title: 'Finance is for the HelaMart head office', body: 'Supermarket accounts can’t open the HelaMart finance portal. If you are the Super Admin managing a supermarket, stop managing it first.' },
  none: { title: 'You don’t have finance access', body: 'Ask the HelaMart Super Admin or your Finance Manager to grant you access in Finance → Team & Access.' },
  suspended: { title: 'Your finance access is suspended', body: 'Your Finance Manager or the Super Admin has paused your access. Contact them to restore it.' },
  section: { title: 'This section isn’t part of your access', body: 'You can only open the finance sections you have been given permission for.' },
}
const t = computed(() => TEXT[reason.value] ?? TEXT.none!)
/** Live mode before the API serves finance access: offer this tab's sample data (with its browser-kept access). */
const offerSample = computed(() => reason.value === 'none' && access.live())
function useSample() {
  setFinanceDataMode('sample')
  location.assign('/finance')
}
</script>

<template>
  <div class="fin-root grid min-h-dvh place-items-center bg-fin-bg p-6" style="font-family: Inter, ui-sans-serif, system-ui, sans-serif">
    <div class="fin-card w-full max-w-md p-8 text-center" role="alert">
      <span class="mx-auto grid size-12 place-items-center rounded-full bg-[#FDECEA] text-fin-bad"><FinIcon name="lock" :size="22" /></span>
      <h1 class="mt-4 text-lg font-bold text-fin-ink">{{ t.title }}</h1>
      <p class="mt-2 text-sm text-fin-muted">{{ t.body }}</p>
      <p v-if="offerSample" class="mt-3 rounded-lg bg-fin-bg px-3 py-2 text-xs text-fin-muted">Live finance access comes from the HelaMart API, which doesn't have the finance features yet. Until then you can open the portal with sample data.</p>
      <p v-if="needed" class="mt-3 rounded-lg bg-fin-bg px-3 py-2 text-xs text-fin-muted">Needs: <b class="text-fin-ink">{{ finPermissionLabel(needed) }}</b></p>
      <p v-if="auth.user.value" class="mt-4 text-xs text-fin-muted">Signed in as <b class="text-fin-ink">{{ auth.user.value.name }}</b> ({{ auth.user.value.email }})</p>
      <div class="mt-6 flex flex-wrap justify-center gap-2">
        <NuxtLink v-if="reason === 'section' && firstAllowed" :to="firstAllowed.to" class="fin-btn-primary">Go to {{ firstAllowed.label }}</NuxtLink>
        <button v-if="offerSample" type="button" class="fin-btn-ghost" @click="useSample">Use sample data in this tab</button>
        <NuxtLink to="/admin" class="fin-btn-ghost">HelaMart admin</NuxtLink>
        <button type="button" class="fin-btn-ghost" @click="auth.logout()">Sign in as someone else</button>
      </div>
    </div>
  </div>
</template>

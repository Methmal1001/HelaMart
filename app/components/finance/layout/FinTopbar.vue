<script setup lang="ts">
import { fdatetime } from '~/lib/finance/format'
import { addMonths, fyLabel, fyStart, monthEnd, today } from '~/lib/finance/dates'
import { APPROVAL_LIMITS } from '~/data/finance/governance'
import { routePermission } from '~/data/finance/access'
import { setFinanceDataMode } from '~/services/finance/financeApi'
import type { AppNotification } from '~/types/notifications'

/** Top bar: menu, search, financial period, notifications, help and the (simulated) finance user and role. */
const emit = defineEmits<{ menu: [] }>()
const fin = useFinance()
const f = useFinanceFilters()
const calc = useFinanceCalculations()
const menu = ref<'period' | 'alerts' | 'help' | 'user' | null>(null)
const toggle = (m: NonNullable<typeof menu.value>) => (menu.value = menu.value === m ? null : m)
function outside(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest('[data-topmenu]')) menu.value = null
}
onMounted(() => document.addEventListener('click', outside))
onBeforeUnmount(() => document.removeEventListener('click', outside))

const fy = fyStart(today())
const periods = computed(() => {
  const list: { label: string; from: string; to: string; group: string }[] = []
  list.push({ label: `FY ${fyLabel(today())} – year to date`, from: fy, to: today(), group: 'Financial year' })
  list.push({ label: `FY ${fyLabel(addMonths(fy, -12))} – full year`, from: addMonths(fy, -12), to: monthEnd(addMonths(fy, -1)), group: 'Financial year' })
  for (let q = 0; q < 4; q++) {
    const from = addMonths(fy, q * 3)
    if (from > today()) break
    list.push({ label: `Q${q + 1} FY ${fyLabel(today())}`, from, to: monthEnd(addMonths(from, 2)) > today() ? today() : monthEnd(addMonths(from, 2)), group: 'Quarters' })
  }
  for (let m = 0; m < 12; m++) {
    const from = addMonths(`${today().slice(0, 7)}-01`, -m)
    const to = monthEnd(from) > today() ? today() : monthEnd(from)
    list.push({ label: new Date(`${from}T00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), from, to, group: 'Months' })
  }
  return list
})
function pickPeriod(p: { from: string; to: string }) {
  f.setCustom(p.from, p.to)
  menu.value = null
}
const unread = computed(() => visibleAlerts.value.filter((a) => !a.read).length)
function readAll() {
  fin.readAlerts.value = visibleAlerts.value.map((a) => a.id)
}
function openAlert(id: string, link: string) {
  if (!fin.readAlerts.value.includes(id)) fin.readAlerts.value = [...fin.readAlerts.value, id]
  menu.value = null
  navigateTo(link)
}
const access = useFinanceAccess()
const auth = useAdminAuth()
const visibleAlerts = computed(() => calc.alerts.value.filter((a) => {
  const p = routePermission(a.link.split('?')[0]!)
  return !p || access.can(p)
}))
// Staff notifications: the finance portal takes the sign-in bell, pop and popup too (it has no staff bell).
const staffBell = useNotifications('staff')
let stopStaffBell: (() => void) | null = null
onMounted(() => (stopStaffBell = staffBell.watchCount('finance')))
onBeforeUnmount(() => stopStaffBell?.())
function openStaffNotification(n: AppNotification) {
  if (!n.read) void staffBell.markRead({ ids: [n.id] })
  if (n.link?.startsWith('/')) void navigateTo(n.link)
}
async function reloadLive() {
  await fin.refresh()
  if (fin.loadError.value) useFinanceUi().error(`Couldn't refresh: ${fin.loadError.value}`)
  else useFinanceUi().info('Live figures refreshed')
}
function switchToLive() {
  setFinanceDataMode('api')
  location.reload()
}
function signOut() {
  menu.value = null
  void auth.logout()
}
const TONE: Record<string, string> = { bad: 'bg-fin-bad', warn: 'bg-[#D08A1E]', info: 'bg-fin-blue', good: 'bg-fin-good' }
</script>

<template>
  <header class="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-fin-line bg-white/95 px-3 backdrop-blur sm:gap-3 sm:px-5">
    <button type="button" class="grid size-9 place-items-center rounded-lg text-fin-ink hover:bg-fin-bg lg:hidden" aria-label="Open menu" @click="emit('menu')"><FinIcon name="menu" /></button>
    <div class="min-w-0 flex-1"><FinGlobalSearch /></div>
    <div class="hidden items-center gap-1 md:flex" data-testid="data-source">
      <template v-if="fin.mode.value === 'api'">
        <span class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E8F5EE] px-2.5 text-xs font-bold text-fin-good" :title="'Live figures from the HelaMart API'"><span class="size-2 rounded-full bg-fin-good" :class="fin.syncing.value ? 'animate-pulse' : ''" />{{ fin.syncing.value ? 'Saving…' : 'Live' }}</span>
        <button type="button" class="grid size-8 place-items-center rounded-lg text-fin-muted hover:bg-fin-bg" aria-label="Refresh live figures" title="Refresh live figures" @click="reloadLive"><FinIcon name="refresh" :size="15" /></button>
      </template>
      <template v-else>
        <span class="inline-flex h-8 items-center rounded-lg bg-[#FDF3E4] px-2.5 text-xs font-bold text-fin-warn" title="Generated in this browser — not real figures">Sample data</span>
        <button type="button" class="fin-btn-ghost h-8 px-2.5 text-xs" @click="switchToLive">Switch to live</button>
      </template>
    </div>

    <div class="relative" data-topmenu>
      <button type="button" class="fin-btn-ghost h-9 max-w-[15rem] px-2.5 sm:px-3" :aria-expanded="menu === 'period'" data-testid="period-selector" @click="toggle('period')">
        <FinIcon name="calendar" :size="15" class="text-fin-muted" />
        <span class="hidden truncate text-xs md:inline">{{ f.label.value }}</span>
        <FinIcon name="chevron-down" :size="14" class="text-fin-muted max-md:hidden" />
      </button>
      <div v-if="menu === 'period'" class="absolute right-0 z-50 mt-1 max-h-[26rem] w-64 overflow-y-auto rounded-xl border border-fin-line bg-white p-1.5 shadow-xl">
        <p class="px-2.5 py-1.5 text-xs text-fin-muted">Financial year runs April–March. Showing <b class="text-fin-ink">{{ f.rangeText.value }}</b></p>
        <template v-for="(p, i) in periods" :key="p.label">
          <p v-if="i === 0 || periods[i - 1]!.group !== p.group" class="px-2.5 pt-2 pb-1 text-[0.62rem] font-bold tracking-wider text-fin-muted uppercase">{{ p.group }}</p>
          <button type="button" class="block w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-fin-bg" :class="f.range.value.from === p.from && f.range.value.to === p.to ? 'bg-fin-blue-50 font-semibold text-fin-blue' : 'text-fin-ink'" @click="pickPeriod(p)">{{ p.label }}</button>
        </template>
      </div>
    </div>

    <div class="relative" data-topmenu>
      <button type="button" class="relative grid size-9 place-items-center rounded-lg text-fin-ink hover:bg-fin-bg" :aria-label="`Notifications, ${unread} unread`" :aria-expanded="menu === 'alerts'" data-testid="notifications" @click="toggle('alerts')">
        <FinIcon name="bell" />
        <span v-if="unread" class="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-fin-bad px-1 text-[0.6rem] font-bold text-white ring-2 ring-white">{{ unread }}</span>
      </button>
      <div v-if="menu === 'alerts'" class="fixed inset-x-2 top-14 z-50 rounded-xl border border-fin-line bg-white shadow-xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-1 sm:w-96">
        <div class="flex items-center border-b border-fin-line px-4 py-2.5">
          <p class="flex-1 text-sm font-bold text-fin-ink">Notifications</p>
          <button v-if="unread" type="button" class="text-xs font-semibold text-fin-blue hover:underline" @click="readAll">Mark all read</button>
        </div>
        <ul class="max-h-96 overflow-y-auto">
          <li v-if="!visibleAlerts.length" class="px-4 py-8 text-center text-sm text-fin-muted">You're all caught up.</li>
          <li v-for="a in visibleAlerts" :key="a.id" class="border-b border-fin-line/60 last:border-0">
            <button type="button" class="flex w-full gap-3 px-4 py-3 text-left hover:bg-fin-bg" @click="openAlert(a.id, a.link)">
              <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="a.read ? 'bg-fin-line' : TONE[a.tone]" />
              <span class="min-w-0 flex-1">
                <span class="block text-sm" :class="a.read ? 'text-fin-muted' : 'font-semibold text-fin-ink'">{{ a.title }}</span>
                <span class="block text-xs text-fin-muted">{{ a.body }}</span>
                <span class="mt-0.5 block text-[0.68rem] text-fin-muted">{{ fdatetime(a.ts) }}</span>
              </span>
            </button>
          </li>
        </ul>
      </div>
    </div>

    <div class="relative max-sm:hidden" data-topmenu>
      <button type="button" class="grid size-9 place-items-center rounded-lg text-fin-ink hover:bg-fin-bg" aria-label="Help and support" :aria-expanded="menu === 'help'" @click="toggle('help')"><FinIcon name="help" /></button>
      <div v-if="menu === 'help'" class="absolute right-0 z-50 mt-1 w-72 rounded-xl border border-fin-line bg-white p-4 text-sm shadow-xl">
        <p class="font-bold text-fin-ink">Help &amp; support</p>
        <p class="mt-1 text-xs text-fin-muted">Frontend prototype on generated sample data, signed in with your HelaMart back-office account. Nothing here moves real money.</p>
        <ul class="mt-3 space-y-2 text-xs">
          <li class="flex gap-2"><FinIcon name="search" :size="14" class="text-fin-muted" /><span><b>Ctrl K</b> searches orders, payments, invoices, suppliers and pages.</span></li>
          <li class="flex gap-2"><FinIcon name="calendar" :size="14" class="text-fin-muted" /><span>The period selector sets the range for every module.</span></li>
          <li class="flex gap-2"><FinIcon name="users" :size="14" class="text-fin-muted" /><span>You see only the sections you were granted. Ask your Finance Manager for more.</span></li>
          <li class="flex gap-2"><FinIcon name="mail" :size="14" class="text-fin-muted" /><span>Finance systems desk: finance-support@helamart.example</span></li>
        </ul>
      </div>
    </div>

    <div class="relative" data-topmenu>
      <button type="button" class="flex items-center gap-2 rounded-lg py-1 pr-1.5 pl-1 hover:bg-fin-bg" :aria-expanded="menu === 'user'" data-testid="user-menu" @click="toggle('user')">
        <span class="grid size-8 place-items-center rounded-full bg-fin-navy text-xs font-bold text-white">{{ fin.user.value.initials }}</span>
        <span class="hidden text-left leading-tight xl:block">
          <span class="block text-xs font-semibold text-fin-ink">{{ access.staff.value?.name }}</span>
          <span class="block text-[0.65rem] text-fin-muted">{{ access.isSuperAdmin.value ? 'Super Admin' : fin.role.value }} · Finance</span>
        </span>
        <FinIcon name="chevron-down" :size="14" class="text-fin-muted max-xl:hidden" />
      </button>
      <div v-if="menu === 'user'" class="absolute right-0 z-50 mt-1 w-80 rounded-xl border border-fin-line bg-white shadow-xl">
        <div class="border-b border-fin-line px-4 py-3">
          <p class="text-sm font-bold text-fin-ink">{{ access.staff.value?.name }}</p>
          <p class="text-xs text-fin-muted">{{ fin.user.value.email }}</p>
          <p class="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-fin-teal-50 px-2 py-0.5 text-[0.68rem] font-semibold text-fin-teal"><FinIcon name="building" :size="12" />Finance Department · Head office</p>
        </div>
        <div class="border-b border-fin-line px-4 py-3 text-xs">
          <p class="font-bold text-fin-ink">{{ access.isSuperAdmin.value ? 'HelaMart Super Admin · full finance access' : fin.role.value }}</p>
          <p class="mt-0.5 text-fin-muted">Approval authority: {{ APPROVAL_LIMITS[fin.role.value] }}</p>
          <p class="mt-0.5 text-fin-muted">{{ access.permissions.value.size }} finance permissions</p>
        </div>
        <div class="border-t border-fin-line p-2">
          <NuxtLink v-if="access.can('fin.team.manage')" to="/finance/team" class="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-fin-bg" @click="menu = null"><FinIcon name="users" :size="15" />Team &amp; access</NuxtLink>
          <NuxtLink v-if="access.can('fin.settings.manage')" to="/finance/settings" class="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-fin-bg" @click="menu = null"><FinIcon name="settings" :size="15" />Finance settings</NuxtLink>
          <NuxtLink to="/admin/account" class="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-fin-bg" @click="menu = null"><FinIcon name="user" :size="15" />My account</NuxtLink>
          <NuxtLink :to="adminReturn().path" class="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-fin-bg" @click="menu = null"><FinIcon name="arrow-left" :size="15" />Back to HelaMart Admin</NuxtLink>
          <button type="button" class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fin-bad hover:bg-fin-bg" data-testid="sign-out" @click="signOut"><FinIcon name="logout" :size="15" />Sign out</button>
        </div>
      </div>
    </div>
    <NotificationPopup side="staff" owner="finance" @choose="openStaffNotification" @view-all="navigateTo('/admin/account?notifications=open')" />
  </header>
</template>

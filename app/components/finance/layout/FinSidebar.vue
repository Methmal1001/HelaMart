<script setup lang="ts">
import { FIN_NAV } from '~/lib/finance/nav'

/** Collapsible sidebar (icons only when collapsed on desktop; a drawer on phones and tablets). */
const collapsed = defineModel<boolean>('collapsed', { default: false })
const mobileOpen = defineModel<boolean>('mobileOpen', { default: false })
const route = useRoute()
const fin = useFinance()
const access = useFinanceAccess()
const auth = useAdminAuth()
/** Every head-office account has an admin side (at least My account and Tasks). */
const hasAdmin = computed(() => access.isPlatformStaff.value && !!auth.user.value)
const back = ref(adminReturn())
watch(() => route.fullPath, () => (back.value = adminReturn()))
/** Only the sections this person may open. */
const groups = computed(() => FIN_NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.perm || access.can(i.perm)) })).filter((g) => g.items.length))
const isActive = (to: string) => (to === '/finance' ? route.path === '/finance' : route.path === to || route.path.startsWith(`${to}/`))
const pending = computed(() => fin.ds.value.approvals.filter((a) => a.status === 'Pending' && fin.canApprove(a)).length)
watch(() => route.fullPath, () => (mobileOpen.value = false))
</script>

<template>
  <div>
    <div v-if="mobileOpen" class="fixed inset-0 z-40 bg-fin-ink/40 lg:hidden" aria-hidden="true" @click="mobileOpen = false" />
    <aside
      class="fixed inset-y-0 left-0 z-50 flex flex-col bg-fin-navy text-white transition-[transform,width] duration-200 lg:translate-x-0"
      :class="[mobileOpen ? 'translate-x-0' : '-translate-x-full', collapsed ? 'lg:w-[4.25rem]' : 'lg:w-64', 'w-72']"
      aria-label="Finance navigation"
    >
      <div class="flex h-14 shrink-0 items-center gap-2.5 border-b border-white/10 px-4">
        <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-fin-teal to-fin-blue text-sm font-extrabold">H</span>
        <div v-if="!collapsed || mobileOpen" class="min-w-0 leading-tight">
          <p class="truncate text-sm font-bold">HelaMart <span class="font-medium text-[#7FD1C7]">Finance</span></p>
          <p class="truncate text-[0.65rem] text-white/55">Enterprise finance portal</p>
        </div>
        <button type="button" class="ml-auto grid size-8 place-items-center rounded-lg text-white/70 hover:bg-white/10 lg:hidden" aria-label="Close menu" @click="mobileOpen = false"><FinIcon name="x" /></button>
      </div>
      <div v-if="hasAdmin" class="shrink-0 border-b border-white/10 px-2.5 py-2.5">
        <NuxtLink
          :to="back.path"
          class="flex h-10 items-center gap-2.5 rounded-lg bg-white/8 px-2.5 text-[0.82rem] font-semibold text-white ring-1 ring-white/10 transition hover:bg-white/14"
          :title="collapsed && !mobileOpen ? `Back to HelaMart Admin · ${back.label}` : undefined"
          data-testid="back-to-admin"
        >
          <FinIcon name="arrow-left" :size="17" class="shrink-0 text-[#7FD1C7]" />
          <span v-if="!collapsed || mobileOpen" class="min-w-0 leading-tight">
            <span class="block truncate">Back to HelaMart Admin</span>
            <span class="block truncate text-[0.65rem] font-medium text-white/55">{{ back.label }}</span>
          </span>
        </NuxtLink>
      </div>
      <nav class="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        <div v-for="g in groups" :key="g.label" class="mb-3">
          <p v-if="!collapsed || mobileOpen" class="px-2.5 pb-1 text-[0.62rem] font-bold tracking-[0.14em] text-white/40 uppercase">{{ g.label }}</p>
          <div v-else class="mx-3 mb-1.5 border-t border-white/10" />
          <NuxtLink
            v-for="item in g.items"
            :key="item.to"
            :to="item.to"
            class="group relative mb-0.5 flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[0.82rem] font-medium transition"
            :class="isActive(item.to) ? 'bg-white/12 text-white' : 'text-white/70 hover:bg-white/6 hover:text-white'"
            :title="collapsed && !mobileOpen ? item.label : undefined"
            :aria-current="isActive(item.to) ? 'page' : undefined"
          >
            <span v-if="isActive(item.to)" class="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[#5FD0C1]" />
            <FinIcon :name="item.icon" :size="17" class="shrink-0" :class="isActive(item.to) ? 'text-[#7FD1C7]' : ''" />
            <span v-if="!collapsed || mobileOpen" class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            <span v-if="item.to === '/finance/approvals' && pending && (!collapsed || mobileOpen)" class="rounded-full bg-[#D08A1E] px-1.5 text-[0.65rem] font-bold text-white tabular-nums">{{ pending }}</span>
            <span v-else-if="item.to === '/finance/approvals' && pending" class="absolute top-1 right-1 size-2 rounded-full bg-[#D08A1E]" />
          </NuxtLink>
        </div>
      </nav>
      <div class="hidden shrink-0 border-t border-white/10 p-2.5 lg:block">
        <button type="button" class="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[0.8rem] text-white/60 hover:bg-white/6 hover:text-white" :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'" @click="collapsed = !collapsed">
          <FinIcon :name="collapsed ? 'chevrons-right' : 'chevrons-left'" :size="17" />
          <span v-if="!collapsed">Collapse</span>
        </button>
      </div>
    </aside>
  </div>
</template>

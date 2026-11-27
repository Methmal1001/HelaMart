<script setup lang="ts">
import { CRUMBS } from '~/lib/finance/nav'

/** Breadcrumbs from the route; a page can name its last crumb (e.g. a supplier) with useFinanceUi().crumb. */
const route = useRoute()
const { crumb } = useFinanceUi()
const items = computed(() => {
  const parts = route.path.split('/').filter(Boolean)
  return parts.map((p, i) => ({ to: `/${parts.slice(0, i + 1).join('/')}`, label: i === parts.length - 1 && crumb.value ? crumb.value : CRUMBS[p] ?? decodeURIComponent(p) }))
})
</script>

<template>
  <nav aria-label="Breadcrumb" class="mb-3 overflow-x-auto">
    <ol class="flex min-w-max items-center gap-1 text-xs text-fin-muted">
      <li v-for="(c, i) in items" :key="c.to" class="flex items-center gap-1">
        <FinIcon v-if="i" name="chevron-right" :size="12" class="opacity-60" />
        <NuxtLink v-if="i < items.length - 1" :to="c.to" class="hover:text-fin-blue hover:underline">{{ c.label }}</NuxtLink>
        <span v-else class="font-semibold text-fin-ink" aria-current="page">{{ c.label }}</span>
      </li>
    </ol>
  </nav>
</template>

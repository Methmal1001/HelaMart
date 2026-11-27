<script setup lang="ts">
import type { Kpi } from '~/composables/useFinanceCalculations'
import { change, money, pct } from '~/lib/finance/format'

/** KPI tile: value, change vs the comparison period (coloured by whether up is good), trend sparkline. */
const props = defineProps<{ kpi: Kpi; loading?: boolean }>()
const good = computed(() => {
  const c = props.kpi.change
  if (c === null || Math.abs(c) < 0.05 || props.kpi.better === 'neutral') return null
  return props.kpi.better === 'up' ? c > 0 : c < 0
})
const value = computed(() => (props.kpi.format === 'percent' ? pct(props.kpi.value) : money(props.kpi.value)))
const delta = computed(() => (props.kpi.format === 'percent' ? `${props.kpi.value - props.kpi.prev >= 0 ? '+' : '−'}${Math.abs(props.kpi.value - props.kpi.prev).toFixed(1)} pts` : change(props.kpi.change)))
</script>

<template>
  <article class="fin-card flex min-w-0 flex-col p-4" :data-testid="`kpi-${kpi.id}`">
    <div class="flex items-start gap-2">
      <p class="min-w-0 flex-1 text-xs font-semibold text-fin-muted">{{ kpi.label }}</p>
      <span class="grid size-7 shrink-0 place-items-center rounded-md bg-fin-blue-50 text-fin-blue"><FinIcon :name="kpi.icon" :size="15" /></span>
    </div>
    <div v-if="loading" class="mt-2 h-7 w-3/4 animate-pulse rounded bg-fin-bg" />
    <p v-else class="mt-1 truncate text-lg font-bold tracking-tight text-fin-ink tabular-nums" :title="value">{{ value }}</p>
    <div class="mt-1 flex items-center gap-2">
      <span
        class="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[0.7rem] font-bold tabular-nums"
        :class="good === null ? 'bg-[#F1F3F6] text-fin-muted' : good ? 'bg-[#E8F5EE] text-fin-good' : 'bg-[#FDECEA] text-fin-bad'"
      >
        <FinIcon v-if="kpi.change !== null && kpi.change !== 0" :name="kpi.value >= kpi.prev ? 'arrow-up-right' : 'arrow-down-right'" :size="11" :stroke="2.4" />{{ delta }}
      </span>
      <span class="truncate text-[0.68rem] text-fin-muted">vs previous period</span>
    </div>
    <FinSparkline class="mt-2" :data="kpi.spark" :color="good === false ? '#B42318' : '#2B5CB8'" :label="`${kpi.label} trend`" />
    <p class="mt-1.5 line-clamp-2 text-[0.68rem] leading-snug text-fin-muted">{{ kpi.hint }}</p>
  </article>
</template>

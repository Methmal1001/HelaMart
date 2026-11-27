<script setup lang="ts">
import { money, num, pct } from '~/lib/finance/format'

/** Ranked horizontal bars (one hue — magnitude), with values beside each bar. */
const props = withDefaults(defineProps<{ rows: { label: string; value: number; note?: string }[]; format?: 'money' | 'number' | 'percent'; color?: string; limit?: number }>(), { format: 'money', color: '#2B5CB8', limit: 10 })
const shown = computed(() => props.rows.slice(0, props.limit))
const max = computed(() => Math.max(1, ...shown.value.map((r) => Math.abs(r.value))))
const fmt = (v: number) => (props.format === 'percent' ? pct(v) : props.format === 'number' ? num(v) : money(v))
</script>

<template>
  <ul class="space-y-2.5">
    <li v-for="r in shown" :key="r.label" class="text-xs">
      <div class="mb-1 flex items-baseline gap-2">
        <span class="min-w-0 flex-1 truncate font-medium text-fin-ink">{{ r.label }}</span>
        <span v-if="r.note" class="text-[0.68rem] text-fin-muted">{{ r.note }}</span>
        <span class="font-semibold text-fin-ink tabular-nums">{{ fmt(r.value) }}</span>
      </div>
      <div class="h-2 rounded-full bg-[#EEF1F5]">
        <div class="h-2 rounded-full" :style="{ width: `${(Math.abs(r.value) / max) * 100}%`, background: color }" />
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { money, num, pct } from '~/lib/finance/format'
import { seriesColor } from '~/lib/finance/palette'

/** Share of a whole: ring with 2px surface gaps, total in the centre, legend with values and shares. */
const props = withDefaults(defineProps<{ segments: { label: string; value: number }[]; format?: 'money' | 'number'; centerLabel?: string; size?: number }>(), { format: 'money', centerLabel: 'Total', size: 164 })
const total = computed(() => props.segments.reduce((s, x) => s + Math.max(0, x.value), 0))
const hover = ref<number | null>(null)
const R = 70
const STROKE = 22
const C = 2 * Math.PI * R
const arcs = computed(() => {
  let acc = 0
  return props.segments.map((s, i) => {
    const frac = total.value ? Math.max(0, s.value) / total.value : 0
    const len = Math.max(0, frac * C - (props.segments.length > 1 ? 2 : 0))
    const a = { i, color: seriesColor(i), dash: `${len} ${C - len}`, offset: -acc * C, frac }
    acc += frac
    return a
  })
})
const fmt = (v: number) => (props.format === 'number' ? num(v) : money(v))
const short = (v: number) => (props.format === 'number' ? num(v) : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : v.toFixed(0))
</script>

<template>
  <div class="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
    <div class="relative shrink-0" :style="{ width: `${size}px`, height: `${size}px` }">
      <svg viewBox="0 0 180 180" class="size-full -rotate-90" role="img" :aria-label="`${centerLabel}: ${fmt(total)}`">
        <circle cx="90" cy="90" :r="R" fill="none" stroke="#EEF1F5" :stroke-width="STROKE" />
        <circle
          v-for="a in arcs"
          :key="a.i"
          cx="90"
          cy="90"
          :r="R"
          fill="none"
          :stroke="a.color"
          :stroke-width="hover === a.i ? STROKE + 4 : STROKE"
          :stroke-dasharray="a.dash"
          :stroke-dashoffset="a.offset"
          class="transition-[stroke-width] duration-150"
          @mouseenter="hover = a.i"
          @mouseleave="hover = null"
        />
      </svg>
      <div class="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div>
          <p class="text-[0.65rem] font-semibold text-fin-muted">{{ hover === null ? centerLabel : segments[hover]?.label }}</p>
          <p class="text-sm font-bold text-fin-ink tabular-nums">{{ format === 'number' ? '' : 'LKR ' }}{{ short(hover === null ? total : segments[hover]?.value ?? 0) }}</p>
          <p v-if="hover !== null" class="text-[0.65rem] text-fin-muted tabular-nums">{{ pct((arcs[hover]?.frac ?? 0) * 100) }}</p>
        </div>
      </div>
    </div>
    <ul class="w-full min-w-0 space-y-1.5 text-xs">
      <li v-for="(s, i) in segments" :key="s.label" class="flex items-center gap-2 rounded px-1 py-0.5" :class="hover === i ? 'bg-fin-bg' : ''" @mouseenter="hover = i" @mouseleave="hover = null">
        <span class="size-2.5 shrink-0 rounded-sm" :style="{ background: seriesColor(i) }" />
        <span class="min-w-0 flex-1 truncate text-fin-ink">{{ s.label }}</span>
        <span class="font-semibold text-fin-ink tabular-nums">{{ fmt(s.value) }}</span>
        <span class="w-11 text-right text-fin-muted tabular-nums">{{ pct(total ? (s.value / total) * 100 : 0) }}</span>
      </li>
    </ul>
  </div>
</template>

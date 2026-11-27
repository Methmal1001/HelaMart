<script setup lang="ts">
import { compact, money, num, pct } from '~/lib/finance/format'
import { seriesColor } from '~/lib/finance/palette'

/**
 * Cartesian chart: grouped or stacked bars and/or lines on ONE value axis (never dual-axis).
 * Thin marks with 4px rounded data-ends on the zero baseline, 2px gaps between fills,
 * recessive grid, legend for ≥2 series, crosshair + tooltip on hover.
 */
export interface ChartSeries { name: string; data: number[]; type?: 'bar' | 'line' | 'area'; color?: string; dashed?: boolean }
const props = withDefaults(defineProps<{ labels: string[]; series: ChartSeries[]; height?: number; format?: 'money' | 'number' | 'percent'; stacked?: boolean; title?: string }>(), { height: 240, format: 'money', stacked: false })

const root = ref<HTMLElement | null>(null)
const width = ref(600)
let ro: ResizeObserver | null = null
onMounted(() => {
  if (!root.value) return
  width.value = root.value.clientWidth || 600
  ro = new ResizeObserver(([e]) => (width.value = Math.max(240, e!.contentRect.width)))
  ro.observe(root.value)
})
onBeforeUnmount(() => ro?.disconnect())

const PAD = { l: 58, r: 10, t: 10, b: 26 }
const plotW = computed(() => width.value - PAD.l - PAD.r)
const plotH = computed(() => props.height - PAD.t - PAD.b)
const colored = computed(() => props.series.map((s, i) => ({ ...s, color: s.color ?? seriesColor(i), type: s.type ?? 'bar' })))
const bars = computed(() => colored.value.filter((s) => s.type === 'bar'))
const lines = computed(() => colored.value.filter((s) => s.type !== 'bar'))

const extent = computed(() => {
  let lo = 0
  let hi = 0
  const n = props.labels.length
  for (let i = 0; i < n; i++) {
    if (props.stacked) {
      let pos = 0
      let neg = 0
      for (const s of bars.value) {
        const v = s.data[i] ?? 0
        if (v >= 0) pos += v
        else neg += v
      }
      hi = Math.max(hi, pos)
      lo = Math.min(lo, neg)
    } else for (const s of bars.value) hi = Math.max(hi, s.data[i] ?? 0), (lo = Math.min(lo, s.data[i] ?? 0))
    for (const s of lines.value) hi = Math.max(hi, s.data[i] ?? 0), (lo = Math.min(lo, s.data[i] ?? 0))
  }
  return { lo, hi }
})
function niceStep(span: number) {
  const raw = span / 4
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)))
  const m = raw / pow
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * pow
}
const scale = computed(() => {
  const { lo, hi } = extent.value
  const step = niceStep(Math.max(hi - lo, 1))
  const min = lo < 0 ? Math.floor(lo / step) * step : 0
  const max = Math.max(step, Math.ceil(hi / step) * step)
  const ticks: number[] = []
  for (let v = min; v <= max + step / 2; v += step) ticks.push(v)
  return { min, max, ticks }
})
const y = (v: number) => PAD.t + plotH.value - ((v - scale.value.min) / (scale.value.max - scale.value.min || 1)) * plotH.value
const band = computed(() => plotW.value / Math.max(1, props.labels.length))
const cx = (i: number) => PAD.l + band.value * i + band.value / 2

const fmtTick = (v: number) => (props.format === 'percent' ? `${v.toFixed(0)}%` : props.format === 'number' ? num(v) : compact(v))
const fmtVal = (v: number) => (props.format === 'percent' ? pct(v) : props.format === 'number' ? num(v) : money(v))

/** Bar rectangles with a rounded data-end (4px) and a square end on the baseline. */
function barPath(x: number, w: number, v0: number, v1: number) {
  const top = y(Math.max(v0, v1))
  const bot = y(Math.min(v0, v1))
  const h = Math.max(0, bot - top)
  const r = Math.min(4, h, w / 2)
  if (h < 0.5) return ''
  if (v1 >= v0) return `M${x},${bot}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bot}Z`
  return `M${x},${top}V${bot - r}Q${x},${bot} ${x + r},${bot}H${x + w - r}Q${x + w},${bot} ${x + w},${bot - r}V${top}Z`
}
const barShapes = computed(() => {
  const out: { d: string; color: string; key: string }[] = []
  const nb = bars.value.length
  if (!nb) return out
  const groupW = Math.min(band.value * 0.72, props.stacked ? 34 : 18 * nb + 2 * (nb - 1))
  props.labels.forEach((_, i) => {
    if (props.stacked) {
      let pos = 0
      let neg = 0
      const x = cx(i) - groupW / 2
      bars.value.forEach((s, si) => {
        const v = s.data[i] ?? 0
        const base = v >= 0 ? pos : neg
        const end = base + v
        if (v >= 0) pos = end
        else neg = end
        // Inner segments are square; the 2px surface stroke gives the gap.
        const top = y(Math.max(base, end))
        const h = Math.abs(y(base) - y(end))
        const isEnd = si === bars.value.length - 1 || bars.value.slice(si + 1).every((n) => Math.sign(n.data[i] ?? 0) !== Math.sign(v) || (n.data[i] ?? 0) === 0)
        out.push({ d: isEnd ? barPath(x, groupW, base, end) : h > 0.5 ? `M${x},${top}h${groupW}v${h}h${-groupW}Z` : '', color: s.color, key: `${i}-${si}` })
      })
    } else {
      const w = (groupW - 2 * (nb - 1)) / nb
      bars.value.forEach((s, si) => out.push({ d: barPath(cx(i) - groupW / 2 + si * (w + 2), w, 0, s.data[i] ?? 0), color: s.color, key: `${i}-${si}` }))
    }
  })
  return out
})
const linePaths = computed(() => lines.value.map((s) => {
  const pts = props.labels.map((_, i) => `${cx(i).toFixed(1)},${y(s.data[i] ?? 0).toFixed(1)}`)
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p}`).join('')
  return { ...s, d, area: s.type === 'area' ? `${d}L${cx(props.labels.length - 1)},${y(Math.max(0, scale.value.min))}L${cx(0)},${y(Math.max(0, scale.value.min))}Z` : '' }
}))
const labelEvery = computed(() => Math.max(1, Math.ceil(props.labels.length / Math.max(1, Math.floor(plotW.value / 64)))))

const hover = ref<number | null>(null)
function onMove(e: MouseEvent) {
  const rect = (e.currentTarget as SVGElement).getBoundingClientRect()
  const x = e.clientX - rect.left - PAD.l
  const i = Math.floor(x / band.value)
  hover.value = i >= 0 && i < props.labels.length ? i : null
}
const tip = computed(() => {
  if (hover.value === null) return null
  const i = hover.value
  const left = Math.min(Math.max(cx(i) + 12, 8), width.value - 210)
  return { left: cx(i) > width.value - 220 ? cx(i) - 212 : left, label: props.labels[i], rows: colored.value.map((s) => ({ name: s.name, color: s.color, value: fmtVal(s.data[i] ?? 0), dashed: s.dashed, type: s.type })) }
})
</script>

<template>
  <div ref="root" class="relative w-full select-none">
    <ul v-if="colored.length > 1" class="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fin-muted">
      <li v-for="s in colored" :key="s.name" class="inline-flex items-center gap-1.5">
        <span v-if="s.type === 'bar'" class="size-2.5 rounded-[3px]" :style="{ background: s.color }" />
        <span v-else class="h-0.5 w-3.5 rounded" :style="{ background: s.dashed ? `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)` : s.color }" />
        {{ s.name }}
      </li>
    </ul>
    <svg :width="width" :height="height" class="block overflow-visible" role="img" :aria-label="title ?? 'Chart'" @mousemove="onMove" @mouseleave="hover = null">
      <g>
        <line v-for="t in scale.ticks" :key="t" :x1="PAD.l" :x2="width - PAD.r" :y1="y(t)" :y2="y(t)" :stroke="t === 0 ? '#C5CED9' : '#EEF1F5'" stroke-width="1" />
        <text v-for="t in scale.ticks" :key="`l${t}`" :x="PAD.l - 8" :y="y(t) + 4" text-anchor="end" class="fill-fin-muted text-[10px] tabular-nums">{{ fmtTick(t) }}</text>
        <template v-for="(l, i) in labels" :key="`x${i}`">
          <text v-if="i % labelEvery === 0" :x="cx(i)" :y="height - 8" text-anchor="middle" class="fill-fin-muted text-[10px]">{{ l }}</text>
        </template>
      </g>
      <rect v-if="hover !== null" :x="PAD.l + band * hover" :y="PAD.t" :width="band" :height="plotH" fill="#2B5CB8" fill-opacity="0.05" />
      <path v-for="b in barShapes" :key="b.key" :d="b.d" :fill="b.color" stroke="#fff" stroke-width="1" />
      <g v-for="s in linePaths" :key="s.name">
        <path v-if="s.area" :d="s.area" :fill="s.color" fill-opacity="0.1" />
        <path :d="s.d" fill="none" :stroke="s.color" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" :stroke-dasharray="s.dashed ? '5 4' : undefined" />
        <circle v-if="hover !== null" :cx="cx(hover)" :cy="y(s.data[hover] ?? 0)" r="4.5" :fill="s.color" stroke="#fff" stroke-width="2" />
      </g>
      <line v-if="hover !== null && lines.length" :x1="cx(hover)" :x2="cx(hover)" :y1="PAD.t" :y2="PAD.t + plotH" stroke="#94A3B8" stroke-dasharray="3 3" />
    </svg>
    <div v-if="tip" class="pointer-events-none absolute top-6 z-10 w-[200px] rounded-lg border border-fin-line bg-white px-3 py-2 text-xs shadow-lg" :style="{ left: `${tip.left}px` }">
      <p class="mb-1 font-bold text-fin-ink">{{ tip.label }}</p>
      <p v-for="r in tip.rows" :key="r.name" class="flex items-center gap-1.5 py-0.5">
        <span class="size-2 shrink-0 rounded-sm" :style="{ background: r.color }" />
        <span class="min-w-0 flex-1 truncate text-fin-muted">{{ r.name }}</span>
        <span class="font-semibold text-fin-ink tabular-nums">{{ r.value }}</span>
      </p>
    </div>
  </div>
</template>

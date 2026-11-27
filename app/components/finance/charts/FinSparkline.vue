<script setup lang="ts">
/** Tiny trend line for KPI tiles (decorative; the figure itself carries the value). */
const props = withDefaults(defineProps<{ data: number[]; color?: string; height?: number; label?: string }>(), { color: '#2B5CB8', height: 28 })
const W = 120
const pts = computed(() => {
  const d = props.data.length > 1 ? props.data : [props.data[0] ?? 0, props.data[0] ?? 0]
  const min = Math.min(...d)
  const max = Math.max(...d)
  const span = max - min || 1
  return d.map((v, i) => [(i / (d.length - 1)) * W, props.height - 3 - ((v - min) / span) * (props.height - 6)] as const)
})
const line = computed(() => pts.value.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''))
const area = computed(() => `${line.value}L${W},${props.height}L0,${props.height}Z`)
</script>

<template>
  <svg :viewBox="`0 0 ${W} ${height}`" preserveAspectRatio="none" class="block w-full" :style="{ height: `${height}px` }" role="img" :aria-label="label ?? 'Trend'">
    <path :d="area" :fill="color" fill-opacity="0.08" />
    <path :d="line" fill="none" :stroke="color" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
  </svg>
</template>

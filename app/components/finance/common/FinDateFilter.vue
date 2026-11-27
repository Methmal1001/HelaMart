<script setup lang="ts">
import { PRESETS } from '~/lib/finance/dates'

/** Date presets and a custom range, bound to the portal's global period. */
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const f = useFinanceFilters()
const fin = useFinance()
const from = ref(f.range.value.from)
const to = ref(f.range.value.to)
watch(f.range, (r) => {
  from.value = r.from
  to.value = r.to
})
function apply() {
  if (from.value && to.value) f.setCustom(from.value, to.value)
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2" data-testid="date-filter">
    <div class="flex flex-wrap gap-1 rounded-lg border border-fin-line bg-white p-1">
      <button
        v-for="p in PRESETS"
        :key="p.id"
        type="button"
        class="h-7 rounded-md px-2.5 text-xs font-semibold transition"
        :class="f.preset.value === p.id ? 'bg-fin-navy text-white' : 'text-fin-muted hover:bg-fin-bg hover:text-fin-ink'"
        :aria-pressed="f.preset.value === p.id"
        :data-testid="`preset-${p.id}`"
        @click="f.setPreset(p.id)"
      >{{ p.label }}</button>
    </div>
    <div v-if="f.preset.value === 'custom'" class="flex flex-wrap items-center gap-1.5">
      <input v-model="from" type="date" class="fin-field h-8 w-[9.5rem] text-xs" :min="fin.ds.value.start" :max="fin.ds.value.end" aria-label="From date">
      <span class="text-xs text-fin-muted">to</span>
      <input v-model="to" type="date" class="fin-field h-8 w-[9.5rem] text-xs" :min="fin.ds.value.start" :max="fin.ds.value.end" aria-label="To date">
      <button type="button" class="fin-btn-primary h-8 px-3 text-xs" @click="apply">Apply</button>
    </div>
    <span v-if="!compact" class="text-xs text-fin-muted">{{ f.rangeText.value }} · compared with {{ f.previousText.value }}</span>
  </div>
</template>

<script setup lang="ts">
import { money } from '~/lib/finance/format'

/** A chart in a card with a Chart / Table switch (the table is the accessible view of the same data). */
const props = defineProps<{ title: string; subtitle?: string; table?: { columns: string[]; rows: (string | number)[][]; money?: boolean } }>()
const view = ref<'chart' | 'table'>('chart')
const cell = (v: string | number) => (typeof v === 'number' ? (props.table?.money === false ? v.toLocaleString('en-LK') : money(v)) : v)
</script>

<template>
  <FinCard :title="title" :subtitle="subtitle">
    <template #actions>
      <slot name="actions" />
      <div v-if="table" class="flex rounded-md border border-fin-line p-0.5 text-[0.7rem] font-semibold" role="group" aria-label="View">
        <button type="button" class="rounded px-2 py-0.5" :class="view === 'chart' ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="view = 'chart'">Chart</button>
        <button type="button" class="rounded px-2 py-0.5" :class="view === 'table' ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="view = 'table'">Table</button>
      </div>
    </template>
    <slot v-if="view === 'chart' || !table" />
    <div v-else class="max-h-72 overflow-auto">
      <table class="w-full text-xs">
        <thead class="sticky top-0 bg-white">
          <tr class="border-b border-fin-line text-left text-fin-muted">
            <th v-for="(c, i) in table.columns" :key="c" class="px-2 py-1.5 font-semibold" :class="i ? 'text-right' : ''">{{ c }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, ri) in table.rows" :key="ri" class="border-b border-fin-line/60">
            <td v-for="(v, i) in r" :key="i" class="px-2 py-1.5" :class="i ? 'text-right tabular-nums' : 'text-fin-ink'">{{ cell(v) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </FinCard>
</template>

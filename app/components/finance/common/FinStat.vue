<script setup lang="ts">
/** A compact figure: label over value, with an optional note. */
defineProps<{ label: string; value: string; note?: string; tone?: 'good' | 'bad' | 'warn' }>()
</script>

<template>
  <div class="min-w-0 rounded-lg border border-fin-line bg-white px-3.5 py-3">
    <p class="truncate text-[0.7rem] font-semibold text-fin-muted">{{ label }}</p>
    <p class="mt-0.5 truncate text-base font-bold text-fin-ink tabular-nums" :class="{ 'text-fin-good': tone === 'good', 'text-fin-bad': tone === 'bad', 'text-fin-warn': tone === 'warn' }" :title="value">{{ value }}</p>
    <p v-if="note" class="mt-0.5 truncate text-[0.68rem] text-fin-muted" :title="note">{{ note }}</p>
  </div>
</template>

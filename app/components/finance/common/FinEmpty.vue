<script setup lang="ts">
/** Empty or error state. */
withDefaults(defineProps<{ title: string; body?: string; icon?: string; tone?: 'empty' | 'error' }>(), { icon: 'inbox', tone: 'empty' })
</script>

<template>
  <div class="flex flex-col items-center px-6 py-10 text-center" :role="tone === 'error' ? 'alert' : undefined">
    <span class="grid size-11 place-items-center rounded-full" :class="tone === 'error' ? 'bg-[#FDECEA] text-fin-bad' : 'bg-fin-bg text-fin-muted'"><FinIcon :name="tone === 'error' ? 'alert' : icon" :size="20" /></span>
    <p class="mt-3 text-sm font-bold text-fin-ink">{{ title }}</p>
    <p v-if="body" class="mt-1 max-w-sm text-xs text-fin-muted">{{ body }}</p>
    <div v-if="$slots.default" class="mt-4"><slot /></div>
  </div>
</template>

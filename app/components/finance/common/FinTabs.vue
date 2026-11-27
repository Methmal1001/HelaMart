<script setup lang="ts">
/** Underlined tabs; scrolls sideways on small screens. */
const model = defineModel<string>({ required: true })
defineProps<{ tabs: { id: string; label: string; count?: number; icon?: string }[] }>()
</script>

<template>
  <div class="-mx-1 mb-4 overflow-x-auto border-b border-fin-line" role="tablist">
    <div class="flex min-w-max gap-1 px-1">
      <button
        v-for="t in tabs"
        :key="t.id"
        type="button"
        role="tab"
        :aria-selected="model === t.id"
        class="-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold transition"
        :class="model === t.id ? 'border-fin-blue text-fin-blue' : 'border-transparent text-fin-muted hover:text-fin-ink'"
        :data-testid="`tab-${t.id}`"
        @click="model = t.id"
      >
        <FinIcon v-if="t.icon" :name="t.icon" :size="15" />{{ t.label }}
        <span v-if="t.count !== undefined" class="rounded-full px-1.5 text-[0.68rem] tabular-nums" :class="model === t.id ? 'bg-fin-blue-50' : 'bg-fin-bg'">{{ t.count }}</span>
      </button>
    </div>
  </div>
</template>

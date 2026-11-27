<script setup lang="ts">
/** Finance card: optional title row with actions, then content. */
withDefaults(defineProps<{ title?: string; subtitle?: string; pad?: boolean; icon?: string }>(), { pad: true })
</script>

<template>
  <section class="fin-card min-w-0">
    <header v-if="title || $slots.actions" class="flex flex-wrap items-start gap-x-3 gap-y-2 border-b border-fin-line px-4 py-3 sm:px-5">
      <div class="min-w-0 flex-1">
        <h2 class="flex items-center gap-2 text-sm font-bold text-fin-ink">
          <FinIcon v-if="icon" :name="icon" :size="16" class="text-fin-muted" />{{ title }}
        </h2>
        <p v-if="subtitle" class="mt-0.5 text-xs text-fin-muted">{{ subtitle }}</p>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2"><slot name="actions" /></div>
    </header>
    <div :class="pad ? 'p-4 sm:p-5' : ''"><slot /></div>
    <footer v-if="$slots.footer" class="border-t border-fin-line px-4 py-2.5 text-xs sm:px-5"><slot name="footer" /></footer>
  </section>
</template>

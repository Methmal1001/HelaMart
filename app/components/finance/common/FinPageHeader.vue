<script setup lang="ts">
/** Page title, description and page-level actions. Breadcrumbs are drawn by the layout. */
defineProps<{ title: string; description?: string; icon?: string }>()
</script>

<template>
  <div class="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3">
    <div class="min-w-0 flex-1">
      <h1 class="flex items-center gap-2.5 text-xl font-bold tracking-tight text-fin-ink sm:text-2xl">
        <span v-if="icon" class="grid size-9 shrink-0 place-items-center rounded-lg bg-fin-blue-50 text-fin-blue"><FinIcon :name="icon" :size="18" /></span>
        {{ title }}
      </h1>
      <p v-if="description" class="mt-1 max-w-3xl text-sm text-fin-muted">{{ description }}</p>
    </div>
    <div v-if="$slots.default" class="flex flex-wrap items-center gap-2"><slot /></div>
  </div>
</template>

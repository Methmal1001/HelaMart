<script setup lang="ts">
/** Section navigation between a module's pages. */
defineProps<{ links: { to: string; label: string; icon?: string }[] }>()
const route = useRoute()
</script>

<template>
  <nav class="-mx-1 mb-5 overflow-x-auto" aria-label="Section">
    <div class="flex min-w-max gap-1.5 px-1">
      <NuxtLink
        v-for="l in links"
        :key="l.to"
        :to="l.to"
        class="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[0.8rem] font-semibold transition"
        :class="route.path === l.to ? 'bg-fin-navy text-white' : 'border border-fin-line bg-white text-fin-ink hover:bg-fin-bg'"
      >
        <FinIcon v-if="l.icon" :name="l.icon" :size="14" />{{ l.label }}
      </NuxtLink>
    </div>
  </nav>
</template>

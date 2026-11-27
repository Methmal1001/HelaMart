<script setup lang="ts">
/** Right-hand detail panel (full width on phones). */
const open = defineModel<boolean>({ required: true })
defineProps<{ title: string; subtitle?: string }>()
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) open.value = false
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <Transition enter-active-class="transition duration-200" enter-from-class="opacity-0" leave-active-class="transition duration-150" leave-to-class="opacity-0">
      <div v-if="open" class="fin-root fixed inset-0 z-[65] bg-fin-ink/35" @mousedown.self="open = false">
        <aside class="absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col bg-white shadow-2xl" role="dialog" aria-modal="true" :aria-label="title">
          <header class="flex items-start gap-3 border-b border-fin-line px-5 py-4">
            <div class="min-w-0 flex-1">
              <h2 class="truncate text-base font-bold text-fin-ink">{{ title }}</h2>
              <p v-if="subtitle" class="mt-0.5 text-xs text-fin-muted">{{ subtitle }}</p>
            </div>
            <slot name="actions" />
            <button type="button" class="grid size-8 place-items-center rounded-lg text-fin-muted hover:bg-fin-bg" aria-label="Close" @click="open = false"><FinIcon name="x" :size="18" /></button>
          </header>
          <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4"><slot /></div>
          <footer v-if="$slots.footer" class="flex flex-wrap justify-end gap-2 border-t border-fin-line bg-fin-bg/60 px-5 py-3"><slot name="footer" /></footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

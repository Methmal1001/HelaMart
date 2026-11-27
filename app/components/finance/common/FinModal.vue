<script setup lang="ts">
/** Dialog with a title, scrollable body and footer actions. Escape or the backdrop closes it. */
const open = defineModel<boolean>({ required: true })
withDefaults(defineProps<{ title: string; subtitle?: string; size?: 'sm' | 'md' | 'lg' | 'xl' }>(), { size: 'md' })
const W: Record<string, string> = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' }
const panel = ref<HTMLElement | null>(null)
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) open.value = false
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
watch(open, (o) => o && nextTick(() => panel.value?.focus()))
</script>

<template>
  <Teleport to="body">
    <Transition enter-active-class="transition duration-150" enter-from-class="opacity-0" leave-active-class="transition duration-100" leave-to-class="opacity-0">
      <div v-if="open" class="fin-root fixed inset-0 z-[70] flex items-end justify-center bg-fin-ink/45 sm:items-center sm:p-4" @mousedown.self="open = false">
        <div ref="panel" tabindex="-1" role="dialog" aria-modal="true" :aria-label="title" class="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl outline-none sm:rounded-xl" :class="W[size]">
          <header class="flex items-start gap-3 border-b border-fin-line px-5 py-4">
            <div class="min-w-0 flex-1">
              <h2 class="text-base font-bold text-fin-ink">{{ title }}</h2>
              <p v-if="subtitle" class="mt-0.5 text-xs text-fin-muted">{{ subtitle }}</p>
            </div>
            <button type="button" class="grid size-8 place-items-center rounded-lg text-fin-muted hover:bg-fin-bg" aria-label="Close" @click="open = false"><FinIcon name="x" :size="18" /></button>
          </header>
          <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4"><slot /></div>
          <footer v-if="$slots.footer" class="flex flex-wrap items-center justify-end gap-2 border-t border-fin-line bg-fin-bg/60 px-5 py-3"><slot name="footer" /></footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

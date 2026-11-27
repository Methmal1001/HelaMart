<script setup lang="ts">
/** The portal's one confirmation dialog (see useFinanceUi().confirm). */
const { confirmState } = useFinanceUi()
const reason = ref('')
const open = computed({
  get: () => !!confirmState.value,
  set: (v) => {
    if (!v) finish(false)
  },
})
watch(confirmState, () => (reason.value = ''))
function finish(ok: boolean) {
  const s = confirmState.value
  if (!s) return
  confirmState.value = null
  s.resolve(ok ? reason.value.trim() : false)
}
const blocked = computed(() => !!confirmState.value?.reason?.required && !reason.value.trim())
</script>

<template>
  <FinModal v-model="open" :title="confirmState?.title ?? ''" size="sm">
    <p v-if="confirmState?.body" class="text-sm text-fin-muted">{{ confirmState.body }}</p>
    <label v-if="confirmState?.reason" class="mt-3 block">
      <span class="fin-label">{{ confirmState.reason.label }}<span v-if="confirmState.reason.required" class="text-fin-bad"> *</span></span>
      <textarea v-model="reason" rows="3" class="fin-field h-auto py-2" :placeholder="confirmState.reason.placeholder" data-testid="confirm-reason" />
    </label>
    <template #footer>
      <button type="button" class="fin-btn-ghost" @click="finish(false)">Cancel</button>
      <button type="button" :class="confirmState?.tone === 'danger' ? 'fin-btn-danger' : 'fin-btn-primary'" :disabled="blocked" data-testid="confirm-ok" @click="finish(true)">{{ confirmState?.confirmLabel ?? 'Confirm' }}</button>
    </template>
  </FinModal>
</template>

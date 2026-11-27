<script setup lang="ts">
/** A status pill: tone from the status word, always with a label and a shape (never colour alone). */
const props = defineProps<{ status: string; size?: 'sm' | 'md' }>()

const GOOD = ['Paid', 'Approved', 'Completed', 'Reconciled', 'Matched', 'Settled', 'Collected', 'Posted', 'Closed', 'Won', 'Active', 'Success', 'Captured', 'Authorized', 'Balanced', 'On Track', 'Enabled', 'Under Budget']
const WARN = ['Pending', 'Partially Paid', 'Partially Matched', 'Pending Review', 'Processing', 'Pending Approval', 'Under Review', 'Evidence Submitted', 'In Progress', 'Variance', 'Partially Refunded', 'Partially Returned', 'Not captured', 'Open', 'Short collected', 'Due Soon', 'Near Limit', 'Scheduled', 'Pending Settlement']
const BAD = ['Overdue', 'Failed', 'Rejected', 'Unmatched', 'Discrepancy Detected', 'Lost', 'Declined', 'Payment Failed', 'Returned to Store', 'Over Budget', 'Out of Balance', 'Blocked', 'Duplicate', 'Missing Settlement', 'Amount Difference']
const INFO = ['Unpaid', 'Draft', 'Current']
const tone = computed(() => (GOOD.includes(props.status) ? 'good' : WARN.includes(props.status) ? 'warn' : BAD.includes(props.status) ? 'bad' : INFO.includes(props.status) ? 'info' : 'neutral'))
const CLS: Record<string, string> = {
  good: 'bg-[#E8F5EE] text-[#0F5F3A] ring-[#B9E2CB]',
  warn: 'bg-[#FDF3E4] text-[#8A4B06] ring-[#F2D3A6]',
  bad: 'bg-[#FDECEA] text-[#9B1C14] ring-[#F5C2BD]',
  info: 'bg-fin-blue-50 text-[#1F4690] ring-[#C9D7F2]',
  neutral: 'bg-[#F1F3F6] text-[#4A5568] ring-[#DDE2E9]',
}
</script>

<template>
  <span class="inline-flex items-center gap-1.5 rounded-full font-semibold whitespace-nowrap ring-1 ring-inset" :class="[CLS[tone], size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[0.7rem]']">
    <svg v-if="tone === 'good'" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5.2 4.1 7.3 8 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
    <svg v-else-if="tone === 'bad'" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 3l4 4M7 3 3 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
    <svg v-else-if="tone === 'warn'" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="3.4" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M5 3.4V5l1 .8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" /></svg>
    <span v-else class="size-1.5 rounded-full bg-current" aria-hidden="true" />
    {{ status }}
  </span>
</template>

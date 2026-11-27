/**
 * Finance portal UI helpers: toasts (the app's toast stack), a promise-based confirm dialog
 * (optionally asking for a reason), and the transaction detail drawer.
 */
export interface ConfirmRequest {
  title: string
  body?: string
  confirmLabel?: string
  tone?: 'default' | 'danger'
  /** Ask for a reason (e.g. rejection); the promise resolves with it. */
  reason?: { label: string; required: boolean; placeholder?: string }
}
const confirmState = ref<(ConfirmRequest & { resolve: (v: string | false) => void }) | null>(null)
const drawer = ref<{ kind: 'order'; id: string } | null>(null)
/** Label for the last breadcrumb on detail pages (e.g. a supplier's name). */
const crumb = ref('')

export function useFinanceUi() {
  const { show } = useToasts()
  return {
    crumb,
    toast: (message: string) => show(message, 'success', 3200),
    info: (message: string) => show(message, 'default', 3200),
    error: (message: string) => show(message, 'error', 4200),
    confirmState,
    /** Resolves to false when cancelled, otherwise to the reason ('' when none was asked). */
    confirm(req: ConfirmRequest) {
      return new Promise<string | false>((resolve) => {
        confirmState.value = { ...req, resolve }
      })
    },
    drawer,
    openOrder: (id: string) => (drawer.value = { kind: 'order', id }),
    closeDrawer: () => (drawer.value = null),
  }
}

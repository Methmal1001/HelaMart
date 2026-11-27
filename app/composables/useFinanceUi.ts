import { CRUMBS } from '~/lib/finance/nav'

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

const RETURN_KEY = 'helamart:finance-return'
/** The admin page someone opened the finance portal from (this tab only). */
export function rememberAdminReturn(path: string) {
  try {
    sessionStorage.setItem(RETURN_KEY, path)
  } catch {
    /* private mode */
  }
}
/** Where "Back to HelaMart Admin" goes, with a readable name for that page. */
export function adminReturn() {
  let path = '/admin'
  try {
    const saved = sessionStorage.getItem(RETURN_KEY)
    if (saved && saved.startsWith('/admin') && !saved.startsWith('//')) path = saved
  } catch {
    /* private mode */
  }
  const seg = path.split('?')[0]!.replace(/^\/admin\/?/, '').split('/')[0] ?? ''
  const label = seg ? seg.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : 'Dashboard'
  return { path, label }
}

const FIN_RETURN_KEY = 'helamart:admin-return-finance'
/** The finance page someone left for an admin page (this tab only). */
export function rememberFinanceReturn(path: string) {
  try {
    sessionStorage.setItem(FIN_RETURN_KEY, path)
  } catch {
    /* private mode */
  }
}
/** Where "Back to Finance Portal" goes, with a readable name for that page. */
export function financeReturn() {
  let path = '/finance'
  try {
    const saved = sessionStorage.getItem(FIN_RETURN_KEY)
    if (saved && (saved === '/finance' || saved.startsWith('/finance/') || saved.startsWith('/finance?'))) path = saved
  } catch {
    /* private mode */
  }
  const parts = path.split('?')[0]!.split('/').filter(Boolean).slice(1)
  const last = parts[parts.length - 1]
  const label = last ? CRUMBS[last] ?? CRUMBS[parts[0]!] ?? 'Finance' : 'Finance Overview'
  return { path, label }
}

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

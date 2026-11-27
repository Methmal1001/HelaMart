import { api } from '../http'
import type { ApiAccessLogEntry, ApiDirectoryPerson, ApiFinanceMember, FinanceSnapshot } from './contract'

/**
 * Finance portal API client (see ./contract.ts). The portal uses live data from the HelaMart API by default;
 * sample data only when chosen (NUXT_PUBLIC_FINANCE_DATA=sample, the "Use sample data" button, or no API at all).
 */
const BASE = '/admin/finance'
const SAMPLE_KEY = 'helamart:finance-data'

export type FinanceDataMode = 'api' | 'sample'
export function financeDataMode(): FinanceDataMode {
  try {
    if (sessionStorage.getItem(SAMPLE_KEY) === 'sample') return 'sample'
  } catch {
    /* ignore */
  }
  const cfg = useRuntimeConfig().public as { financeData?: string; apiBase?: string }
  if (cfg.financeData === 'sample') return 'sample'
  return cfg.apiBase ? 'api' : 'sample'
}
/** Switch this tab to sample data (or back to live). */
export function setFinanceDataMode(mode: FinanceDataMode) {
  try {
    if (mode === 'sample') sessionStorage.setItem(SAMPLE_KEY, 'sample')
    else sessionStorage.removeItem(SAMPLE_KEY)
  } catch {
    /* ignore */
  }
}

export const getSnapshot = (token: string, from: string, to: string) =>
  api<FinanceSnapshot>(`${BASE}/snapshot`, { token, query: { from, to }, timeoutMs: 60000 })

/** Sends a command (path relative to /admin/finance). */
export function command(token: string, method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) {
  return api<unknown>(`${BASE}${path}`, { method, token, body, timeoutMs: 30000 })
}

export const listMembers = (token: string) => api<ApiFinanceMember[]>(`${BASE}/team/members`, { token })
export const listDirectory = (token: string) => api<ApiDirectoryPerson[]>(`${BASE}/team/directory`, { token })
export const listAccessLog = (token: string) => api<ApiAccessLogEntry[]>(`${BASE}/team/access-log`, { token })

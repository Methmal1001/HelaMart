import type { FinRole } from '~/types/finance'
import { ROLE_IDS } from '~/data/admin/permissions'
import { FIN_PERMISSIONS, FIN_ROLES, ROLE_RANK, type FinPermission } from '~/data/finance/access'

/**
 * Who may use the finance portal, and for what.
 *
 *  - Identity is the signed-in HelaMart back-office account (same session as /admin).
 *  - The platform Super Admin has every finance permission and the Finance Controller's approval authority.
 *  - Anyone else needs a finance membership: a finance role (approval limits) and the exact
 *    permissions granted to them. Members holding "Manage finance team" can grant access to
 *    colleagues, but only permissions they hold themselves and only below their own finance role.
 *
 * PROTOTYPE: memberships are kept in this browser (localStorage) because the HelaMart API has no
 * finance endpoints yet. The same rules must be enforced by the API before production use.
 */
export interface FinanceMember {
  id: string
  staffId: string | null
  name: string
  email: string
  title: string
  role: FinRole
  permissions: FinPermission[]
  status: 'active' | 'suspended'
  grantedBy: string
  grantedAt: number
  updatedBy: string
  updatedAt: number
}
export interface AccessLogEntry { id: string; ts: number; actor: string; action: string; target: string; detail: string }

const KEY = 'helamart:finance-access:v1'
const members = ref<FinanceMember[]>([])
const log = ref<AccessLogEntry[]>([])
let loaded = false

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ members: members.value, log: log.value.slice(0, 300) }))
  } catch {
    /* private mode: this visit only */
  }
}
function readStore() {
  try {
    const raw = localStorage.getItem(KEY)
    const v = raw ? (JSON.parse(raw) as { members?: FinanceMember[]; log?: AccessLogEntry[] }) : {}
    members.value = (v.members ?? []).map((m) => ({ ...m, permissions: m.permissions.filter((p) => FIN_PERMISSIONS.includes(p)) }))
    log.value = v.log ?? []
  } catch {
    members.value = []
    log.value = []
  }
}
function ensureLoaded() {
  if (loaded || import.meta.server) return
  loaded = true
  readStore()
  // Changes made in another tab (e.g. a manager editing your access) apply here at once.
  window.addEventListener('storage', (e) => e.key === KEY && readStore())
}

export function useFinanceAccess() {
  ensureLoaded()
  const auth = useAdminAuth()
  const staff = computed(() => auth.user.value)
  const isPlatformStaff = computed(() => !!staff.value && staff.value.tenantId === null)
  const isSuperAdmin = computed(() => isPlatformStaff.value && staff.value?.roleId === ROLE_IDS.superAdmin)
  const member = computed(() => {
    const s = staff.value
    if (!s) return null
    return members.value.find((m) => m.staffId === s.id) ?? members.value.find((m) => m.email.toLowerCase() === s.email.toLowerCase()) ?? null
  })
  const active = computed(() => !!member.value && member.value.status === 'active' && isPlatformStaff.value)
  const permissions = computed<Set<FinPermission>>(() => new Set(isSuperAdmin.value ? FIN_PERMISSIONS : active.value ? member.value!.permissions : []))
  const hasAccess = computed(() => permissions.value.size > 0)
  /** Approval authority: the Super Admin acts with the Controller's limits. */
  const role = computed<FinRole>(() => (isSuperAdmin.value ? 'Finance Controller' : member.value?.role ?? 'Finance Officer'))
  const rank = computed(() => (isSuperAdmin.value ? 4 : active.value ? ROLE_RANK[member.value!.role] : 0))
  const can = (...p: FinPermission[]) => p.every((x) => permissions.value.has(x))
  const canAny = (...p: FinPermission[]) => p.some((x) => permissions.value.has(x))
  const actor = computed(() => (staff.value ? `${staff.value.name}${isSuperAdmin.value ? ' (Super Admin)' : ''}` : 'Unknown'))

  // ---- managing the finance team
  const canManageTeam = computed(() => can('fin.team.manage'))
  const assignableRoles = computed(() => FIN_ROLES.filter((r) => ROLE_RANK[r] < rank.value))
  const grantable = computed(() => FIN_PERMISSIONS.filter((p) => permissions.value.has(p)))
  /** You can manage people below your finance role (the Super Admin manages everyone), never yourself. */
  const manageable = (m: FinanceMember) => canManageTeam.value && m.id !== member.value?.id && (isSuperAdmin.value || ROLE_RANK[m.role] < rank.value)

  function record(action: string, target: string, detail: string) {
    log.value = [{ id: `FA-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, ts: Date.now(), actor: actor.value, action, target, detail }, ...log.value]
  }
  function check(m: FinanceMember | null, roleWanted: FinRole, perms: FinPermission[]): string {
    if (!canManageTeam.value) return "You don't have permission to manage the finance team."
    if (m && !manageable(m)) return `You can't change ${m.name}'s access.`
    if (!isSuperAdmin.value && !assignableRoles.value.includes(roleWanted)) return `You can only give roles below your own (${role.value}).`
    const extra = perms.filter((p) => !permissions.value.has(p) && !(m?.permissions.includes(p)))
    if (extra.length) return "You can only grant permissions you hold yourself."
    return ''
  }

  function grant(input: { staffId: string | null; name: string; email: string; title: string; role: FinRole; permissions: FinPermission[] }): string {
    const email = input.email.trim().toLowerCase()
    if (!input.name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Enter the person’s name and work email.'
    if (members.value.some((m) => (input.staffId && m.staffId === input.staffId) || m.email.toLowerCase() === email)) return 'This person already has finance access — edit it instead.'
    if (staff.value && (input.staffId === staff.value.id || email === staff.value.email.toLowerCase())) return 'You can’t grant access to yourself.'
    if (!input.permissions.length) return 'Choose at least one permission.'
    const err = check(null, input.role, input.permissions)
    if (err) return err
    const now = Date.now()
    members.value = [{ id: `FM-${now.toString(36)}`, staffId: input.staffId, name: input.name.trim(), email, title: input.title.trim(), role: input.role, permissions: [...new Set(input.permissions)], status: 'active', grantedBy: actor.value, grantedAt: now, updatedBy: actor.value, updatedAt: now }, ...members.value]
    record('Granted finance access', input.name.trim(), `${input.role} · ${input.permissions.length} permissions`)
    persist()
    return ''
  }
  function update(id: string, patch: { role: FinRole; permissions: FinPermission[] }): string {
    const m = members.value.find((x) => x.id === id)
    if (!m) return 'Member not found.'
    // Permissions you don't hold stay exactly as they were.
    const kept = m.permissions.filter((p) => !permissions.value.has(p))
    const next = [...new Set([...kept, ...patch.permissions.filter((p) => permissions.value.has(p))])]
    if (!next.length) return 'Choose at least one permission, or remove the person instead.'
    const err = check(m, patch.role, next)
    if (err) return err
    const added = next.filter((p) => !m.permissions.includes(p)).length
    const removed = m.permissions.filter((p) => !next.includes(p)).length
    const before = m.role
    members.value = members.value.map((x) => (x.id === id ? { ...x, role: patch.role, permissions: next, updatedBy: actor.value, updatedAt: Date.now() } : x))
    record('Changed finance access', m.name, `${before === patch.role ? patch.role : `${before} → ${patch.role}`} · +${added} / −${removed} permissions`)
    persist()
    return ''
  }
  function setStatus(id: string, status: FinanceMember['status']): string {
    const m = members.value.find((x) => x.id === id)
    if (!m) return 'Member not found.'
    if (!manageable(m)) return `You can't change ${m.name}'s access.`
    members.value = members.value.map((x) => (x.id === id ? { ...x, status, updatedBy: actor.value, updatedAt: Date.now() } : x))
    record(status === 'active' ? 'Restored finance access' : 'Suspended finance access', m.name, status)
    persist()
    return ''
  }
  function remove(id: string): string {
    const m = members.value.find((x) => x.id === id)
    if (!m) return 'Member not found.'
    if (!manageable(m)) return `You can't remove ${m.name}.`
    members.value = members.value.filter((x) => x.id !== id)
    record('Removed finance access', m.name, `${m.role} · ${m.permissions.length} permissions revoked`)
    persist()
    return ''
  }

  return { staff, isPlatformStaff, isSuperAdmin, member, permissions, hasAccess, role, rank, can, canAny, actor, members, log, canManageTeam, assignableRoles, grantable, manageable, grant, update, setStatus, remove }
}

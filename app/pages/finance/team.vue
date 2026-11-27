<script setup lang="ts">
import type { FinRole } from '~/types/finance'
import type { StaffView } from '~/types/admin'
import type { FinanceMember } from '~/composables/useFinanceAccess'
import type { Column } from '~/lib/finance/table'
import { FIN_PERMISSION_GROUPS, FIN_PERMISSIONS, FIN_PRESETS, finPermissionLabel, ROLE_RANK, type FinPermission } from '~/data/finance/access'
import { APPROVAL_LIMITS } from '~/data/finance/governance'
import { ROLE_IDS } from '~/data/admin/permissions'
import { listTeam } from '~/services/admin/common'
import { listDirectory } from '~/services/finance/financeApi'
import { fdatetime } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Team & Access' })

const fin = useFinance()
const access = useFinanceAccess()
const auth = useAdminAuth()
const ui = useFinanceUi()

// Head-office people who can be granted access. Live: GET /admin/finance/team/directory (and the team itself
// from the API). Sample mode: the admin team list (needs the platform staff permission; otherwise add by email).
interface Person { id: string; name: string; email: string; title: string; roleName: string; roleId?: string }
const directory = ref<Person[]>([])
const directoryError = ref('')
const loadingDir = ref(true)
const teamError = ref('')
onMounted(async () => {
  if (access.live()) {
    try {
      await access.loadTeam()
    } catch (e) {
      teamError.value = e instanceof Error ? e.message : 'The finance team could not be loaded.'
    }
  }
  try {
    directory.value = access.live()
      ? await auth.call(listDirectory)
      : (await auth.call(listTeam)).filter((s: StaffView) => s.tenantId === null && s.status === 'active')
  } catch {
    directoryError.value = 'The head-office directory isn’t available to your account — add people by the email of their HelaMart back-office login.'
  } finally {
    loadingDir.value = false
  }
})

const rows = computed(() => access.members.value)
const stats = computed(() => ({
  total: rows.value.length,
  active: rows.value.filter((m) => m.status === 'active').length,
  suspended: rows.value.filter((m) => m.status === 'suspended').length,
  managers: rows.value.filter((m) => m.permissions.includes('fin.team.manage')).length,
}))
const cols: Column<FinanceMember>[] = [
  { key: 'name', label: 'Member', value: (m) => `${m.name} ${m.email}` },
  { key: 'role', label: 'Finance role' },
  { key: 'permissions', label: 'Permissions', value: (m) => m.permissions.length, format: 'number' },
  { key: 'sections', label: 'Sections', value: (m) => FIN_PERMISSION_GROUPS.filter((g) => g.permissions.some((p) => m.permissions.includes(p.id))).map((g) => g.label).join(', ') },
  { key: 'status', label: 'Status', value: (m) => (m.status === 'active' ? 'Active' : 'Suspended'), format: 'status' },
  { key: 'grantedBy', label: 'Granted by', hidden: true },
  { key: 'updatedAt', label: 'Last change', format: 'datetime' },
]

// ---------------------------------------------------------------- editor
const open = ref(false)
const editing = ref<FinanceMember | null>(null)
const form = reactive({ staffId: '' as string, name: '', email: '', title: '', role: 'Finance Officer' as FinRole, permissions: [] as FinPermission[] })
const error = ref('')
const pickable = computed(() => directory.value.filter((s) => s.id !== access.staff.value?.id && s.roleId !== ROLE_IDS.superAdmin && !access.members.value.some((m) => m.staffId === s.id || m.email.toLowerCase() === s.email.toLowerCase())))
const roles = computed(() => (access.isSuperAdmin.value ? (['Finance Officer', 'Finance Manager', 'Finance Controller'] as FinRole[]) : access.assignableRoles.value))
const presets = computed(() => FIN_PRESETS.filter((p) => roles.value.includes(p.role)))
const canGrant = (p: FinPermission) => access.permissions.value.has(p)

function startNew() {
  editing.value = null
  Object.assign(form, { staffId: '', name: '', email: '', title: '', role: roles.value[0] ?? 'Finance Officer', permissions: [] })
  error.value = ''
  open.value = true
}
function startEdit(m: FinanceMember) {
  editing.value = m
  Object.assign(form, { staffId: m.staffId ?? '', name: m.name, email: m.email, title: m.title, role: m.role, permissions: [...m.permissions] })
  error.value = ''
  open.value = true
}
watch(() => form.staffId, (id) => {
  const s = directory.value.find((x) => x.id === id)
  if (s && !editing.value) Object.assign(form, { name: s.name, email: s.email, title: s.title })
})
function applyPreset(id: string) {
  const p = FIN_PRESETS.find((x) => x.id === id)
  if (!p) return
  form.role = p.role
  form.permissions = p.permissions.filter(canGrant)
}
function toggle(p: FinPermission) {
  if (!canGrant(p)) return
  const on = form.permissions.includes(p)
  let next = on ? form.permissions.filter((x) => x !== p) : [...form.permissions, p]
  // Acting in a section needs seeing it: ticking "manage" adds "view"; clearing "view" clears its actions.
  const section = p.split('.')[1]
  const view = `fin.${section}.view` as FinPermission
  if (!on && !p.endsWith('.view') && FIN_PERMISSIONS.includes(view) && canGrant(view) && !next.includes(view)) next.push(view)
  if (on && p.endsWith('.view')) next = next.filter((x) => x.split('.')[1] !== section)
  form.permissions = next
}
function toggleGroup(ids: FinPermission[]) {
  const grantable = ids.filter(canGrant)
  const all = grantable.every((p) => form.permissions.includes(p))
  form.permissions = all ? form.permissions.filter((p) => !grantable.includes(p)) : [...new Set([...form.permissions, ...grantable])]
}
const lockedHeld = computed(() => (editing.value ? editing.value.permissions.filter((p) => !canGrant(p)) : []))
async function save() {
  error.value = editing.value
    ? await access.update(editing.value.id, { role: form.role, permissions: form.permissions })
    : await access.grant({ staffId: form.staffId || null, name: form.name, email: form.email, title: form.title, role: form.role, permissions: form.permissions })
  if (error.value) return
  fin.audit(editing.value ? 'Changed finance access' : 'Granted finance access', 'Finance Access', form.email, editing.value ? `${editing.value.role} · ${editing.value.permissions.length} perms` : '—', `${form.role} · ${form.permissions.length} perms`)
  fin.touch()
  ui.toast(editing.value ? `${form.name}'s access updated` : `${form.name} can now use HelaMart Finance`)
  open.value = false
}
async function setStatus(m: FinanceMember, status: FinanceMember['status']) {
  const ok = await ui.confirm(status === 'suspended' ? { title: `Suspend ${m.name}?`, body: 'They will be signed out of the finance portal at their next page and see “access suspended”. Their permissions are kept.', tone: 'danger', confirmLabel: 'Suspend access' } : { title: `Restore ${m.name}'s access?`, confirmLabel: 'Restore' })
  if (ok === false) return
  const err = await access.setStatus(m.id, status)
  if (err) return ui.error(err)
  fin.audit(status === 'active' ? 'Restored finance access' : 'Suspended finance access', 'Finance Access', m.email, status === 'active' ? 'Suspended' : 'Active', status === 'active' ? 'Active' : 'Suspended')
  fin.touch()
  ui.toast(status === 'active' ? `${m.name}'s access restored` : `${m.name}'s access suspended`)
}
async function remove(m: FinanceMember) {
  const ok = await ui.confirm({ title: `Remove ${m.name} from finance?`, body: `All ${m.permissions.length} finance permissions are revoked. Their HelaMart back-office account is not affected.`, tone: 'danger', confirmLabel: 'Remove access' })
  if (ok === false) return
  const err = await access.remove(m.id)
  if (err) return ui.error(err)
  fin.audit('Removed finance access', 'Finance Access', m.email, m.role, 'Removed')
  fin.touch()
  ui.toast(`${m.name} removed from the finance team`)
}
const RANK_NOTE = computed(() => (access.isSuperAdmin.value ? 'As Super Admin you can grant any role and every permission.' : `As ${access.role.value} you can manage ${access.assignableRoles.value.join(' and ') || 'no one'} and grant only the ${access.permissions.value.size} permissions you hold.`))
</script>

<template>
  <div>
    <FinPageHeader title="Team & Access" description="Who can use HelaMart Finance and exactly what each person can see and do. People sign in at the HelaMart admin login with their own back-office account." icon="users">
      <button type="button" class="fin-btn-primary" data-testid="grant-access" @click="startNew"><FinIcon name="plus" :size="15" />Grant access</button>
    </FinPageHeader>

    <div class="fin-card mb-4 flex flex-wrap items-center gap-4 p-4">
      <span class="grid size-10 place-items-center rounded-full bg-fin-navy text-sm font-bold text-white">{{ fin.user.value.initials }}</span>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-bold">{{ access.staff.value?.name }} · {{ access.isSuperAdmin.value ? 'Super Admin' : access.role.value }}</p>
        <p class="text-xs text-fin-muted">{{ RANK_NOTE }}</p>
      </div>
      <p class="text-xs text-fin-muted">Approval authority: <b class="text-fin-ink">{{ APPROVAL_LIMITS[access.role.value] }}</b></p>
    </div>

    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <FinStat label="Finance members" :value="String(stats.total)" note="Plus the Super Admin (always full access)" />
      <FinStat label="Active" :value="String(stats.active)" tone="good" />
      <FinStat label="Suspended" :value="String(stats.suspended)" :tone="stats.suspended ? 'warn' : undefined" />
      <FinStat label="Can manage the team" :value="String(stats.managers)" />
    </div>

    <FinCard class="mt-4" title="Finance team" :pad="false">
      <div class="p-4 sm:p-5">
        <FinEmpty v-if="teamError" tone="error" title="Couldn't load the finance team" :body="teamError" />
        <FinEmpty v-else-if="!rows.length" title="No one has finance access yet" body="Grant access to a Finance Manager first; they can then build their own team with the permissions you give them." icon="users">
          <button type="button" class="fin-btn-primary" @click="startNew">Grant access</button>
        </FinEmpty>
        <FinDataTable v-else :rows="rows" :columns="cols" :filters="[{ key: 'role', label: 'Role', options: ['Finance Officer', 'Finance Manager', 'Finance Controller'] }]" row-key="id" title="Finance team" clickable @row-click="(m) => access.manageable(m) && startEdit(m)">
          <template #cell-name="{ row }"><p class="font-semibold">{{ row.name }}</p><p class="text-xs text-fin-muted">{{ row.email }}{{ row.title ? ` · ${row.title}` : '' }}</p></template>
          <template #actions="{ row }">
            <template v-if="access.manageable(row)">
              <button type="button" class="fin-btn-ghost h-7 px-2 text-xs" :data-testid="`edit-${row.email}`" @click="startEdit(row)">Permissions</button>
              <button type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs" @click="setStatus(row, row.status === 'active' ? 'suspended' : 'active')">{{ row.status === 'active' ? 'Suspend' : 'Restore' }}</button>
              <button type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs text-fin-bad" @click="remove(row)">Remove</button>
            </template>
            <span v-else class="text-xs text-fin-muted">{{ row.id === access.member.value?.id ? 'You' : 'Above your role' }}</span>
          </template>
        </FinDataTable>
      </div>
    </FinCard>

    <FinCard class="mt-4" title="Access changes" subtitle="Every grant, change, suspension and removal" :pad="false">
      <FinEmpty v-if="!access.log.value.length" title="No access changes yet" />
      <ul v-else class="max-h-80 divide-y divide-fin-line/70 overflow-y-auto">
        <li v-for="l in access.log.value" :key="l.id" class="flex flex-wrap items-baseline gap-x-2 px-4 py-2.5 text-sm sm:px-5">
          <b>{{ l.actor }}</b><span class="text-fin-muted">{{ l.action.toLowerCase() }}</span><b>{{ l.target }}</b><span class="text-xs text-fin-muted">· {{ l.detail }}</span>
          <span class="ml-auto text-xs text-fin-muted">{{ fdatetime(l.ts) }}</span>
        </li>
      </ul>
    </FinCard>

    <FinModal v-model="open" :title="editing ? `Permissions · ${editing.name}` : 'Grant finance access'" :subtitle="editing ? editing.email : 'Choose a HelaMart back-office account, a finance role and what they may do'" size="xl">
      <div v-if="!editing" class="grid gap-3 sm:grid-cols-2">
        <label v-if="!directoryError" class="sm:col-span-2"><span class="fin-label">Head-office team member</span>
          <select v-model="form.staffId" class="fin-field" :disabled="loadingDir" data-testid="grant-staff">
            <option value="">{{ loadingDir ? 'Loading directory…' : pickable.length ? 'Choose a person…' : 'Everyone already has access — or enter an email below' }}</option>
            <option v-for="s in pickable" :key="s.id" :value="s.id">{{ s.name }} · {{ s.email }} · {{ s.roleName }}</option>
          </select>
        </label>
        <p v-else class="rounded-lg bg-fin-bg p-2.5 text-xs text-fin-muted sm:col-span-2">{{ directoryError }}</p>
        <label><span class="fin-label">Name</span><input v-model="form.name" type="text" class="fin-field" :disabled="!!form.staffId" data-testid="grant-name"></label>
        <label><span class="fin-label">Back-office login email</span><input v-model="form.email" type="email" class="fin-field" :disabled="!!form.staffId" data-testid="grant-email"></label>
        <label class="sm:col-span-2"><span class="fin-label">Job title (optional)</span><input v-model="form.title" type="text" class="fin-field" placeholder="e.g. Accounts Payable Officer"></label>
      </div>

      <div class="mt-4 grid gap-3 sm:grid-cols-[16rem_1fr]">
        <label><span class="fin-label">Finance role (approval limits)</span>
          <select v-model="form.role" class="fin-field" data-testid="grant-role"><option v-for="r in roles" :key="r" :value="r">{{ r }}</option></select>
          <span class="mt-1 block text-[0.7rem] text-fin-muted">{{ APPROVAL_LIMITS[form.role] }}</span>
        </label>
        <div>
          <span class="fin-label">Start from a template</span>
          <div class="flex flex-wrap gap-1.5">
            <button v-for="p in presets" :key="p.id" type="button" class="rounded-lg border border-fin-line px-2.5 py-1.5 text-left text-xs hover:border-fin-blue" :title="p.description" :data-testid="`preset-${p.id}`" @click="applyPreset(p.id)"><b class="block">{{ p.label }}</b><span class="text-fin-muted">{{ p.permissions.filter(canGrant).length }} permissions</span></button>
          </div>
        </div>
      </div>

      <div class="mt-4 flex items-center gap-2">
        <p class="flex-1 text-xs font-bold tracking-wide text-fin-muted uppercase">Permissions for each task · {{ form.permissions.length }} selected</p>
        <button type="button" class="text-xs font-semibold text-fin-blue hover:underline" @click="form.permissions = []">Clear all</button>
      </div>
      <div class="mt-2 grid gap-2.5 md:grid-cols-2">
        <fieldset v-for="g in FIN_PERMISSION_GROUPS" :key="g.id" class="rounded-lg border border-fin-line p-3">
          <legend class="flex w-full items-center gap-2 px-1 text-sm font-bold">
            {{ g.label }}
            <button type="button" class="ml-auto text-[0.68rem] font-semibold text-fin-blue hover:underline" @click="toggleGroup(g.permissions.map((p) => p.id))">{{ g.permissions.filter((p) => canGrant(p.id)).every((p) => form.permissions.includes(p.id)) ? 'None' : 'All' }}</button>
          </legend>
          <label v-for="p in g.permissions" :key="p.id" class="flex items-start gap-2.5 rounded px-1 py-1.5" :class="canGrant(p.id) ? 'cursor-pointer hover:bg-fin-bg' : 'opacity-50'" :title="canGrant(p.id) ? '' : 'You can only grant permissions you hold yourself'">
            <input type="checkbox" class="mt-0.5 accent-fin-blue" :checked="form.permissions.includes(p.id)" :disabled="!canGrant(p.id)" :data-testid="`perm-${p.id}`" @change="toggle(p.id)">
            <span class="min-w-0"><span class="block text-sm" :class="p.sensitive ? 'font-semibold' : ''">{{ p.label }}<span v-if="p.sensitive" class="ml-1.5 rounded bg-[#FDF3E4] px-1 text-[0.6rem] font-bold text-fin-warn uppercase">Sensitive</span></span><span class="block text-[0.7rem] text-fin-muted">{{ p.description }}</span></span>
          </label>
        </fieldset>
      </div>
      <p v-if="lockedHeld.length" class="mt-3 rounded-lg bg-fin-bg p-2.5 text-xs text-fin-muted">Kept unchanged (you don't hold them): {{ lockedHeld.map(finPermissionLabel).join(', ') }}</p>
      <p v-if="form.permissions.includes('fin.team.manage')" class="mt-3 rounded-lg bg-[#FDF3E4] p-2.5 text-xs text-fin-warn">With “Manage finance team” this person can grant their own permissions to people with a lower finance role than {{ form.role }} (ranked {{ ROLE_RANK[form.role] }}).</p>
      <p v-if="error" class="mt-3 rounded-lg bg-[#FDECEA] p-2.5 text-xs text-fin-bad" role="alert">{{ error }}</p>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="open = false">Cancel</button>
        <button type="button" class="fin-btn-primary" data-testid="grant-save" @click="save">{{ editing ? 'Save permissions' : 'Grant access' }}</button>
      </template>
    </FinModal>
  </div>
</template>

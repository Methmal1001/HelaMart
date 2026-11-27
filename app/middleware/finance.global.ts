import { routePermission } from '~/data/finance/access'
import { FIN_NAV } from '~/lib/finance/nav'

/**
 * Guards the finance portal (/finance). Staff sign in at /admin/login with their HelaMart
 * back-office account; the Super Admin has full access, everyone else only the sections they
 * were granted in Finance → Team & Access. Does nothing for the store or /admin.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server || !to.path.startsWith('/finance')) return
  const auth = useAdminAuth()
  await auth.restore()
  if (!auth.isAuthenticated.value) return navigateTo({ path: '/admin/login', query: { redirect: to.fullPath } })
  if (to.path === '/finance/forbidden') return

  const access = useFinanceAccess()
  if (!access.isPlatformStaff.value) return navigateTo({ path: '/finance/forbidden', query: { reason: 'tenant' } })
  if (!access.hasAccess.value) return navigateTo({ path: '/finance/forbidden', query: { reason: access.member.value?.status === 'suspended' ? 'suspended' : 'none' } })

  const needed = routePermission(to.path)
  if (needed && !access.can(needed)) {
    // Opening the portal without the overview permission: go to the first section you can use.
    if (to.path === '/finance') {
      const first = FIN_NAV.flatMap((g) => g.items).find((i) => i.perm && access.can(i.perm))
      if (first) return navigateTo(first.to, { replace: true })
    }
    return navigateTo({ path: '/finance/forbidden', query: { reason: 'section', from: to.fullPath } })
  }
  useFinance().load()
})

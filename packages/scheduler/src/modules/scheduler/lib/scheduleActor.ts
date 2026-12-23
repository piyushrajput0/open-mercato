import type { AwilixContainer } from 'awilix'
import type { AuthContext } from '@open-mercato/shared/lib/auth/server'
import type { ScheduleScopeActor, ScheduleScopeSubject } from './scheduleAccess.js'

type OrganizationPermissionChecker = {
  userHasAllFeatures: (
    userId: string,
    required: readonly string[],
    scope: { tenantId: string | null; organizationId: string | null },
  ) => Promise<boolean>
}

/** The caller as `resolveScheduleAccess` expects it, limited to the organizations its roles allow. */
export async function resolveScheduleActor(
  container: Pick<AwilixContainer, 'resolve'>,
  auth: AuthContext,
  schedule: ScheduleScopeSubject,
  requiredFeatures: readonly string[],
): Promise<ScheduleScopeActor | null> {
  if (!auth || auth.orgId || !schedule.organizationId) return auth
  const isSuperAdmin = auth.isSuperAdmin === true
  const actor = { tenantId: auth.tenantId, orgId: null, isSuperAdmin }
  if (!auth.tenantId) return { ...actor, organizationIds: isSuperAdmin ? null : [] }
  const rbacService = container.resolve<OrganizationPermissionChecker>('rbacService')
  const isAllowed = await rbacService.userHasAllFeatures(auth.sub, requiredFeatures, {
    tenantId: auth.tenantId,
    organizationId: schedule.organizationId,
  })
  return { ...actor, organizationIds: isAllowed ? [schedule.organizationId] : [] }
}

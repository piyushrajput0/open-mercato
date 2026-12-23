import type { AwilixContainer } from 'awilix'
import { resolveCallerOrganizationIds } from '@open-mercato/core/modules/directory/utils/organizationScope'
import type { AuthContext } from '@open-mercato/shared/lib/auth/server'
import type { ScheduleScopeActor, ScheduleScopeSubject } from './scheduleAccess.js'

/** The caller as `resolveScheduleAccess` expects it, limited to the organizations its roles allow. */
export async function resolveScheduleActor(
  container: Pick<AwilixContainer, 'resolve'>,
  auth: AuthContext,
  schedule: ScheduleScopeSubject,
  requiredFeatures: readonly string[],
): Promise<ScheduleScopeActor | null> {
  if (!auth || auth.orgId || !schedule.organizationId) return auth
  return {
    tenantId: auth.tenantId,
    orgId: null,
    isSuperAdmin: auth.isSuperAdmin === true,
    organizationIds: await resolveCallerOrganizationIds({ container, auth, requiredFeatures }),
  }
}

jest.mock('#generated/entities.ids.generated', () => ({
  E: {
    auth: { user: 'auth:user', role: 'auth:role' },
    directory: { organization: 'directory:organization' },
  },
}))

jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: async () => ({
    translate: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}))

import '@open-mercato/core/modules/auth/commands/roles'
import { ApiKey } from '@open-mercato/core/modules/api_keys/data/entities'
import { RoleAcl } from '@open-mercato/core/modules/auth/data/entities'
import type { Role } from '@open-mercato/core/modules/auth/data/entities'
import { commandRegistry } from '@open-mercato/shared/lib/commands/registry'
import type { CommandHandler, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { getEntityIds, registerEntityIds } from '@open-mercato/shared/lib/encryption/entityIds'

const roleId = '11111111-1111-4111-8111-111111111111'
const tenantId = '22222222-2222-4222-8222-222222222222'

function makeRole(): Role {
  return { id: roleId, name: 'Sales lead', tenantId, deletedAt: null } as unknown as Role
}

function getHandler(commandId: string) {
  return commandRegistry.get(commandId) as CommandHandler<Record<string, unknown>, Role>
}

function setup(options: { actorFeatures: string[]; apiKeys?: Array<Partial<ApiKey>>; systemActor?: boolean }) {
  const role = makeRole()
  const updateOrmEntity = jest.fn(async (input: Parameters<DataEngine['updateOrmEntity']>[0]) => {
    const entity = { ...role } as Role
    await (input.apply as (current: Role) => Promise<void> | void)(entity)
    return entity
  })
  const deleteOrmEntity = jest.fn(async () => role)
  const em = {
    findOne: jest.fn(async (entity: unknown) => (
      entity === RoleAcl ? { featuresJson: ['sales.*'], isSuperAdmin: false, organizationsJson: null } : role
    )),
    find: jest.fn(async (entity: unknown) => (entity === ApiKey ? options.apiKeys ?? [] : [])),
    count: jest.fn(async () => 0),
    nativeDelete: jest.fn(async () => 0),
    begin: jest.fn(async () => undefined),
    commit: jest.fn(async () => undefined),
    rollback: jest.fn(async () => undefined),
    flush: jest.fn(async () => undefined),
  }
  const services: Record<string, unknown> = {
    em,
    dataEngine: { updateOrmEntity, deleteOrmEntity, markOrmEntityChange: jest.fn() },
    rbacService: {
      loadAcl: async () => ({ isSuperAdmin: false, features: options.actorFeatures, organizations: null }),
    },
  }
  const ctx = {
    container: { resolve: (token: string) => services[token] },
    auth: options.systemActor ? null : { sub: 'actor-1', tenantId, orgId: null },
    systemActor: options.systemActor,
    tenantId,
    organizationScope: null,
    selectedOrganizationId: null,
    organizationIds: null,
  } as unknown as CommandRuntimeContext
  return { ctx, em, updateOrmEntity, deleteOrmEntity }
}

describe('role delete and rename follow the actor permission ceiling', () => {
  let previousEntityIds: ReturnType<typeof getEntityIds>

  beforeAll(() => {
    previousEntityIds = getEntityIds(false)
    registerEntityIds({ api_keys: { api_key: 'api_keys:api_key' } })
  })

  afterAll(() => {
    registerEntityIds(previousEntityIds)
  })

  it('refuses to delete a role that holds more than the actor', async () => {
    const { ctx, em, deleteOrmEntity } = setup({ actorFeatures: ['auth.roles.manage'] })

    await expect(getHandler('auth.roles.delete').execute({ body: { id: roleId } }, ctx))
      .rejects.toMatchObject({ status: 403 })

    expect(em.nativeDelete).not.toHaveBeenCalled()
    expect(deleteOrmEntity).not.toHaveBeenCalled()
  })

  it('refuses to rename a role that holds more than the actor', async () => {
    const { ctx, updateOrmEntity } = setup({ actorFeatures: ['auth.roles.manage'] })

    await expect(getHandler('auth.roles.update').execute({ id: roleId, name: 'Renamed' }, ctx))
      .rejects.toMatchObject({ status: 403 })

    expect(updateOrmEntity).not.toHaveBeenCalled()
  })

  it('lets an actor who holds the role permissions rename and delete it', async () => {
    const { ctx, updateOrmEntity, deleteOrmEntity } = setup({ actorFeatures: ['auth.roles.manage', 'sales.*'] })

    await getHandler('auth.roles.update').execute({ id: roleId, name: 'Renamed' }, ctx)
    await getHandler('auth.roles.delete').execute({ body: { id: roleId } }, ctx)

    expect(updateOrmEntity).toHaveBeenCalledTimes(1)
    expect(deleteOrmEntity).toHaveBeenCalledTimes(1)
  })

  it('lets a trusted system actor delete the role', async () => {
    const { ctx, deleteOrmEntity } = setup({ actorFeatures: [], systemActor: true })

    await getHandler('auth.roles.delete').execute({ body: { id: roleId } }, ctx)

    expect(deleteOrmEntity).toHaveBeenCalledTimes(1)
  })

  it('refuses to delete a role that an API key uses', async () => {
    const { ctx, deleteOrmEntity } = setup({
      actorFeatures: ['auth.roles.manage', 'sales.*'],
      apiKeys: [{ id: 'key-1', rolesJson: [roleId] }],
    })

    await expect(getHandler('auth.roles.delete').execute({ body: { id: roleId } }, ctx))
      .rejects.toMatchObject({ status: 400, body: { error: 'Role cannot be deleted while API keys use it' } })

    expect(deleteOrmEntity).not.toHaveBeenCalled()
  })

  it('ignores short-lived session keys, which follow the roles of their user', async () => {
    const { ctx, deleteOrmEntity } = setup({
      actorFeatures: ['auth.roles.manage', 'sales.*'],
      apiKeys: [{ id: 'key-1', rolesJson: [roleId], sessionUserId: 'user-1' }],
    })

    await getHandler('auth.roles.delete').execute({ body: { id: roleId } }, ctx)

    expect(deleteOrmEntity).toHaveBeenCalledTimes(1)
  })
})

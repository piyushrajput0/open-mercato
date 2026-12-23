/** @jest-environment node */
import { CustomerUser } from '@open-mercato/core/modules/customer_accounts/data/entities'

const mockGetCustomerAuth = jest.fn()
const mockRequireCustomerFeature = jest.fn()
const mockFindOneWithDecryption = jest.fn()
const mockEm = { findOne: jest.fn() }
const mockSoftDelete = jest.fn()
const mockRevokeAllUserSessions = jest.fn()
const mockInvalidateUserCache = jest.fn()
const mockEmit = jest.fn(async () => undefined)
const mockLoadAcl = jest.fn()
const mockFindWithDecryption = jest.fn()

const mockContainer = {
  resolve: jest.fn((token: string) => {
    if (token === 'em') return mockEm
    if (token === 'customerRbacService') return { loadAcl: mockLoadAcl, invalidateUserCache: mockInvalidateUserCache }
    if (token === 'customerUserService') return { softDelete: mockSoftDelete }
    if (token === 'customerSessionService') return { revokeAllUserSessions: mockRevokeAllUserSessions }
    return null
  }),
}

jest.mock('@open-mercato/core/modules/customer_accounts/lib/customerAuth', () => ({
  getCustomerAuthFromRequest: (req: Request) => mockGetCustomerAuth(req),
  requireCustomerFeature: (...args: unknown[]) => mockRequireCustomerFeature(...args),
}))

jest.mock('@open-mercato/shared/lib/di/container', () => ({
  createRequestContainer: jest.fn(async () => mockContainer),
}))

jest.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findOneWithDecryption: (...args: unknown[]) => mockFindOneWithDecryption(...args),
  findWithDecryption: (...args: unknown[]) => mockFindWithDecryption(...args),
}))

jest.mock('@open-mercato/core/modules/customer_accounts/events', () => ({
  emitCustomerAccountsEvent: (...args: unknown[]) => mockEmit(...args),
}))

import { applyAclFeatureOverrides, resetModuleContractOverridesForTests } from '@open-mercato/shared/modules/overrides'
import { DELETE } from '../users/[id]'

const TENANT_ID = '11111111-1111-4111-8111-111111111111'
const ORG_ID = '22222222-2222-4222-8222-222222222222'
const COMPANY_ID = '33333333-3333-4333-8333-333333333333'
const ACTOR_ID = '44444444-4444-4444-8444-444444444444'
const TARGET_ID = '55555555-5555-4555-8555-555555555555'

describe('portal DELETE /api/customer_accounts/portal/users/[id]', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockGetCustomerAuth.mockResolvedValue({
      sub: ACTOR_ID,
      tenantId: TENANT_ID,
      orgId: ORG_ID,
      customerEntityId: COMPANY_ID,
    })
    mockRequireCustomerFeature.mockResolvedValue(undefined)
    mockLoadAcl.mockResolvedValue({ isPortalAdmin: true, features: [] })
    mockFindWithDecryption.mockResolvedValue([])
  })

  it('scopes the target lookup by tenant, organization, and company and passes scope to softDelete', async () => {
    mockFindOneWithDecryption.mockResolvedValue({
      id: TARGET_ID,
      email: 'member@example.com',
      tenantId: TENANT_ID,
      organizationId: ORG_ID,
      customerEntityId: COMPANY_ID,
    })

    const res = await DELETE(
      new Request(`http://localhost/api/customer_accounts/portal/users/${TARGET_ID}`, { method: 'DELETE' }),
      { params: { id: TARGET_ID } },
    )

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ ok: true })
    expect(mockFindOneWithDecryption).toHaveBeenCalledWith(
      mockEm,
      CustomerUser,
      {
        id: TARGET_ID,
        customerEntityId: COMPANY_ID,
        tenantId: TENANT_ID,
        organizationId: ORG_ID,
        deletedAt: null,
      },
      undefined,
      { tenantId: TENANT_ID, organizationId: ORG_ID },
    )
    expect(mockEm.findOne).not.toHaveBeenCalled()
    expect(mockSoftDelete).toHaveBeenCalledWith(TARGET_ID, {
      tenantId: TENANT_ID,
      organizationId: ORG_ID,
    })
    expect(mockRevokeAllUserSessions).toHaveBeenCalledWith(TARGET_ID)
    expect(mockInvalidateUserCache).toHaveBeenCalledWith(TARGET_ID)
  })

  describe('when the caller is a user manager', () => {
    const managerFeatures = ['portal.users.view', 'portal.users.manage', 'portal.orders.*']

    function mockTargetFeatures(targetFeatures: string[]) {
      mockFindOneWithDecryption.mockResolvedValue({
        id: TARGET_ID,
        email: 'member@example.com',
        tenantId: TENANT_ID,
        organizationId: ORG_ID,
        customerEntityId: COMPANY_ID,
      })
      mockLoadAcl.mockImplementation(async (userId: string) => ({
        isPortalAdmin: false,
        features: userId === ACTOR_ID ? managerFeatures : targetFeatures,
      }))
    }

    function deleteTarget() {
      return DELETE(
        new Request(`http://localhost/api/customer_accounts/portal/users/${TARGET_ID}`, { method: 'DELETE' }),
        { params: { id: TARGET_ID } },
      )
    }

    it.each([
      ['a permission the manager does not hold', ['portal.orders.view', 'portal.invoices.view']],
      ['a wider wildcard', ['portal.*']],
    ])('returns 403 without deleting a colleague who holds %s', async (_case, targetFeatures) => {
      mockTargetFeatures(targetFeatures)

      const res = await deleteTarget()

      expect(res.status).toBe(403)
      await expect(res.json()).resolves.toEqual({
        ok: false,
        error: 'Cannot delete a user with permissions you do not hold',
      })
      expect(mockSoftDelete).not.toHaveBeenCalled()
      expect(mockRevokeAllUserSessions).not.toHaveBeenCalled()
    })

    it('deletes a colleague whose permissions the manager also holds', async () => {
      mockTargetFeatures(['portal.users.view', 'portal.orders.view'])

      const res = await deleteTarget()

      expect(res.status).toBe(200)
      expect(mockSoftDelete).toHaveBeenCalledTimes(1)
    })

    it('ignores a colleague permission that is switched off for the installation', async () => {
      applyAclFeatureOverrides({ 'portal.invoices.view': null })
      try {
        mockTargetFeatures(['portal.orders.view', 'portal.invoices.view'])

        const res = await deleteTarget()

        expect(res.status).toBe(200)
      } finally {
        resetModuleContractOverridesForTests()
      }
    })
  })

  it('returns 404 without mutating when target user is outside tenant/organization/company scope', async () => {
    mockFindOneWithDecryption.mockResolvedValue(null)

    const res = await DELETE(
      new Request(`http://localhost/api/customer_accounts/portal/users/${TARGET_ID}`, { method: 'DELETE' }),
      { params: { id: TARGET_ID } },
    )

    expect(res.status).toBe(404)
    expect(mockSoftDelete).not.toHaveBeenCalled()
    expect(mockRevokeAllUserSessions).not.toHaveBeenCalled()
    expect(mockInvalidateUserCache).not.toHaveBeenCalled()
    expect(mockEmit).not.toHaveBeenCalled()
  })
})

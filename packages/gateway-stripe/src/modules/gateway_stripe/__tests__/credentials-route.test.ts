/** @jest-environment node */

jest.mock('@open-mercato/shared/lib/auth/server', () => ({
  getAuthFromRequest: jest.fn(async () => ({ tenantId: 'tenant-1', orgId: 'org-1', sub: 'user-1' })),
}))
jest.mock('@open-mercato/core/modules/directory/utils/organizationScope', () => ({
  resolveAuthorizedOrganizationIdForRequest: async () => 'org-1',
}))
jest.mock('@open-mercato/shared/lib/di/container', () => ({ createRequestContainer: jest.fn() }))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: async () => ({ t: (key: string) => key, translate: (key: string) => key }),
}))
jest.mock('@open-mercato/core/modules/integrations/events', () => ({ emitIntegrationsEvent: jest.fn() }))

import { asValue, createContainer } from 'awilix'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { registerMutationGuards } from '@open-mercato/shared/lib/crud/mutation-guard-store'
import { clearRegisteredIntegrations, registerIntegration } from '@open-mercato/shared/modules/integrations/types'
import { PUT } from '@open-mercato/core/modules/integrations/api/[id]/credentials/route'
import { register } from '../di'
import { integration } from '../integration'

const credentials = { publishableKey: 'pk_test_unit', secretKey: 'sk_test_unit', webhookSecret: 'whsec_unit' }
const save = jest.fn()
const resolveCredentials = jest.fn()

function putCredentials(values: Record<string, unknown>, unchangedSecretFields?: string[]) {
  return PUT(new Request('http://localhost/api/integrations/gateway_stripe/credentials', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credentials: values, unchangedSecretFields }),
  }), { params: { id: 'gateway_stripe' } })
}

beforeEach(() => {
  jest.clearAllMocks()
  clearRegisteredIntegrations()
  registerIntegration(integration)
  registerMutationGuards([])
  resolveCredentials.mockResolvedValue(null)
  const container = createContainer()
  register(container)
  container.register({
    integrationCredentialsService: asValue({
      getSchema: () => integration.credentials,
      resolve: resolveCredentials,
      resolveUpdatedAt: async () => null,
      save,
    }),
    rbacService: asValue({ getGrantedFeatures: async () => ['integrations.credentials.manage'] }),
  })
  jest.mocked(createRequestContainer).mockResolvedValue(container as never)
})

describe('saving Stripe credentials', () => {
  it.each([
    { ...credentials, webhookSecret: '' },
    { ...credentials, webhookSecret: '   ' },
    { publishableKey: credentials.publishableKey, secretKey: credentials.secretKey },
    { ...credentials, secretKey: '' },
    { secretKey: credentials.secretKey, webhookSecret: credentials.webhookSecret },
  ])('refuses a missing required field: %j', async (values) => {
    const response = await putCredentials(values)
    expect(response.status).toBe(422)
    await expect(response.json()).resolves.toEqual({ error: 'gateway_stripe.errors.requiredCredentials' })
    expect(save).not.toHaveBeenCalled()
  })

  it('names the field when the publishable key is empty', async () => {
    const response = await putCredentials({ ...credentials, publishableKey: '' })
    expect(response.status).toBe(422)
    await expect(response.json()).resolves.toMatchObject({
      details: { fieldErrors: { publishableKey: 'integrations.detail.credentials.validation.required' } },
    })
    expect(save).not.toHaveBeenCalled()
  })

  it('saves a complete set of credentials', async () => {
    const response = await putCredentials(credentials)
    expect(response.status).toBe(200)
    expect(save).toHaveBeenCalledWith('gateway_stripe', credentials, { tenantId: 'tenant-1', organizationId: 'org-1' })
  })

  it('keeps stored secrets that the form reports as unchanged', async () => {
    resolveCredentials.mockResolvedValue(credentials)
    const response = await putCredentials({ publishableKey: 'pk_test_new' }, ['secretKey', 'webhookSecret'])
    expect(response.status).toBe(200)
    expect(save).toHaveBeenCalledWith(
      'gateway_stripe',
      { ...credentials, publishableKey: 'pk_test_new' },
      { tenantId: 'tenant-1', organizationId: 'org-1' },
    )
  })
})

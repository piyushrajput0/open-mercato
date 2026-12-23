/** @jest-environment node */

const mockRetrieveCurrent = jest.fn()

jest.mock('stripe', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ accounts: { retrieveCurrent: mockRetrieveCurrent } })),
}))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: async () => ({ t: (key: string) => key }),
}))

import { stripeHealthCheck } from '../lib/health'

describe('stripeHealthCheck', () => {
  beforeEach(() => {
    mockRetrieveCurrent.mockReset().mockResolvedValue({ id: 'acct_1' })
  })

  it.each([{}, { webhookSecret: '' }, { webhookSecret: '  ' }])(
    'reports a missing webhook secret as unhealthy: %j',
    async (credentials) => {
      await expect(stripeHealthCheck.check({ secretKey: 'sk_test_unit', ...credentials })).resolves.toMatchObject({
        status: 'unhealthy',
        message: 'gateway_stripe.errors.missingWebhookSecret',
      })
    },
  )

  it('stays healthy when the account answers and the webhook secret is set', async () => {
    await expect(
      stripeHealthCheck.check({ secretKey: 'sk_test_unit', webhookSecret: 'whsec_unit' }),
    ).resolves.toMatchObject({ status: 'healthy', details: { accountId: 'acct_1' } })
  })
})

import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { GET as view } from '../[slug]/route'
import { GET as logo } from '../[slug]/logo/route'
import { GET as status } from '../[slug]/status/[transactionId]/route'
import { POST as submit } from '../[slug]/submit/route'
import { POST as verifyPassword } from '../[slug]/verify-password/route'

jest.mock('@open-mercato/shared/lib/di/container', () => ({
  createRequestContainer: jest.fn(),
}))
jest.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findOneWithDecryption: jest.fn(),
}))

const postRequest = () => new Request('https://merchant.example', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ password: 'secret', customerData: {}, acceptedLegalConsents: {} }),
})

describe('public checkout routes with malformed path values', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, APP_ALLOWED_ORIGINS: '', APP_URL: '', NEXT_PUBLIC_APP_URL: '' }
    jest.clearAllMocks()
    jest.mocked(findOneWithDecryption).mockRejectedValue(new Error('invalid byte sequence for encoding "UTF8": 0x00'))
    jest.mocked(createRequestContainer).mockResolvedValue({
      resolve: (name: string) => name === 'rateLimiterService'
        ? { trustProxyDepth: 0, consume: jest.fn().mockResolvedValue({ allowed: true, remainingPoints: 1, msBeforeNext: 0 }) }
        : {},
    } as Awaited<ReturnType<typeof createRequestContainer>>)
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it.each([
    ['view', () => view(new Request('https://merchant.example'), { params: { slug: '\u0000' } }), 404],
    ['logo', () => logo(new Request('https://merchant.example'), { params: { slug: '\u0000' } }), 404],
    ['status', () => status(new Request('https://merchant.example'), { params: { slug: '\u0000', transactionId: 'x' } }), 404],
    ['verify-password', () => verifyPassword(postRequest(), { params: { slug: '\u0000' } }), 401],
  ] as const)('%s treats a slug with a null character as an unknown link', async (_name, handle, expectedStatus) => {
    expect((await handle()).status).toBe(expectedStatus)
    expect(findOneWithDecryption).not.toHaveBeenCalled()
  })

  it('submit never reaches the database with a slug that has a null character', async () => {
    const response = await submit(postRequest(), { params: { slug: '\u0000' } })

    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(response.status).toBeLessThan(500)
    expect(findOneWithDecryption).not.toHaveBeenCalled()
  })

  it('status answers 404 for a transaction id that is not a uuid', async () => {
    jest.mocked(findOneWithDecryption).mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      organizationId: '22222222-2222-4222-8222-222222222222',
      tenantId: '33333333-3333-4333-8333-333333333333',
      slug: 'donate',
      status: 'active',
      passwordHash: null,
    })

    const response = await status(new Request('https://merchant.example'), {
      params: { slug: 'donate', transactionId: 'not-a-uuid' },
    })

    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toEqual({ error: 'Transaction not found' })
    expect(findOneWithDecryption).toHaveBeenCalledTimes(1)
  })
})

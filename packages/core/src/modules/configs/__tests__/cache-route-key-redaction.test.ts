/** @jest-environment node */

import { createCacheService, runWithCacheTenant, type CacheStrategy } from '@open-mercato/cache'

const mockResolve = jest.fn()

jest.mock('@open-mercato/shared/lib/auth/server', () => ({
  getAuthFromRequest: jest.fn(async () => ({ sub: 'user-b', tenantId: 'tenant-1', orgId: 'org-b' })),
}))
jest.mock('@open-mercato/shared/lib/di/container', () => ({
  createRequestContainer: jest.fn(async () => ({ resolve: (name: string) => mockResolve(name) })),
}))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: jest.fn(async () => ({ translate: (key: string, fallback?: string) => fallback ?? key })),
}))
jest.mock('@open-mercato/shared/lib/crud/route-mutation-guard', () => ({
  runRouteMutationGuards: jest.fn(async () => ({ ok: true, runAfterSuccess: jest.fn() })),
}))

import { GET, POST, metadata } from '../api/cache/route'

const PEOPLE_ROUTE_KEY = 'crud|customers.person|GET|/api/customers/people'

function listKey(userId: string, organizationId: string, search: string): string {
  return `${PEOPLE_ROUTE_KEY}|user:${userId}|org:${organizationId}|q={"search":"${search}"}`
}

describe('cache overview keys', () => {
  let cache: CacheStrategy

  beforeEach(async () => {
    cache = createCacheService({ strategy: 'memory' })
    mockResolve.mockImplementation((name: string) => {
      if (name === 'cache') return cache
      throw new Error(`[internal] unexpected dependency ${name}`)
    })
    await runWithCacheTenant('tenant-1', async () => {
      await cache.set(listKey('user-a', 'org-a', 'kowalska'), { items: [] })
      await cache.set(listKey('user-b', 'org-b', 'nowak'), { items: [] })
    })
  })

  function expectRedacted(serialized: string) {
    for (const detail of ['kowalska', 'nowak', 'org-a', 'user-a']) expect(serialized).not.toContain(detail)
  }

  it('names the cached route without the search terms, users and organizations', async () => {
    const response = await GET(new Request('http://localhost/api/configs/cache'))
    const body = await response.json()

    expect(response.status).toBe(200)
    expectRedacted(JSON.stringify(body))
    expect(body.totalKeys).toBe(2)
    expect(body.segments).toEqual([
      expect.objectContaining({ path: '/api/customers/people', keyCount: 2, keys: [PEOPLE_ROUTE_KEY] }),
    ])
  })

  it('does not count or show the keys of another tenant', async () => {
    await runWithCacheTenant('tenant-2', async () => {
      await cache.set('crud|sales.order|GET|/api/sales/orders|user:user-c|org:org-c|q={}', { items: [] })
    })

    const body = await (await GET(new Request('http://localhost/api/configs/cache'))).json()

    expect(body.totalKeys).toBe(2)
    expect(JSON.stringify(body)).not.toContain('/api/sales/orders')
  })

  it('needs the cache permissions', () => {
    expect(metadata.GET).toEqual({ requireAuth: true, requireFeatures: ['configs.cache.view'] })
    expect(metadata.POST).toEqual({ requireAuth: true, requireFeatures: ['configs.cache.manage'] })
  })

  it('returns the same reduced keys after a segment purge', async () => {
    const response = await POST(new Request('http://localhost/api/configs/cache', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'purgeSegment', segment: 'another-segment' }),
    }))
    const body = await response.json()

    expect(response.status).toBe(200)
    expectRedacted(JSON.stringify(body))
    expect(body.stats.totalKeys).toBe(2)
  })
})

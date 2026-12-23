/** @jest-environment node */

import type { NextRequest } from 'next/server'

jest.mock('@open-mercato/core/bootstrap', () => ({
  getCachedRateLimiterService: jest.fn(),
}))

import { getCachedRateLimiterService } from '@open-mercato/core/bootstrap'
import { buildSubmitMetadata } from '../api/runtime-helpers'

function submitRequest(headers: Record<string, string>): NextRequest {
  return new Request('http://test/api/forms/submit', { method: 'POST', headers }) as unknown as NextRequest
}

function trustProxyDepth(depth: number) {
  jest.mocked(getCachedRateLimiterService).mockReturnValue({ trustProxyDepth: depth } as never)
}

describe('IP address recorded with a form submission', () => {
  it('ignores forwarding headers when no proxy is trusted', () => {
    trustProxyDepth(0)
    const request = submitRequest({ 'x-forwarded-for': '198.51.100.44', 'x-real-ip': '198.51.100.45' })
    expect(buildSubmitMetadata(request, null)).toMatchObject({ ip: null })
  })

  it('takes the address the trusted proxy saw, not the one the client wrote first', () => {
    trustProxyDepth(1)
    const request = submitRequest({ 'x-forwarded-for': '198.51.100.44, 203.0.113.8' })
    expect(buildSubmitMetadata(request, null)).toMatchObject({ ip: '203.0.113.8' })
  })

  it('never keeps an address sent in the client metadata', () => {
    trustProxyDepth(0)
    expect(buildSubmitMetadata(submitRequest({}), { ip: '198.51.100.44', locale: 'en' })).toMatchObject({
      ip: null,
      locale: 'en',
    })
  })
})

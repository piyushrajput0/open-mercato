/** @jest-environment node */

import { NextRequest } from 'next/server'

const mockGetActiveFormVersionByKey = jest.fn()
const mockReportError = jest.fn()

jest.mock('@open-mercato/core/modules/customer_accounts/lib/customerAuth', () => ({
  getCustomerAuthFromRequest: jest.fn(async () => ({ tenantId: 'tenant', orgId: 'org', resolvedFeatures: [] })),
}))
jest.mock('@open-mercato/shared/lib/di/container', () => ({
  createRequestContainer: jest.fn(async () => ({
    resolve: () => ({ getActiveFormVersionByKey: mockGetActiveFormVersionByKey }),
  })),
}))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: jest.fn(async () => ({ translate: (_key: string, fallback?: string) => fallback })),
}))
jest.mock('@open-mercato/shared/lib/telemetry/runtime', () => ({
  getTelemetryRuntime: () => ({ reportError: mockReportError }),
}))

import { mapAttachmentError } from '../api/attachment-helpers'
import { GET as getActiveForm } from '../api/by-key/[key]/active/route'
import { AttachmentServiceError } from '../services/attachment-service'

const request = new NextRequest('http://localhost/api/forms')
const databaseError = new Error('select * from "forms_form" failed at 10.0.0.7')

describe('unexpected errors in form routes', () => {
  beforeEach(() => jest.clearAllMocks())

  it.each([
    ['the active form route', async () => {
      mockGetActiveFormVersionByKey.mockRejectedValue(databaseError)
      return getActiveForm(request, { params: { key: 'intake' } })
    }],
    ['the attachment routes', () => mapAttachmentError(databaseError, request)],
  ])('answers with a fixed message and reports the original in %s', async (_label, send) => {
    const response = await send()

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({
      error: 'INTERNAL_ERROR',
      message: 'Internal server error',
      requestId: expect.any(String),
    })
    expect(mockReportError).toHaveBeenCalledWith(databaseError, expect.objectContaining({ module: 'forms' }))
  })

  it('keeps the text of a known attachment error', async () => {
    const response = await mapAttachmentError(
      new AttachmentServiceError('TOO_LARGE', 'The file is too large.', 413),
      request,
    )

    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({ error: 'TOO_LARGE', message: 'The file is too large.' })
    expect(mockReportError).not.toHaveBeenCalled()
  })
})

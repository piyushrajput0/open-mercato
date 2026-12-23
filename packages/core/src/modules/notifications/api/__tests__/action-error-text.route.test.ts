/** @jest-environment node */

import { CommandInterceptorError } from '@open-mercato/shared/lib/commands/errors'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'

const mockExecuteAction = jest.fn()
const mockReportError = jest.fn()

jest.mock('@open-mercato/shared/lib/crud/route-mutation-guard', () => ({
  runRouteMutationGuards: jest.fn(async () => ({ ok: true, runAfterSuccess: async () => undefined })),
}))
jest.mock('@open-mercato/shared/lib/api/context', () => ({
  resolveRequestContext: async () => ({
    ctx: { container: { resolve: jest.fn() }, auth: { sub: 'user', tenantId: 'tenant', orgId: 'org' } },
  }),
}))
jest.mock('@open-mercato/core/modules/directory/utils/organizationScope', () => ({
  resolveOrganizationScopeForRequest: async () => ({ tenantId: 'tenant', selectedId: 'org', filterIds: ['org'] }),
}))
jest.mock('@open-mercato/core/modules/notifications/lib/notificationService', () => ({
  resolveNotificationService: () => ({ executeAction: mockExecuteAction }),
}))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: async () => ({
    t: (_key: string, fallback?: string) => fallback,
    translate: (_key: string, fallback?: string) => fallback,
  }),
}))
jest.mock('@open-mercato/shared/lib/telemetry/runtime', () => ({
  getTelemetryRuntime: () => ({ reportError: mockReportError }),
}))

import { POST } from '../[id]/action/route'

const notificationId = '11111111-1111-4111-8111-111111111111'

function runAction() {
  return POST(
    new Request(`http://localhost/api/notifications/${notificationId}/action`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ actionId: 'approve' }),
    }),
    { params: Promise.resolve({ id: notificationId }) },
  )
}

describe('POST /api/notifications/[id]/action errors', () => {
  beforeEach(() => jest.clearAllMocks())

  it('answers an unexpected error with a fixed message and reports the original', async () => {
    const databaseError = new Error('update "notifications" failed at 10.0.0.7')
    mockExecuteAction.mockRejectedValue(databaseError)

    const response = await runAction()

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Failed to execute action', requestId: expect.any(String) })
    expect(mockReportError).toHaveBeenCalledWith(databaseError, expect.objectContaining({ module: 'notifications' }))
  })

  it.each([
    ['an unknown action', new CrudHttpError(400, 'Action not found'), 400, 'Action not found'],
    ['a refusal by an interceptor', new CommandInterceptorError('Period is closed'), 400, 'Period is closed'],
    [
      'a refusal by an interceptor with its own status',
      new CommandInterceptorError('Period is closed', { status: 409, body: { error: 'Locked period' } }),
      409,
      'Locked period',
    ],
  ])('keeps the text of %s', async (_label, error, status, message) => {
    mockExecuteAction.mockRejectedValue(error)

    const response = await runAction()

    expect(response.status).toBe(status)
    expect(await response.json()).toMatchObject({ error: message })
    expect(mockReportError).not.toHaveBeenCalled()
  })
})

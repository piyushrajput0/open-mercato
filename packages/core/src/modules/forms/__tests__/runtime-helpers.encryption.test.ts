/** @jest-environment node */
import { EncryptionUnavailableError } from '@open-mercato/shared/lib/encryption/encryptionUnavailableError'
import { mapDistributionError, mapSubmissionError } from '../api/runtime-helpers'

jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: async () => ({ translate: (key: string, fallback?: string) => fallback ?? key }),
}))

const mockReportTelemetryError = jest.fn()

jest.mock('@open-mercato/shared/lib/telemetry/runtime', () => ({
  ...jest.requireActual('@open-mercato/shared/lib/telemetry/runtime'),
  reportTelemetryError: (...args: unknown[]) => mockReportTelemetryError(...args),
}))

describe('forms error mappers', () => {
  it.each([
    ['mapSubmissionError', mapSubmissionError],
    ['mapDistributionError', mapDistributionError],
  ] as const)('%s answers a missing tenant key with 503 and Retry-After', async (_name, map) => {
    const response = await map(new EncryptionUnavailableError({ retryAfterSeconds: 4 }))
    expect(response.status).toBe(503)
    expect(response.headers.get('Retry-After')).toBe('4')
    await expect(response.json()).resolves.toMatchObject({ code: 'ENCRYPTION_UNAVAILABLE' })
  })

  it.each([
    ['mapSubmissionError', mapSubmissionError],
    ['mapDistributionError', mapDistributionError],
  ] as const)('%s hides the text of an unknown failure and reports the original error', async (_name, map) => {
    const failure = new Error('select * from "forms_distribution" - invalid byte sequence for encoding "UTF8": 0x00')
    const response = await map(failure)
    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({
      error: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    })
    expect(mockReportTelemetryError).toHaveBeenCalledWith(failure, {
      module: 'forms',
      code: 'forms.runtime_request_failed',
    })
  })
})

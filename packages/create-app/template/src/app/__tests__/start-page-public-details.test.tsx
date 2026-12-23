import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const mockCount = jest.fn()
const mockExecute = jest.fn()
const mockReportError = jest.fn()

jest.mock('@/.mercato/generated/modules.app.generated', () => ({
  modules: [{ id: 'catalog', info: { title: 'Catalog', description: 'Products', version: '9.8.7' } }],
}))
jest.mock('@/.mercato/generated/frontend-routes.generated', () => ({ frontendRoutes: [] }))
jest.mock('@/.mercato/generated/backend-route-metadata.generated', () => ({
  backendRouteMetadata: [{ moduleId: 'catalog' }],
}))
jest.mock('@/.mercato/generated/api-route-metadata.generated', () => ({ apiRouteMetadata: [] }))
jest.mock('@/bootstrap', () => ({ bootstrap: jest.fn() }))
jest.mock('@/components/StartPageContent', () => ({ StartPageContent: () => null }))
jest.mock('@/lib/metadata', () => ({ resolveLocalizedAppMetadata: jest.fn() }))
jest.mock('@/lib/homeQuickLinks', () => ({ buildHomeQuickLinks: () => [] }))
jest.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('next/link', () => ({ __esModule: true, default: ({ children }: { children: ReactNode }) => children }))
jest.mock('@open-mercato/core/modules/api_docs/lib/resources', () => ({ resolveApiDocsBaseUrl: () => '' }))
jest.mock('@open-mercato/core/modules/auth/data/entities', () => ({ User: class User {} }))
jest.mock('@open-mercato/core/modules/directory/data/entities', () => ({
  Tenant: class Tenant {},
  Organization: class Organization {},
}))
jest.mock('@open-mercato/shared/lib/di/container', () => ({
  createRequestContainer: async () => ({ resolve: () => ({ count: mockCount, execute: mockExecute }) }),
}))
jest.mock('@open-mercato/shared/lib/di/request-scope', () => ({
  runInOwnedRequestScope: (render: () => unknown) => render(),
}))
jest.mock('@open-mercato/shared/lib/email/config', () => ({ isEmailDeliveryConfigured: () => false }))
jest.mock('@open-mercato/shared/lib/telemetry/runtime', () => ({
  getTelemetryRuntime: () => ({ reportError: mockReportError }),
}))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: async () => ({
    t: (_key: string, fallback: string, params?: Record<string, string>) =>
      fallback.replace(/\{(\w+)\}/g, (_match, name: string) => params?.[name] ?? ''),
  }),
}))

import StartPage from '../start/page'

const env = process.env as Record<string, string | undefined>
const originalNodeEnv = env.NODE_ENV

async function renderStartPage(nodeEnv: string): Promise<string> {
  env.NODE_ENV = nodeEnv
  return renderToStaticMarkup(await StartPage())
}

describe('start page instance details', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockCount.mockResolvedValue(4321)
    mockExecute.mockResolvedValue([])
  })

  afterEach(() => {
    env.NODE_ENV = originalNodeEnv
  })

  it('shows no counts and no module versions in production', async () => {
    const html = await renderStartPage('production')

    expect(html).toContain('Connected')
    expect(html).toContain('Catalog')
    expect(html).not.toContain('4321')
    expect(html).not.toContain('9.8.7')
    expect(html).not.toContain('BE:1')
    expect(mockCount).not.toHaveBeenCalled()
  })

  it('keeps the counts and versions in development', async () => {
    const html = await renderStartPage('development')

    expect(html).toContain('4321')
    expect(html).toContain('9.8.7')
    expect(html).toContain('BE:1')
  })

  it.each(['production', 'development'])('hides the database error text in %s and reports it', async (nodeEnv) => {
    const databaseError = new Error('connect ECONNREFUSED 10.0.0.7:5432')
    mockCount.mockRejectedValue(databaseError)
    mockExecute.mockRejectedValue(databaseError)

    const html = await renderStartPage(nodeEnv)

    expect(html).toContain('Error: no connection')
    expect(html).not.toContain('10.0.0.7')
    expect(mockReportError).toHaveBeenCalledWith(databaseError, expect.objectContaining({ module: 'app' }))
  })
})

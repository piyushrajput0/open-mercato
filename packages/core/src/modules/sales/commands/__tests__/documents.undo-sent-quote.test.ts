/** @jest-environment node */

import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { commandRegistry } from '@open-mercato/shared/lib/commands/registry'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { Dictionary, DictionaryEntry } from '../../../dictionaries/data/entities'
import '../documents'

jest.mock('@open-mercato/shared/lib/encryption/toggles', () => ({
  ...jest.requireActual('@open-mercato/shared/lib/encryption/toggles'),
  isTenantDataEncryptionEnabled: () => false,
}))

jest.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findOneWithDecryption: jest.fn(async () => null),
  findWithDecryption: jest.fn(async () => []),
}))

const TENANT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ORG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const QUOTE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const DRAFT_ENTRY_ID = '55555555-5555-4555-8555-555555555555'
const OLD_ENTRY_ID = '66666666-6666-4666-8666-666666666666'

function createEntityManager() {
  const entityManager = {
    fork: () => entityManager,
    transactional: async (work: (tx: unknown) => Promise<unknown>) => work(entityManager),
    find: async () => [],
    findOne: async (entity: unknown, where: Record<string, unknown>) => {
      if (entity === Dictionary) return { id: 'sales-order-status' }
      if (entity === DictionaryEntry && where.normalizedValue === 'draft') return { id: DRAFT_ENTRY_ID }
      return null
    },
    count: async () => 0,
    create: (_entity: unknown, data: Record<string, unknown>) => ({ ...data }),
    persist: () => undefined,
    nativeDelete: async () => 0,
    flush: async () => undefined,
    clear: () => undefined,
  }
  return entityManager
}

async function undoLineChange(beforeStatus: string) {
  const scope = { id: QUOTE_ID, organizationId: ORG_ID, tenantId: TENANT_ID, currencyCode: 'USD' }
  const quote = { ...scope, status: 'draft', statusEntryId: DRAFT_ENTRY_ID, acceptanceToken: null, sentAt: null }
  jest.mocked(findOneWithDecryption).mockResolvedValue(quote as never)
  const entityManager = createEntityManager()
  const services: Record<string, unknown> = {
    em: entityManager,
    dataEngine: { markOrmEntityChange: () => undefined },
  }
  const ctx = {
    container: { resolve: (name: string) => services[name] },
    auth: { tenantId: TENANT_ID, orgId: ORG_ID, sub: 'user-1' },
    selectedOrganizationId: ORG_ID,
    organizationScope: null,
    organizationIds: null,
  } as unknown as CommandRuntimeContext
  const before = {
    quote: { ...scope, status: beforeStatus, statusEntryId: OLD_ENTRY_ID },
    lines: [],
    adjustments: [],
  }
  await commandRegistry.get('sales.quotes.lines.upsert')?.undo?.({
    logEntry: { commandPayload: { undo: { before } } },
    ctx,
    input: {},
  } as never)
  return quote
}

describe('undoing a change of a quote', () => {
  it('leaves a quote that was sent as a draft, because its acceptance link has ended', async () => {
    await expect(undoLineChange('sent')).resolves.toMatchObject({
      status: 'draft',
      statusEntryId: DRAFT_ENTRY_ID,
      acceptanceToken: null,
    })
  })

  it('restores any other status', async () => {
    await expect(undoLineChange('confirmed')).resolves.toMatchObject({
      status: 'confirmed',
      statusEntryId: OLD_ENTRY_ID,
    })
  })
})

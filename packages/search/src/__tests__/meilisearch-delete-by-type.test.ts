import { Meilisearch } from 'meilisearch'
import { createMeilisearchDriver } from '../fulltext/drivers/meilisearch'
import { FullTextSearchStrategy } from '../strategies/fulltext.strategy'

jest.mock('meilisearch', () => ({ Meilisearch: jest.fn() }))

const TENANT = '11111111-1111-4111-8111-111111111111'
const SHARED_ID = '22222222-2222-4222-8222-222222222222'

type StoredDocument = { _id: string; _entityId: string }

function stubServer(documents: StoredDocument[]) {
  const stored = new Map(documents.map((document) => [document._id, document]))
  let filterable: string[] = []
  let taskUid = 0
  const enqueue = () => ({ taskUid: ++taskUid })
  const index = {
    updateSettings: async (settings: { filterableAttributes: string[] }) => {
      filterable = settings.filterableAttributes
      return enqueue()
    },
    deleteDocument: async (id: string) => {
      stored.delete(id)
      return enqueue()
    },
    deleteDocuments: async ({ filter }: { filter: string }) => {
      const conditions = filter.split(' AND ').map((part) => {
        const [, field, value] = /^(\w+) = "(.*)"$/.exec(part) ?? []
        if (!filterable.includes(field)) throw new Error(`[internal] ${field} is not filterable`)
        return [field, value] as const
      })
      for (const document of [...stored.values()]) {
        if (conditions.every(([field, value]) => document[field as keyof StoredDocument] === value)) stored.delete(document._id)
      }
      return enqueue()
    },
  }
  jest.mocked(Meilisearch).mockImplementation(() => ({
    createIndex: async () => enqueue(),
    index: () => index,
    tasks: { waitForTask: async (uid: number) => ({ uid, status: 'succeeded' }) },
  }) as unknown as Meilisearch)
  return stored
}

describe('Meilisearch deletion by record type', () => {
  const createStrategy = () => new FullTextSearchStrategy(createMeilisearchDriver({ host: 'http://meilisearch.test' }))

  it.each(['delete', 'deleteAndWait'] as const)('%s keeps a record of another type that has the same id', async (method) => {
    const stored = stubServer([{ _id: SHARED_ID, _entityId: 'customers:customer_person_profile' }])
    await createStrategy()[method]('customers:customer_interaction', SHARED_ID, TENANT)
    expect(stored.has(SHARED_ID)).toBe(true)
  })

  it.each(['delete', 'deleteAndWait'] as const)('%s removes only the record it names', async (method) => {
    const stored = stubServer([
      { _id: SHARED_ID, _entityId: 'customers:customer_person_profile' },
      { _id: 'other', _entityId: 'customers:customer_person_profile' },
    ])
    await createStrategy()[method]('customers:customer_person_profile', SHARED_ID, TENANT)
    expect([...stored.keys()]).toEqual(['other'])
  })

  it('passes only the id and the tenant to a driver that cannot delete by type', async () => {
    const driver = {
      ...createMeilisearchDriver({ host: 'http://meilisearch.test' }),
      deleteRecord: undefined,
      delete: jest.fn(async () => undefined),
      deleteAndWait: jest.fn(async () => undefined),
    }
    const strategy = new FullTextSearchStrategy(driver)
    await strategy.delete('customers:customer_interaction', SHARED_ID, TENANT)
    await strategy.deleteAndWait('customers:customer_interaction', SHARED_ID, TENANT)
    expect(driver.delete.mock.calls).toEqual([[SHARED_ID, TENANT]])
    expect(driver.deleteAndWait.mock.calls).toEqual([[SHARED_ID, TENANT]])
  })
})

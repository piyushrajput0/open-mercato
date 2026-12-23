const execute = jest.fn(async () => ({ interactionId: 'interaction-1' }))
const findMappingByTodoId = jest.fn()
const findMappingByInteractionId = jest.fn()
const userHasAllFeatures = jest.fn(async (..._args: unknown[]) => true)
const deleteExampleCustomerInteractionMapping = jest.fn(async (..._args: unknown[]) => true)
const upsertExampleCustomerInteractionMapping = jest.fn(async (_em: unknown, input: Record<string, unknown>) => ({
  mapping: { id: 'mapping-1', ...input },
  created: false,
}))

jest.mock('../toggles', () => ({
  resolveExampleCustomersSyncFlags: jest.fn(async () => ({ enabled: true, bidirectional: true })),
}))

jest.mock('../mappings', () => ({
  buildExampleTodoCustomValuesFromInteraction: () => ({}),
  upsertExampleCustomerInteractionMapping: (em: unknown, input: Record<string, unknown>) =>
    upsertExampleCustomerInteractionMapping(em, input),
  findMappingByTodoId: (...args: unknown[]) => findMappingByTodoId(...args),
  findMappingByInteractionId: (...args: unknown[]) => findMappingByInteractionId(...args),
  deleteExampleCustomerInteractionMapping: (...args: unknown[]) =>
    deleteExampleCustomerInteractionMapping(...args),
}))

jest.mock('../runtime', () => ({
  buildExampleCustomersSyncCommandOptions: jest.fn(() => ({
    ctx: { tenantId: 'tenant-1', organizationId: 'organization-1' },
    metadata: { tenantId: 'tenant-1', organizationId: 'organization-1' },
  })),
  createScopedSyncContainer: jest.fn((container: unknown) => container),
  EXAMPLE_CUSTOMERS_SYNC_INBOUND_ORIGIN: 'example-customers-sync-inbound',
  EXAMPLE_CUSTOMERS_SYNC_OUTBOUND_ORIGIN: 'example-customers-sync-outbound',
}))

jest.mock('../../events', () => ({
  emitExampleCustomersSyncEvent: jest.fn(async () => undefined),
}))

import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import {
  reconcileLegacyExampleTodoLinks,
  syncCustomerInteractionToExampleTodo,
  syncExampleTodoToCanonicalInteraction,
} from '../sync'

const scope = { tenantId: 'tenant-1', organizationId: 'organization-1' }

function makeReader() {
  return {
    loadInteractionSnapshot: jest.fn(async () => null),
    findInteractionStatus: jest.fn(async () => null),
    loadInteractionSummaries: jest.fn(async () => []),
    findTodoLink: jest.fn(async () => null),
    listTodoLinks: jest.fn(async () => []),
  }
}

function makeUnregisteredError(name: string) {
  const error = new Error(`Could not resolve '${name}'.\n\nResolution path: ${name}`)
  error.name = 'AwilixResolutionError'
  return error
}

function makeContainer(reader?: ReturnType<typeof makeReader>) {
  const entityManager: { fork: jest.Mock; findOne: jest.Mock; count: jest.Mock; flush: jest.Mock } = {
    fork: jest.fn(() => entityManager),
    findOne: jest.fn(async () => null),
    count: jest.fn(async () => 0),
    flush: jest.fn(async () => undefined),
  }
  return {
    entityManager,
    resolve: (name: string) => {
      if (name === 'em') return entityManager
      if (name === 'commandBus') return { execute }
      if (name === 'rbacService') return { userHasAllFeatures }
      if (name === 'eventBus') return { emitEvent: jest.fn(async () => undefined) }
      if (name === 'customerInteractionReader') {
        if (reader) return reader
        throw makeUnregisteredError(name)
      }
      throw new Error(`Unexpected container resolve: ${name}`)
    },
  }
}

describe('example customers sync worker scope', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    userHasAllFeatures.mockReset().mockResolvedValue(true)
  })

  it('rejects a mapping whose scope does not match the queued delete job', async () => {
    findMappingByTodoId.mockResolvedValue({
      interactionId: 'interaction-1',
      todoId: 'todo-1',
      tenantId: 'tenant-1',
      organizationId: 'foreign-organization',
    })

    await syncExampleTodoToCanonicalInteraction(makeContainer(makeReader()), {
      eventId: 'example.todo.deleted',
      todoId: 'todo-1',
      ...scope,
    })

    expect(execute).not.toHaveBeenCalled()
    expect(deleteExampleCustomerInteractionMapping).not.toHaveBeenCalled()
  })

  it('preserves valid same-scope mapped deletion', async () => {
    const mapping = {
      interactionId: 'interaction-1',
      todoId: 'todo-1',
      tenantId: 'tenant-1',
      organizationId: 'organization-1',
    }
    findMappingByTodoId.mockResolvedValue(mapping)

    await syncExampleTodoToCanonicalInteraction(makeContainer(makeReader()), {
      eventId: 'example.todo.deleted',
      todoId: 'todo-1',
      actorUserId: 'user-1',
      ...scope,
    })

    expect(execute).toHaveBeenCalledWith('customers.interactions.delete', expect.objectContaining({
      input: { body: { id: 'interaction-1' } },
    }))
    expect(userHasAllFeatures).toHaveBeenCalledWith('user-1', ['customers.interactions.manage'], scope)
    expect(deleteExampleCustomerInteractionMapping).toHaveBeenCalledWith(expect.anything(), mapping)
  })

  it.each([
    ['example.todo.deleted', 'user-1'],
    ['example.todo.updated', 'user-1'],
    ['example.todo.deleted', null],
  ])('leaves the customer task alone when %s comes from an actor who may not manage it (%s)', async (eventId, actorUserId) => {
    const mapping = { interactionId: 'interaction-1', todoId: 'todo-1', ...scope, syncStatus: 'synced', lastError: null }
    findMappingByTodoId.mockResolvedValue(mapping)
    userHasAllFeatures.mockResolvedValueOnce(false)

    await syncExampleTodoToCanonicalInteraction(makeContainer(makeReader()), {
      eventId,
      todoId: 'todo-1',
      actorUserId,
      ...scope,
    })

    expect(execute).not.toHaveBeenCalled()
    expect(deleteExampleCustomerInteractionMapping).not.toHaveBeenCalled()
    expect(mapping).toMatchObject({
      syncStatus: 'error',
      lastError: 'The user who changed the todo may not manage customer interactions',
    })
  })

  it('leaves the removal of the customer task to the delete event when an updated todo is already gone', async () => {
    findMappingByTodoId.mockResolvedValue({ interactionId: 'interaction-1', todoId: 'todo-1', ...scope })

    await syncExampleTodoToCanonicalInteraction(makeContainer(makeReader()), {
      eventId: 'example.todo.updated',
      todoId: 'todo-1',
      actorUserId: 'user-1',
      ...scope,
    })

    expect(execute).not.toHaveBeenCalled()
    expect(deleteExampleCustomerInteractionMapping).not.toHaveBeenCalled()
  })

  it.each([
    ['a new id when a deleted todo still holds the task id', 1, undefined],
    ['the task id when it is free', 0, 'interaction-1'],
  ])('creates the missing todo again with %s', async (_name, deletedTodos, expectedId) => {
    const reader = makeReader()
    reader.loadInteractionSnapshot.mockResolvedValue({
      id: 'interaction-1',
      interactionType: 'task',
      status: 'planned',
      source: null,
      title: 'Call back',
      body: null,
      priority: null,
      updatedAt: '2026-01-02T00:00:00.000Z',
      customValues: null,
    } as never)
    findMappingByInteractionId.mockResolvedValue({ interactionId: 'interaction-1', todoId: 'interaction-1', ...scope })
    const container = makeContainer(reader)
    container.entityManager.count.mockResolvedValue(deletedTodos)
    execute.mockRejectedValueOnce(new CrudHttpError(404, { error: 'Todo not found' }))
    execute.mockResolvedValueOnce({ result: { id: 'todo-2' } } as never)

    await syncCustomerInteractionToExampleTodo(container, {
      eventId: 'customers.interaction.updated',
      interactionId: 'interaction-1',
      ...scope,
    })

    const [commandId, options] = execute.mock.calls[1] as unknown as [string, { input: { id?: string } }]
    expect(commandId).toBe('example.todos.create')
    expect(options.input.id).toBe(expectedId)
    expect(upsertExampleCustomerInteractionMapping).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ interactionId: 'interaction-1', todoId: 'todo-2', syncStatus: 'synced' }),
    )
  })

  it('does not create a customer task from a legacy link for an actor who may not manage it', async () => {
    const reader = makeReader()
    findMappingByTodoId.mockResolvedValue(null)
    userHasAllFeatures.mockResolvedValueOnce(false)

    await syncExampleTodoToCanonicalInteraction(makeContainer(reader), {
      eventId: 'example.todo.updated',
      todoId: 'todo-1',
      actorUserId: 'user-1',
      ...scope,
    })

    expect(reader.findTodoLink).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })
})

describe('example customers sync reads through the customers-owned reader', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('reads the outbound interaction in the job scope and stops for non-task interactions', async () => {
    const reader = makeReader()
    const container = makeContainer(reader)
    findMappingByInteractionId.mockResolvedValue(null)
    reader.loadInteractionSnapshot.mockResolvedValue({
      id: 'interaction-1',
      interactionType: 'call',
      status: 'planned',
      source: null,
      title: 'Call',
      body: null,
      priority: null,
      updatedAt: '2026-01-02T00:00:00.000Z',
      customValues: null,
    } as never)

    await syncCustomerInteractionToExampleTodo(container, {
      eventId: 'customers.interaction.updated',
      interactionId: 'interaction-1',
      ...scope,
    })

    expect(reader.loadInteractionSnapshot).toHaveBeenCalledWith(container.entityManager, scope, 'interaction-1')
    expect(execute).not.toHaveBeenCalled()
  })

  it('looks up legacy links for reconcile with the example todo source and one row of lookahead', async () => {
    const reader = makeReader()
    const container = makeContainer(reader)

    const result = await reconcileLegacyExampleTodoLinks(container, { ...scope, limit: 25 })

    expect(reader.listTodoLinks).toHaveBeenCalledWith(container.entityManager, scope, {
      todoSource: 'example:todo',
      limit: 26,
      after: null,
    })
    expect(result).toEqual({ items: [], processed: 0, mapped: 0, createdInteractions: 0, failed: 0 })
  })
})

describe('example customers sync without the customers module', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('leaves a mapped todo untouched when an outbound job cannot read the interaction', async () => {
    findMappingByInteractionId.mockResolvedValue({ interactionId: 'interaction-1', todoId: 'todo-1', ...scope })

    await syncCustomerInteractionToExampleTodo(makeContainer(), {
      eventId: 'customers.interaction.deleted',
      interactionId: 'interaction-1',
      ...scope,
    })

    expect(findMappingByInteractionId).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })

  it('skips inbound jobs', async () => {
    findMappingByTodoId.mockResolvedValue({ interactionId: 'interaction-1', todoId: 'todo-1', ...scope })

    await syncExampleTodoToCanonicalInteraction(makeContainer(), {
      eventId: 'example.todo.updated',
      todoId: 'todo-1',
      ...scope,
    })

    expect(findMappingByTodoId).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })

  it('reconciles nothing', async () => {
    await expect(reconcileLegacyExampleTodoLinks(makeContainer(), scope)).resolves.toEqual({
      items: [],
      processed: 0,
      mapped: 0,
      createdInteractions: 0,
      failed: 0,
    })
  })
})

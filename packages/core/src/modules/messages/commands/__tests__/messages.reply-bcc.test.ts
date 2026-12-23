import '@open-mercato/core/modules/messages/commands/messages'
import { commandRegistry } from '@open-mercato/shared/lib/commands/registry'
import { Message, MessageRecipient } from '@open-mercato/core/modules/messages/data/entities'

jest.mock('@open-mercato/core/modules/messages/events', () => ({ emitMessagesEvent: jest.fn(async () => {}) }))

const tenantId = '44444444-4444-4444-8444-444444444444'
const organizationId = '55555555-5555-4555-8555-555555555555'
const originalId = '11111111-1111-4111-8111-111111111111'
const senderId = '66666666-6666-4666-8666-666666666666'
const directId = '77777777-7777-4777-8777-777777777777'
const copiedId = '88888888-8888-4888-8888-888888888888'
const hiddenId = '99999999-9999-4999-8999-999999999999'

const original = {
  id: originalId, threadId: null, senderUserId: senderId, subject: 'Offer', body: 'Hello', type: 'default',
  visibility: 'internal', sourceEntityType: null, sourceEntityId: null, externalEmail: null, externalName: null,
  bodyFormat: 'text', priority: 'normal', deletedAt: null, tenantId, organizationId,
}

type Recipient = { recipientUserId: string; recipientType: 'to' | 'cc' | 'bcc' }

const allRecipients: Recipient[] = [
  { recipientUserId: hiddenId, recipientType: 'bcc' },
  { recipientUserId: directId, recipientType: 'to' },
  { recipientUserId: copiedId, recipientType: 'cc' },
]

async function replyRecipients(userId: string, replyAll: boolean, recipients = allRecipients): Promise<unknown[]> {
  const created: Array<Record<string, unknown>> = []
  const transaction = {
    create: jest.fn((entity: unknown, data: Record<string, unknown>) => {
      if (entity === MessageRecipient) created.push(data)
      return entity === Message ? { id: 'reply', ...data } : { ...data }
    }),
    persist: jest.fn(function persist(this: unknown) { return this }),
    flush: jest.fn(async () => {}),
  }
  const em = {
    findOne: jest.fn(async (entity: unknown, where: { id?: string; recipientUserId?: string }) => {
      if (entity === Message) return where.id === originalId ? original : null
      return recipients.find((recipient) => recipient.recipientUserId === where.recipientUserId) ?? null
    }),
    find: jest.fn(async (entity: unknown) => (entity === MessageRecipient ? recipients : [])),
    transactional: jest.fn(async (callback: (em: typeof transaction) => Promise<void>) => callback(transaction)),
  }
  const services: Record<string, unknown> = {
    em: { fork: () => em },
    rbacService: { userHasAllFeatures: jest.fn(async () => true) },
  }
  await commandRegistry.get('messages.messages.reply')!.execute(
    { messageId: originalId, body: 'Thanks', bodyFormat: 'text', sendViaEmail: false, replyAll, tenantId, organizationId, userId },
    {
      container: { resolve: (name: string) => services[name] ?? null },
      auth: { features: ['messages.compose'] },
      organizationScope: null,
      selectedOrganizationId: organizationId,
      organizationIds: [organizationId],
    } as never,
  )
  return created.map((row) => row.recipientUserId)
}

describe('replies to a message with BCC recipients (#13961)', () => {
  it('leaves BCC recipients out of a reply to all', async () => {
    await expect(replyRecipients(directId, true)).resolves.toEqual([senderId, copiedId])
    await expect(replyRecipients(senderId, true)).resolves.toEqual([directId, copiedId])
    await expect(replyRecipients(hiddenId, true)).resolves.toEqual([senderId, directId, copiedId])
  })

  it('answers a visible recipient first when the sender replies to their own message', async () => {
    await expect(replyRecipients(senderId, false)).resolves.toEqual([directId])
    await expect(replyRecipients(senderId, false, [allRecipients[0]])).resolves.toEqual([hiddenId])
  })
})

import { buildForwardPreview, buildForwardThreadSlice } from '../forwarding'
import { Message, MessageRecipient } from '../../data/entities'
import { User } from '../../../auth/data/entities'

describe('buildForwardThreadSlice', () => {
  const tenantId = 'tenant-1'
  const organizationId = 'org-1'
  const actorUserId = 'user-actor'
  const otherUserId = 'user-other'

  function makeMessage(id: string, senderUserId: string, sentAt: Date): Message {
    return {
      id,
      senderUserId,
      subject: `subject-${id}`,
      body: `body-${id}`,
      sentAt,
      createdAt: sentAt,
      threadId: null,
      parentMessageId: null,
      tenantId,
      organizationId,
      deletedAt: null,
      isDraft: false,
    } as unknown as Message
  }

  it('includes only messages the actor sent or received when userId is provided', async () => {
    const anchorId = 'msg-anchor'
    const visibleId = 'msg-visible'
    const hiddenId = 'msg-hidden'

    const anchor = makeMessage(anchorId, actorUserId, new Date('2026-01-01T12:00:00Z'))
    const visible = makeMessage(visibleId, otherUserId, new Date('2026-01-01T11:00:00Z'))
    const hidden = makeMessage(hiddenId, otherUserId, new Date('2026-01-01T10:00:00Z'))

    anchor.threadId = anchorId

    const em = {
      find: jest.fn(async (entity: unknown, where: Record<string, unknown>) => {
        if (entity === Message) {
          if ((where as Record<string, unknown>).threadId === anchorId) {
            return [anchor, visible, hidden]
          }
          return []
        }
        if (entity === MessageRecipient) {
          return [
            { messageId: visibleId, recipientUserId: actorUserId },
          ]
        }
        return []
      }),
      findOne: jest.fn(async () => null),
    }

    const slice = await buildForwardThreadSlice(
      em as never,
      { tenantId, organizationId, userId: actorUserId },
      anchor,
    )

    const sliceIds = slice.map((item) => item.id)
    expect(sliceIds).toContain(anchorId)
    expect(sliceIds).toContain(visibleId)
    expect(sliceIds).not.toContain(hiddenId)
  })

  it('includes all thread messages when userId is not provided', async () => {
    const anchorId = 'msg-anchor-2'
    const otherId = 'msg-other-2'

    const anchor = makeMessage(anchorId, actorUserId, new Date('2026-01-01T12:00:00Z'))
    const other = makeMessage(otherId, otherUserId, new Date('2026-01-01T11:00:00Z'))
    anchor.threadId = anchorId

    const em = {
      find: jest.fn(async (entity: unknown) => {
        if (entity === Message) return [anchor, other]
        return []
      }),
      findOne: jest.fn(async () => null),
    }

    const slice = await buildForwardThreadSlice(
      em as never,
      { tenantId, organizationId },
      anchor,
    )

    const sliceIds = slice.map((item) => item.id)
    expect(sliceIds).toContain(anchorId)
    expect(sliceIds).toContain(otherId)
  })

  it('includes messages the actor sent even if not in recipient list', async () => {
    const anchorId = 'msg-anchor-3'
    const actorSentId = 'msg-actor-sent'

    const anchor = makeMessage(anchorId, actorUserId, new Date('2026-01-01T12:00:00Z'))
    const actorSent = makeMessage(actorSentId, actorUserId, new Date('2026-01-01T11:00:00Z'))
    anchor.threadId = anchorId

    const em = {
      find: jest.fn(async (entity: unknown) => {
        if (entity === Message) return [anchor, actorSent]
        if (entity === MessageRecipient) return []
        return []
      }),
      findOne: jest.fn(async () => null),
    }

    const slice = await buildForwardThreadSlice(
      em as never,
      { tenantId, organizationId, userId: actorUserId },
      anchor,
    )

    const sliceIds = slice.map((item) => item.id)
    expect(sliceIds).toContain(anchorId)
    expect(sliceIds).toContain(actorSentId)
  })

  it('adds public messages but never another operator internal note for a channel-thread caller (#6355)', async () => {
    const anchorId = 'msg-anchor-4'
    const inboundId = 'msg-inbound-4'
    const internalNoteId = 'msg-internal-4'
    const nullVisibilityId = 'msg-null-4'

    const inbound = { ...makeMessage(inboundId, 'channel-system-user', new Date('2026-01-01T09:00:00Z')), visibility: 'public' } as unknown as Message
    const internalNote = { ...makeMessage(internalNoteId, otherUserId, new Date('2026-01-01T10:00:00Z')), visibility: 'internal' } as unknown as Message
    const nullVisibility = { ...makeMessage(nullVisibilityId, otherUserId, new Date('2026-01-01T11:00:00Z')), visibility: null } as unknown as Message
    const anchor = { ...makeMessage(anchorId, otherUserId, new Date('2026-01-01T12:00:00Z')), visibility: 'public', threadId: anchorId } as unknown as Message

    const em = {
      find: jest.fn(async (entity: unknown) => {
        if (entity === Message) return [inbound, internalNote, nullVisibility, anchor]
        if (entity === MessageRecipient) return []
        return []
      }),
      findOne: jest.fn(async () => null),
    }

    const widened = await buildForwardThreadSlice(
      em as never,
      { tenantId, organizationId, userId: actorUserId },
      anchor,
      { includePublicThreadMessages: true },
    )
    expect(widened.map((item) => item.id)).toEqual([inboundId, anchorId])

    const participantOnly = await buildForwardThreadSlice(
      em as never,
      { tenantId, organizationId, userId: actorUserId },
      anchor,
    )
    expect(participantOnly).toEqual([])
  })
})

describe('buildForwardPreview', () => {
  it('prints the to and cc recipients but never a bcc recipient', async () => {
    const sentAt = new Date('2026-01-01T12:00:00Z')
    const message = {
      id: 'msg-1', senderUserId: 'user-sender', subject: 'Offer', body: 'Body', sentAt, createdAt: sentAt,
      threadId: null, parentMessageId: null, isDraft: false, deletedAt: null,
    } as unknown as Message
    const recipients = [
      { messageId: 'msg-1', recipientUserId: 'user-to', recipientType: 'to' },
      { messageId: 'msg-1', recipientUserId: 'user-cc', recipientType: 'cc' },
      { messageId: 'msg-1', recipientUserId: 'user-bcc', recipientType: 'bcc' },
    ]
    const users = ['user-sender', 'user-to', 'user-cc', 'user-bcc'].map((id) => ({ id, name: null, email: `${id}@example.test` }))
    const requestedUserIds: string[] = []
    const em = {
      find: jest.fn(async (entity: unknown, where: Record<string, unknown>) => {
        if (entity === Message) return [message]
        if (entity === MessageRecipient) {
          const excludedType = (where.recipientType as { $ne?: string } | undefined)?.$ne
          return recipients.filter((recipient) => recipient.recipientType !== excludedType
            && (!where.recipientUserId || recipient.recipientUserId === where.recipientUserId))
        }
        if (entity === User) {
          const ids = (where.id as { $in: string[] }).$in
          requestedUserIds.push(...ids)
          return users.filter((user) => ids.includes(user.id))
        }
        return []
      }),
      findOne: jest.fn(async () => null),
    }

    const preview = await buildForwardPreview(
      em as never,
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-to' },
      message,
    )

    expect(preview.body).toContain('To: user-to@example.test, user-cc@example.test')
    expect(preview.body).not.toContain('user-bcc')
    expect(requestedUserIds).not.toContain('user-bcc')
  })
})

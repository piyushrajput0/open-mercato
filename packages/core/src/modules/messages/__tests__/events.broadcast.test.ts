import { getDeclaredEvent } from '@open-mercato/shared/modules/events'
import '../events'

describe('messages events sent to browsers', () => {
  it.each(['messages.message.sent', 'messages.message.deleted'])('%s never carries the recipient list', (eventId) => {
    const definition = getDeclaredEvent(eventId)
    expect(definition?.clientBroadcast).toBe(true)
    expect(definition?.clientPayloadFields).toContain('messageId')
    expect(definition?.clientPayloadFields).not.toContain('recipientUserIds')
  })
})

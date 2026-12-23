---
issue: 13961
---

## Message events in the browser no longer list all recipients (#13961)

`messages.message.sent` and `messages.message.deleted` no longer carry `recipientUserIds` when they reach the browser, because the list included BCC recipients. Who receives the event did not change. Server subscribers still get the full payload.

A custom widget that reads `recipientUserIds` from these events must load the message by `messageId` instead. The message detail response shows BCC recipients only to the sender and to the BCC recipient themselves.

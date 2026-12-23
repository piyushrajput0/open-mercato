---
issue: 13975
---

## Accepted quotes are reported to the seller, not to `ADMIN_EMAIL` (#13975)

No database migration.

- When a customer accepts a quote, `POST /api/sales/quotes/accept` no longer sends an email to the instance-wide `ADMIN_EMAIL` address. It creates a `sales.quote.accepted` notification for the users of the seller's tenant who hold `sales.quotes.manage`.
- The new type uses the in-app and email channels by default. Change them per tenant in the Notification Delivery settings.
- `ADMIN_EMAIL` keeps its other uses: onboarding notices and the sender fallback.
- A user who may manage both quotes and orders can get two notices, this one and the one for the new order.
- The file `packages/core/src/modules/sales/emails/QuoteAcceptedAdminEmail.tsx` is gone. An app that imports it needs its own copy.
- The translation keys `sales.quotes.accept.adminSubject` and `sales.quotes.accept.adminEmail.*` are gone. Apps that override the text should use `sales.notifications.quote.accepted.title` and `sales.notifications.quote.accepted.body`.

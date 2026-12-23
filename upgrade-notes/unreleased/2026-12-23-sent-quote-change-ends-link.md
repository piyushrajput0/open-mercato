---
issue: 13942
---

## Changing a sent quote ends its acceptance link (#13942)

A quote that was sent to a customer goes back to `draft` when a line or an adjustment is added, changed or removed. Its acceptance link stops working. Until now this happened only for changes to the quote header.

Send the quote again after such a change. Integrations that edit lines or adjustments through `/api/sales/quote-lines` or `/api/sales/quote-adjustments` must send it again too.

Undoing a change of a sent quote restores the old lines and prices, but the quote stays a draft. The old acceptance link does not come back.

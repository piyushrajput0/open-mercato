---
issue: 13908
---

## Values inserted into workflow endpoints and webhook URLs are encoded (#13908)

No database migration.

- A value inserted into a `CALL_API` `endpoint` is now URL-encoded, for example in `/api/catalog/products/{{context.productId}}`. It fills one path segment or one query value and can no longer change the route. `{{env.*}}` values are inserted as before.
- `CALL_API` refuses the call when a value inserted into the path is empty, `.` or `..`, or contains a slash or backslash. A value that holds several path segments, for example `{{context.id}}` with `42/lines`, no longer works. Write the segments in the endpoint.
- `CALL_API` refuses an endpoint that starts with a value other than `{{env.*}}`, for example `{{context.endpoint}}`. Write the fixed route in the endpoint, or start it with `{{env.APP_URL}}`.
- A value that holds several query parameters, for example `/api/sales/orders?{{context.query}}`, no longer works. Write each parameter in the endpoint and insert only its value.
- The `CALL_WEBHOOK` action of business rules encodes values the same way, and there an encoded slash is allowed. The `CALL_WEBHOOK` activity of workflows is not changed. A business rule URL that starts with a placeholder keeps that first value as it is.

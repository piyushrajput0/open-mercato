---
issue: 13952
---

## Portal user managers cannot act on colleagues with more permissions (#13952)

No database migration.

`DELETE /api/customer_accounts/portal/users/{id}` and `PUT /api/customer_accounts/portal/users/{id}/roles` now answer `403` when the colleague holds a portal permission that the caller does not hold. A role that has only `portal.users.*` permissions can therefore no longer manage colleagues who hold, for example, `portal.orders.view`.

Portal admins are not affected. If a manager role must keep managing such colleagues, grant it the same permissions the colleagues hold.

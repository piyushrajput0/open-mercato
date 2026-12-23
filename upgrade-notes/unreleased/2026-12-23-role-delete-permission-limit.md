---
issue: 13954
---

## Deleting or renaming a role checks its permissions and API keys (#13954)

No database migration.

- `DELETE /api/auth/roles` and a rename through `PUT /api/auth/roles` now answer `403` when the role holds permissions that the caller does not hold. This includes the organizations the role covers, so a caller limited to one organization cannot rename a role for all organizations. Undoing a rename follows the same rule.
- `DELETE /api/auth/roles` answers `400` while an API key uses the role. Give the key another role or delete the key first. Undoing the creation of such a role is refused too.

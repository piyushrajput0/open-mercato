---
issue: 13950
---

## API keys without an organization follow the limits of their roles (#13950)

An API key that was created without an organization now reaches only the organizations its roles cover on these routes:

- `GET /api/business_rules/logs` and `GET /api/business_rules/logs/{id}`
- `GET /api/customers/dictionaries/kind-settings`
- `POST /api/search/embeddings/reindex` and its `cancel` route. A role that covers exactly one organization works on that organization. A role that covers several, but not all, gets 403. An organization with organizations below it counts as several.
- the scheduler routes for manual triggers, executions and queue jobs

Keys whose roles cover every organization work as before. If an integration needs the whole tenant, give its role access to all organizations.

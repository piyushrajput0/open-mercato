---
issue: 13948
---

## The `customers.list_tasks` tool needs `customers.interactions.view` (#13948)

The tool asked for `customers.activities.view` before. It now asks for the same permission as the API route it uses. The default roles have both.

A custom role with `customers.activities.view` only no longer sees this tool. Give the role `customers.interactions.view` if its users should keep it.

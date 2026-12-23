---
issue: 13981
---

## Example customer sync checks the user who changed the todo (#13981)

No database migration.

- With `example.customers_sync.enabled` and `example.customers_sync.bidirectional` on, a todo change now reaches the linked customer task only when the user who made it holds `customers.interactions.manage`. Otherwise the task stays as it is, and the sync mapping gets the status `error` with the reason in `lastError`.
- `example.todo.created`, `example.todo.updated` and `example.todo.deleted` now carry `actorUserId`. A change with no user behind it is not synced to the customer task.
- Only a deleted todo removes the customer task. An update that arrives after the todo is gone does nothing.
- When the task changes after its todo was deleted, the sync creates a new todo with a new id.
- Apps created from the template own a copy of both modules. To get the check there, copy the changes in `src/modules/example/commands/todos.ts`, `src/modules/example_customers_sync/lib/inbound-subscriber.ts` and `src/modules/example_customers_sync/lib/sync.ts`.

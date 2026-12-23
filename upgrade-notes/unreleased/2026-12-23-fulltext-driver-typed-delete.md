---
issue: 13958
---

## Full-text drivers can delete a record by its type (#13958)

`FullTextSearchDriver` has a new optional method, `deleteRecord(entityId, recordId, tenantId, options)`. Search uses it instead of `delete` and `deleteAndWait` when a driver has it. Two record types can use the same record id, and a delete by id alone could remove the wrong one.

The Meilisearch driver has the method and adds `_id` to the filterable attributes of its indexes the next time it opens them. Custom drivers without it keep working as before. Add it if your driver stores all record types in one index and finds a record by its id alone.

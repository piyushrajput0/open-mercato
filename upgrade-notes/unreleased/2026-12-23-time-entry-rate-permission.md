---
issue: 13984
---

## Setting a time entry rate requires the permission to see rates (#13984)

No database migration.

- `POST` and `PUT /api/staff/timesheets/time-entries` and the bulk save now answer 403 when the request sets `rateOverrideAmount` and the caller does not hold `staff.timesheets.rates.view` in the organization of the entry.
- On an existing entry this includes `null`, because it clears a rate the caller cannot see. On a new entry `null` is accepted as before.
- The seeded roles already hold this permission. Grant it to custom roles and API keys that set rates.
- Copying an entry or a day still carries the stored rate, also for a caller who may not see rates.

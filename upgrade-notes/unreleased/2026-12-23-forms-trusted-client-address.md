---
issue: 13989
---

## Form signing records use the trusted client address (#13989)

No database migration.

The IP address stored with a form submission and in the forms access audit now follows `RATE_LIMIT_TRUST_PROXY_DEPTH`. With the default `0` the forwarding headers are ignored and the address stays empty.

**Action behind a reverse proxy:** set `RATE_LIMIT_TRUST_PROXY_DEPTH` to the exact number of proxies in front of the app, for example `1` for one nginx or Traefik. Until then new records have no address. The full app Compose files now pass this variable to the app. Existing records are not changed.

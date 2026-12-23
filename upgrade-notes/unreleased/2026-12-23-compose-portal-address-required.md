---
issue: 13972
---

## Portal address is required in the full-app Compose stack (#13972)

`docker-compose.fullapp.yml` and `starters/docker/compose.fullapp.yml` used
`https://openmercato.com` when no portal address was set, so customer portal emails
could carry links with live tokens to a host the operator does not control.

**Operators**

- Set `PLATFORM_PORTAL_BASE_URL` to the public address of your customer portal in the
  `.env` file next to the Compose file, for example
  `PLATFORM_PORTAL_BASE_URL=https://shop.example.com`. The stack refuses to start without it,
  also when only `PLATFORM_PRIMARY_HOST` is set.
- Set `PLATFORM_PRIMARY_HOST` when you use the Traefik overlay. It no longer has a default.
- `PLATFORM_DOMAINS` now defaults to `localhost` plus `PLATFORM_PRIMARY_HOST` when that is set.
- The development stack uses `http://localhost:3000` (or your `APP_PORT`).

No database migration is needed.

---
issue: 13907
---

## Rate limits group IPv6 clients by network and cap mails per person (#13907)

No database migration.

- **IPv6 clients:** `getClientIp` from `@open-mercato/shared/lib/ratelimit/helpers` now returns the /64 network of an IPv6 address (`2001:db8:1:2::` for `2001:db8:1:2:a:b:c:d`) and the IPv4 address of an IPv4-mapped one. All limits keyed by the client address count one IPv6 network as one client.
- **Action for custom modules:** if you store or forward the result of `getClientIp`, use the new `getExactClientIp` with the same arguments. It returns the full address, as `getClientIp` did before.
- **Mails per person:** staff password reset, portal password reset and portal magic links now answer `429` after 5, 5 and 10 requests per hour for one email, whatever the client address is. Change it with `RATE_LIMIT_RESET_RECIPIENT_*`, `RATE_LIMIT_CUSTOMER_PASSWORD_RESET_RECIPIENT_*` and `RATE_LIMIT_CUSTOMER_MAGIC_LINK_RECIPIENT_*`.

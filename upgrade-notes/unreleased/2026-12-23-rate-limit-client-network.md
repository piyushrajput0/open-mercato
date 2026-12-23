---
issue: 13907
---

## Rate limits group IPv6 clients by network and cap mails per person (#13907)

No database migration.

- **IPv6 clients:** `getClientIp` from `@open-mercato/shared/lib/ratelimit/helpers` now returns the /64 network of an IPv6 address (`2001:db8:1:2::` for `2001:db8:1:2:a:b:c:d`) and the IPv4 address of an IPv6 address that carries one (IPv4-mapped, NAT64 or 6to4). All limits keyed by the client address count one IPv6 network as one client.
- **Action for custom modules:** if you store or forward the result of `getClientIp`, use the new `getExactClientIp` with the same arguments. It returns the full address, as `getClientIp` did before.
- **Mails per person:** one account now gets at most 5 staff password reset, 5 portal password reset and 10 portal magic link mails per hour, whatever the client address is. Further requests still answer `200`, but no mail is sent and the last link stays valid. With the `redis` strategy no such mail is sent while Redis is unavailable. Change it with `RATE_LIMIT_RESET_RECIPIENT_*`, `RATE_LIMIT_CUSTOMER_PASSWORD_RESET_RECIPIENT_*` and `RATE_LIMIT_CUSTOMER_MAGIC_LINK_RECIPIENT_*`.

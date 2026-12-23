---
issue: 13959
---

## Unsafe files from storage links are served as a plain download (#13959)

No database migration.

`GET /api/storage-providers/public/:token/:slug` and `GET /api/storage-providers/:provider/objects/download` now answer with `Content-Type: application/octet-stream` for every file that is not an AVIF, BMP, GIF, JPEG, PNG or WebP image. Those files were already sent as a download, only the content type is new. A page that loads a script, a style sheet or an SVG image from such a link stops working. Host those files somewhere else.

**Action for standalone apps:** add these two entries to `SANDBOXED_FILE_ROUTE_SOURCES` in your `next.config.ts`:

```ts
'/api/storage-providers/:provider/objects/download',
'/api/storage-providers/public/:token/:slug',
```

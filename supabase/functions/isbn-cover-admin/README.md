# ISBN cover administration

This function accepts service-role authorization only.

## Approve an ISBN

Send `{ "action": "approve", "isbn13": "...", "reviewer": "..." }` after visual review.
Until approval, the client receives no cover URL and uses the typographic fallback.

## Block an ISBN

Send `{ "action": "block", "isbn13": "...", "reason": "..." }`. The function deletes
the original and both WebP variants, then prevents future lookups by marking the ISBN blocked.

## Clean expired covers

Send `{ "action": "cleanup" }`. It deletes expired ready covers and stale failed cache rows
before clearing their metadata. Schedule this call from a trusted secret-bearing job; it must
never be exposed to the client.

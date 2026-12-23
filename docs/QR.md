# Room QR codes

GPIT Guest Services uses one QR system. A room QR is a permanent public identifier. A guest session is a temporary token created after a valid scan.

## Architecture

1. A hotel administrator creates a room.
2. The API stores the room and issues one active QR token in the same request. The public code is 48 hexadecimal characters from `random_bytes(24)`.
3. The QR image encodes `{FRONTEND_URL}/h/{hotelPublicCode}/r/{roomPublicCode}`.
4. The guest browser posts those two public codes to `POST /api/v1/guest/sessions`.
5. The API checks the hotel, room, and QR, then returns an opaque guest token. Only the SHA-256 hash is stored.
6. Later guest calls send `X-Guest-Token`. The API rejects missing, expired, or revoked sessions.

The guest URL is the existing `/h/{hotel}/r/{code}` route. There is no second `/q/` entry route.

QR images are generated on request with `chillerlan/php-qrcode`. They are not stored as public files.

## Database

`rooms` is unique on `(hotel_id, number)`.

`room_qr_tokens.public_code` is unique. A partial unique index allows only one `active` token per room. Revoked tokens stay in the table.

`guest_access_tokens` stores `token_hash`, `expires_at`, and `revoked_at`. Session length comes from `GUEST_SESSION_DAYS`.

Migration `2026_12_22_230000_add_guest_session_revocation` adds `revoked_at`. It does not delete existing sessions.

## Administrator workflow

1. Sign in as a hotel administrator and open **Rooms**.
2. Create a room with a number, optional floor, and optional type. The QR is created automatically.
3. Preview, download the PNG, or open **Print card**.
4. Use **Print all cards** and the browser print dialog to print or save a PDF.
5. Use **Download all PNGs** for a ZIP of active room codes.
6. Use **Generate missing QR codes** for rooms that have no active code.
7. Reissue or revoke only after the confirmation step. Both actions end current guest sessions for that room.
8. **QR history** lists earlier tokens. Historical rows are kept.

Search and filters cover room number, floor, type, room status, and QR status. The list is paged.

Printed cards and downloaded PNG files show the hotel logo when one is uploaded, the hotel name, the room number, the QR code, the hotel address, and **SCAN TO REQUEST A SERVICE**. The ZIP download uses the same card image for each room.

## Guest workflow

The guest scans the card with a phone camera. The browser opens the hotel portal for that room. No app and no account are required.

- An unknown code shows that the QR is not valid.
- A revoked code, inactive room, or inactive hotel shows that the QR is no longer active.
- An expired or revoked guest session asks the guest to scan the room QR again. Scanning a still-valid room QR creates a new session.
- Scanning a different room opens that room only. Requests stay private to the guest session that created them.

## Regeneration and revocation

Reissue locks the room row, revokes the active QR, revokes open guest sessions for that room, and creates a new code. The old printed card cannot open a new session.

Revoke locks the room, marks the active QR revoked, and ends guest sessions. An administrator can later issue a new code.

Issue returns the existing active code when one is already present. Repeated create or issue calls do not create a second active token.

## Security

- Hotel administrators can manage only their own rooms and QR codes.
- Reception and other hotel staff cannot call the admin QR routes.
- Platform administrators use separate routes and do not manage hotel QR codes.
- Public session creation is rate limited.
- Guest tokens are not written to QR URLs.
- Internal room IDs are not encoded in the QR.

## Testing

```bash
cd api
php artisan test

cd ../web
npm test
```

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| QR opens the wrong host | `FRONTEND_URL` in `api/.env` |
| Scan shows an invalid code | Hotel public code and room public code in the URL |
| Scan says the code is no longer active | Room active flag, hotel status, and whether the QR was revoked or reissued |
| Guest is asked to scan again | Session expired or staff ended sessions for that room |
| PNG download fails | PHP `gd` extension |
| ZIP download fails | PHP `zip` extension |
| Print page is blank | The room still has an active QR |

## Deployment notes

Set `FRONTEND_URL` to the public HTTPS origin. Run `php artisan migrate --force`. Enable PHP `gd` and `zip`. QR images are generated when requested, so they do not need persistent QR image storage. Guest attachments remain on the private disk and must be backed up with the database.

This QR upgrade is not production approval by itself. Namecheap hosting, HTTPS, backups, and a real phone scan still have to be verified on the live host.

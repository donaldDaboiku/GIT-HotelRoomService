# Database migration

## Supported database

MySQL is the supported database. The domain migration adds `CHECK` constraints and a stored generated column for the one-active-QR rule. `config/database.php` defaults to `mysql`. `docker/start.sh` sets `DB_CONNECTION=mysql`.

SQLite is not a fallback. Use MySQL 8.0.16 or newer, or MariaDB 10.5 or newer. Namecheap shared hosting provides MySQL.

## What was validated

On 16 October 2026, PostgreSQL 18.2 was started on `127.0.0.1:5433`. PHPUnit uses database `git_hotel_test` (`api/phpunit.xml`) and `RefreshDatabase`, which migrates that database from empty for the suite.

Command:

```bash
cd api
php artisan test
```

Result after the server was accepting connections: 16 tests, 97 assertions, passed.

On 17 October 2026 the same migrations were applied with `php artisan migrate --force` to an empty database, `git_hotel_boot`, while `APP_ENV=production` and `APP_DEBUG=false`. `migrate:rollback --step=1` removed `hotels`. Running `migrate --force` again created it. Both drill databases were dropped. `git_hotel` was not rolled back.

That PHPUnit run applies:

- `2026_10_15_093842_create_personal_access_tokens_table`
- `2026_10_15_100000_create_hotel_domain_tables`

`migrate:fresh` was not run against `git_hotel`. That database holds the local demo hotel.

## Production steps

1. Create an empty MySQL database and a user that can use only that database.
2. On Namecheap, set `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, and `DB_PASSWORD` from cPanel. `DB_URL` is optional.
3. Set `APP_KEY` before the first boot.
4. Start the container. It runs `php artisan migrate --force`.
5. Confirm `GET /api/v1/health` returns `"database":"ok"`.

Do not point production at the local role `git` or the password in `.env.example`.

## Rollback

`php artisan migrate:rollback` drops the domain tables created by the single hotel migration. That deletes hotels, rooms, requests, and users. Use it only on an empty or disposable database.

For a database that already has hotel data:

1. Stop the app so it stops writing.
2. Restore the `mysqldump` file described in `docs/BACKUP.md`.
3. Restore `storage/app/private` and `storage/app/public`.
4. Deploy the previous image if the failure was caused by a schema change.

This audit did not take or restore a production dump.

## Data already in git

`api/database/database.sqlite` was committed before SQLite support was removed. This working tree stops tracking it. History on GitHub still contains that blob until a commit that removes it is pushed. Do not use that file for production data.

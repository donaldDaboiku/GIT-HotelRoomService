# Backup and restore

Back up the MySQL database and the two storage trees. A database dump without the files loses logos, menu images, and fault photos.

## What to copy

| Path | Contents |
| --- | --- |
| Database `git_hotel` | Hotels, users, requests, money, audit rows |
| `api/storage/app/private` | Guest fault photos. Not public. |
| `api/storage/app/public` | Logos and menu images, served through `public/storage` |
| `api/.env` | Stored with the secret backup, not in git |

## Dump

```bash
mysqldump --host=127.0.0.1 --port=3306 --user=git --single-transaction --routines --triggers --result-file=git_hotel.sql git_hotel
```

Use the production host, port, and user in place of the local values. Store the dump off the application server. Pass the password with a defaults file or `MYSQL_PWD` in the operator environment. Do not put the password on a shared command line.

## Restore

Stop the API so requests are not written during the restore.

```bash
mysql --host=127.0.0.1 --port=3306 --user=git --execute="CREATE DATABASE IF NOT EXISTS git_hotel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql --host=127.0.0.1 --port=3306 --user=git git_hotel < git_hotel.sql
```

Copy `storage/app/private` and `storage/app/public` back to the same paths, then run `php artisan storage:link` if `public/storage` is missing.

Confirm `APP_KEY` matches the environment that encrypted any framework data. Guest and staff tokens are hashes and random strings; they do not depend on `APP_KEY`, but changing the key invalidates encrypted Laravel payloads such as cookies.

## After restore

1. `php artisan migrate --force` if the dump is behind the current code.
2. Open one known room link and one staff account.
3. Confirm a private attachment downloads only for staff at that hotel.

Test restores on a copy. Do not restore a production dump over the live database without a fresh dump taken immediately before.

Earlier local restore drills used PostgreSQL. Those copies were removed. The current supported database is MySQL.

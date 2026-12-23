# Local setup

PHP 8.4, Composer, Node 22 or newer, and MySQL 8.0.16 or newer. This machine uses the Laragon MySQL server on port **3306**.

## Database

With Docker:

```bash
docker compose up -d
docker compose exec mysql mysql -ugit -pgit_local_dev -e "CREATE DATABASE IF NOT EXISTS git_hotel_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON git_hotel_test.* TO 'git'@'%';"
```

Without Docker, create the user and both databases on the MySQL server listening on 3306:

```sql
CREATE DATABASE git_hotel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE git_hotel_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'git'@'127.0.0.1' IDENTIFIED BY 'git_local_dev';
CREATE USER 'git'@'localhost' IDENTIFIED BY 'git_local_dev';
GRANT ALL PRIVILEGES ON git_hotel.* TO 'git'@'127.0.0.1';
GRANT ALL PRIVILEGES ON git_hotel.* TO 'git'@'localhost';
GRANT ALL PRIVILEGES ON git_hotel_test.* TO 'git'@'127.0.0.1';
GRANT ALL PRIVILEGES ON git_hotel_test.* TO 'git'@'localhost';
```

`git_local_dev` is the local development password. Use a different password outside this machine and put it only in `.env`.

## API

```bash
cd api
composer install
copy .env.example .env
php artisan key:generate
php artisan migrate
php artisan storage:link
```

Set `SEED_PASSWORD` in `.env` to at least 10 characters, then:

```bash
php artisan db:seed
php artisan hotel:links
php artisan serve
```

The API listens on http://127.0.0.1:8000. `QUEUE_CONNECTION=sync` stores in-app notifications during the request. No queue worker is required.

## Web

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` and `/storage` to the Laravel server. Leave `VITE_API_URL` empty for that proxy. Set it to the public API origin when the two apps are hosted on different domains.

## Environment

| Variable | Purpose |
| --- | --- |
| `APP_KEY` | Laravel encryption key. Generated locally. Never commit `.env`. |
| `APP_URL` | API origin used in public file URLs. |
| `DB_*` | MySQL connection. Tests use `git_hotel_test` from `phpunit.xml`. |
| `FRONTEND_URL` | Origin encoded in room QR codes. |
| `CORS_ALLOWED_ORIGINS` | Browser origins allowed to call the API. |
| `GUEST_SESSION_DAYS` | Lifetime of a guest room session. |
| `SEED_PASSWORD` | Password for demo accounts. Required only by the seeder. |

`APP_DEBUG` must be `false` in production.

## Tests

```bash
cd api && php artisan test
cd web && npm test && npx tsc -b
```

## Troubleshooting

- Guest page says the QR is not valid: the hotel or room public code is unknown, or `FRONTEND_URL` does not match the site you opened.
- Guest page says the QR is no longer active: the token was revoked or reissued, or the room or hotel is inactive.
- Guest page asks to scan again: the guest session expired or staff ended sessions for that room.
- Staff sign-in says the hotel is not active: a platform administrator suspended it.
- Images 404: run `php artisan storage:link`.
- MySQL access denied: confirm `DB_PORT=3306`, the `git` user exists, and the password matches `.env`.
- Login works once and then every later test user looks like the first: the test client must forget the auth guard between HTTP calls. `tests/TestCase.php` does this. Production PHP starts a new request each time.

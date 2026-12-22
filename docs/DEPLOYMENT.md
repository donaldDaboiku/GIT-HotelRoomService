# Deployment

The production host is Namecheap shared hosting with cPanel. Do not use Render. `render.yaml` is not part of this project.

This app needs PHP 8.3 or newer and PostgreSQL. On Namecheap, PostgreSQL is included on **Stellar Plus** and **Stellar Business**. The entry Stellar plan does not include PostgreSQL. Namecheap currently lists shared PostgreSQL as 10.23. This project is developed against PostgreSQL 16 and newer. If `php artisan migrate --force` fails on 10.23, move the database to a Namecheap VPS running PostgreSQL 16 or newer. Do not switch the app to MySQL.

Build the React app on your computer. Upload the built files. Shared hosting does not need Docker, nginx, or `npm run dev`.

## What to upload

Keep the Laravel app outside the public web root.

```text
/home/USERNAME/git-hotel/          Laravel app (api/), including .env and vendor
/home/USERNAME/git-hotel/public/   document root, plus the React build
```

If the plan will not change the document root away from `public_html`, put the Laravel app in `/home/USERNAME/git-hotel` and copy `api/public` into `public_html`. Then change the two paths in `public_html/index.php` from `__DIR__.'/../'` to the absolute path of `/home/USERNAME/git-hotel/`. Never put `.env`, `vendor`, or `storage/app/private` inside `public_html`.

## On your computer

```bash
cd web
npm ci
npm run build
```

Copy everything inside `web/dist` into `api/public`. Keep `api/public/index.php` and `api/public/.htaccess`. The build adds `index.html` and `assets/`.

Leave `VITE_API_URL` empty. The browser then calls `/api/v1` on the same domain.

## On Namecheap

1. In cPanel, select PHP 8.4. Enable `pdo_pgsql`, `pgsql`, `gd`, `fileinfo`, `mbstring`, `openssl`, and `zip` if any of those are off. `gd` is required for QR PNG downloads. `zip` is required for bulk QR downloads.
2. Create a PostgreSQL database and a user in cPanel. Grant that user access to that database only. cPanel prefixes both names with the account name.
3. Upload the `api` folder to `/home/USERNAME/git-hotel`.
4. Enable SSH in cPanel if it is off, then from the SSH terminal:

```bash
cd ~/git-hotel
composer install --no-dev --optimize-autoloader
cp .env.example .env
php artisan key:generate
```

5. Edit `.env`:

| Variable | Value |
| --- | --- |
| `APP_ENV` | `production` |
| `APP_DEBUG` | `false` |
| `APP_URL` | `https://your-domain.example` |
| `FRONTEND_URL` | `https://your-domain.example` |
| `CORS_ALLOWED_ORIGINS` | `https://your-domain.example` |
| `DB_CONNECTION` | `pgsql` |
| `DB_HOST` | `localhost` |
| `DB_PORT` | `5432` |
| `DB_DATABASE` | the cPanel PostgreSQL database name |
| `DB_USERNAME` | the cPanel PostgreSQL user |
| `DB_PASSWORD` | the password you set in cPanel |
| `CACHE_STORE` | `file` |
| `SESSION_DRIVER` | `file` |
| `QUEUE_CONNECTION` | `sync` |

Do not use the local password `git_local_dev`. Do not commit `.env`.

6. Point the domain document root at `git-hotel/public`, or copy `public` into `public_html` as described above.
7. Turn on SSL in cPanel and wait until `https://your-domain.example` loads. `.htaccess` redirects HTTP to HTTPS.
8. Run:

```bash
php artisan migrate --force
php artisan storage:link
php artisan config:cache
php artisan view:cache
php artisan route:cache
```

`storage` and `bootstrap/cache` must be writable by the web user. `php artisan storage:link` must succeed, otherwise hotel logos and menu images return 404.

9. Open `https://your-domain.example/api/v1/health`. The response must be `{"data":{"status":"ok","database":"ok"}}`.
10. Open `https://your-domain.example/staff/login` and confirm the staff sign-in page loads. A refresh on that URL must still show the page, not a 404.

Do not seed the demo hotel on the live database. Create the platform administrator yourself, then create each hotel from the platform screen.

QR codes use `FRONTEND_URL`. After the domain is live, print the room cards from the hotel administrator screen. An old localhost link will not open the live room.

## Production checks

- HTTPS is on and HTTP redirects to it.
- `APP_DEBUG=false`.
- The PostgreSQL user can use only this database.
- `storage/app/private` is outside the document root.
- No `.env` file is inside the document root.
- Online payment stays off. The settings endpoint rejects `allow_online_payment: true`.
- Email, SMS, and WhatsApp preferences are stored only. The app does not send those messages.

## Health

`GET /api/v1/health` returns the API status without hotel data. Platform administrators also have `GET /api/v1/platform/health` for hotel counts.

## Security headers

Apache and LiteSpeed read `api/public/.htaccess`. That file sets the browser security headers, including the content security policy for the React app, and HSTS when the request is HTTPS. The API also sets its own headers on JSON responses.

## Backups

Use the cPanel backup tool for the account, and also take a PostgreSQL dump as described in `docs/BACKUP.md`. A file backup without the database does not restore requests or rooms.

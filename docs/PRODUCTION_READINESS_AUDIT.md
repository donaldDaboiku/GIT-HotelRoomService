# Production readiness audit

Date: 16 October 2026.

Stack inspected: React 19 + TypeScript + Vite 8 in `web/`, Laravel 13 REST API in `api/`, MySQL, Laravel Sanctum bearer tokens for staff, opaque guest tokens, one Docker image for production.

## Release status

**NOT READY FOR PRODUCTION**

Update: 23 December 2026. Dependency advisories found on that date were cleared by updating Laravel to 13.49.0 and the locked frontend packages (React Router 7.18.8, Vite 8.4.5, Vitest 4.1.12). Tests, a production boot, and a local backup restore passed. See `docs/TEST_REPORT.md`. The Namecheap host, HTTPS, and a real phone scan of a printed QR card are still unverified. The supported database is now MySQL. Earlier local drills used PostgreSQL.

The application code for guest ordering, staff workflow, hotel isolation, and PostgreSQL startup is in place. On 17 October 2026 a clean PostgreSQL database was booted with `APP_ENV=production`, `APP_DEBUG=false`, and the existing application key. Migrations, the health check, a backup restore, and a migration rollback were executed against that database. The production host is now Namecheap, not Render. That Namecheap account has not been deployed from this machine.

## What was inspected

- Routes in `api/routes/api.php` and `web/src/App.tsx`.
- Auth middleware, guest tokens, tenant checks, uploads, QR printing, status workflow, CORS, and security headers.
- Migrations, `render.yaml`, `Dockerfile`, `docker/start.sh`, and `docker/nginx.conf`.
- Existing tests, `.env.example`, and prior Render failure logs (SQLite used because `DATABASE_URL` was absent).

## Issue register

| ID | Severity | Where | Evidence | Impact | Fix | Test |
| --- | --- | --- | --- | --- | --- | --- |
| PR-01 | High | `api/database/database.sqlite` tracked on `origin/main` | `git ls-files` previously listed the file. Working tree now stages its removal. | A local database file is in git history and the current remote commit. | Stop tracking it. Ignore `*.sqlite*`. Keep it out of the Docker build. | `git status` shows the deletion staged. Not pushed. |
| PR-02 | High | Namecheap host | The previous public deploy target was Render. That config has been removed. | The live site is not up until Namecheap has PHP, MySQL, `.env`, and SSL. | `docs/DEPLOYMENT.md` describes the cPanel steps. `api/public/.htaccess` serves the React app and sends `/api` to Laravel. | Not run on Namecheap. Local health check passed on 17 October 2026. |
| PR-03 | High | `web/src/api/client.ts`, guest layout | Staff bearer tokens and guest tokens are stored in `localStorage`. | A script injection on the site can read those tokens. | Content security policy on the pages. Cookie migration was not done; it would replace the current bearer design. | Header test on `/api/v1/health`. Browser login still uses the existing token storage. |
| PR-04 | Medium | `web/src/admin/PrintPage.tsx` | The print page inserted the QR SVG with `dangerouslySetInnerHTML`. | Markup from the SVG response could run in the page. | Render the SVG as an image blob. | Browser: room 101 print card shows the QR image. |
| PR-05 | Medium | API and nginx | API responses had no content security policy or HSTS. | Clickjacking and missing transport policy on the public site. | Headers added in `SecurityHeaders` and `docker/nginx.conf`. | `GET /api/v1/health` returned `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`. HSTS on Render was not observed. |
| PR-06 | Medium | `RequestWorkflow` | Status and assignment updates did not lock the request row. | Two staff updates could interleave. | `lockForUpdate()` inside the existing transactions, then re-check the status. | Existing transition and assignment tests passed after the change. A parallel race test was not added. |
| PR-07 | Closed | `api/routes/web.php` | `route:cache` used to fail on a closure. | Operators could not cache routes. | `Route::view('/', 'welcome')` is in place. `php artisan route:cache` succeeded on 23 December 2026 and the cache was cleared. | Cache command succeeded. |
| PR-08 | Low | Password recovery | No public reset route. Hotel admins reset staff passwords in the dashboard. | Staff who forget a password need an administrator. Mail is not configured, so an email reset was not added. | Left as designed. | Login and logout tests pass. |
| PR-09 | Low | Notifications and payments | In-app notifications only. Online payment stays off. | Guests are not emailed or charged online. | No provider was invented. | Existing order and report tests still pass. |

## Release notes

### Behavior

- QR print cards display the code as an image instead of injecting SVG markup.
- API responses include a content security policy and, on HTTPS, HSTS.
- The Docker site sends browser security headers. HSTS is included only when `X-Forwarded-Proto` is `https`.
- Request status changes and assignments lock the request row before writing.

### Database

- The supported database is MySQL. The domain migration uses MySQL check constraints and a generated unique column for one active QR token per room.
- `api/database/database.sqlite` is removed from the index in this working tree. Commit and push that deletion before the next image build so the remote commit no longer carries the file.

### Compatibility

- Staff and guest authentication is unchanged.
- `VITE_API_URL` stays empty for the same-origin Docker site.
- `/api/v1/health` is unchanged.

## Production release checklist

| Check | Result |
| --- | --- |
| Critical and high code defects fixed or explicitly left with a mitigation | PR-04, PR-05, PR-06, PR-07 fixed. PR-01 fixed locally, not on the remote. PR-02 and PR-03 remain. |
| Authentication and logout | Passed in PHPUnit and in the browser with the Aurora hotel administrator. |
| Hotel isolation | Passed in `test_roles_and_hotels_are_isolated`. |
| Backend tests | 16 passed, 97 assertions, after PostgreSQL on port 5433 was started. |
| Frontend production build | `npm run build` succeeded. |
| Migrations on a clean test database | Passed through PHPUnit `RefreshDatabase` on `git_hotel_test`. |
| Guest and staff workflows | Staff login and QR print verified in the browser. Guest ordering was not repeated in this pass; the existing feature tests cover submission, totals, and privacy. |
| No hardcoded production secrets | `.env.example` uses placeholders. Local demo values are labeled local-only. |
| Production mode, health, backup restore, rollback | Passed on local PostgreSQL 18.2. See `docs/TEST_REPORT.md`. |
| HTTPS and a Namecheap deploy | Not run. This machine has no Namecheap login. |
| Dependency advisories | Composer and npm audits reported none. |

Go/no-go: **no-go** until the blockers in `docs/SECURITY_AUDIT.md` are closed on the host and the SQLite removal is pushed.

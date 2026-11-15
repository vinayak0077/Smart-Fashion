<!-- @path: README.md -->
# Smart Fashion

Men's fashion online shop. Plain JavaScript pages built with Vite, hosted on Netlify, with Supabase as the backend (database, login, image storage, small server functions) and Razorpay for online payments.

**Honest status:** the code is written phase by phase. Many parts have only been checked by unit tests or database tests, not in a live browser or on live Razorpay. The list of what is still unchecked is in `docs/LAUNCH_CHECKLIST.md` and `PROGRESS.md`. Do not open the shop to customers until that checklist is done.

## What you need first
- Node.js 20.19 or newer (`node -v`) and git.
- A Supabase project (use a separate **development** project for testing, another for the live shop).
- A Netlify account (hosting).
- Later, for payments and email: Razorpay account, Resend (or another email service) and Cloudflare Turnstile (captcha).

## Set up on your computer
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the three public values (never put a secret here):
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (Supabase, Project Settings, API)
   - `VITE_SITE_URL` (for local work: `http://localhost:5173`)
3. Create the database: open the Supabase SQL Editor and run every file in `supabase/migrations/` in file-name order. Each file is safe to run again.
4. Optional demo data (development project only): run the files in `supabase/seed/demo/` in order, then `supabase/seed/content_pages_templates.sql`.
5. Create your own account on the site (`/signup`), confirm the email, then run `supabase/seed/provision-owner.sql` once (edit the email inside it first) to make that account the Owner.
6. `npm run dev` and open `http://localhost:5173`. The admin is at `/admin/login.html` (the Owner must set up an authenticator app on first login).

## Server secrets (never in code, never in `.env.local`)
Set them as Supabase Edge Function secrets (steps and deploy commands: `supabase/functions/DEPLOY.md`):
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`, `EMAIL_WORKER_SECRET`, `SITE_URL`, `TURNSTILE_SECRET_KEY`.
Deploy a function with `supabase functions deploy <name> --use-api`.

## Netlify settings
- Build command `npm run build`, publish directory `dist` (already in `netlify.toml`).
- Site variables: `VITE_BACKEND=supabase`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`, `VITE_RAZORPAY_KEY_ID` (public key id only), `VITE_CAPTCHA_SITE_KEY`.
- For the search-engine tags and the sitemap (Edge Functions, scope **Functions**): `SITE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Without them product pages still work, but they have no SEO tags and no sitemap.

## Everyday commands
| Command | What it does |
|---|---|
| `npm run dev` | local site with clean URLs |
| `npm test` | unit and contract tests |
| `npm run lint` | code rules and design-token check |
| `npm run build` | builds `dist/` (also writes `_redirects` and `_headers`) |
| `npm run check:headers` | audits `dist/_headers` (run after build) |
| `npm run check:launch` | fails while demo data, TEMPLATE text, placeholder pages or missing brand files remain (run after build, before launch) |
| `npm run test:e2e` | browser tests (first time: `npx playwright install chromium`) |

Browser tests place real test orders, so they only run with `E2E_ALLOW_ORDERS=yes`. Variables for each test are at the top of `tests/e2e/*.spec.js`. Run `npm run test:e2e -- a11y` for the accessibility check (places no orders).

## Database tests
Files in `supabase/tests/db/` (t00 to t22). Paste one into the Supabase SQL Editor and run it. A good run ends with a red error that starts `ALL n CHECKS PASSED` (on purpose: it undoes its test rows). A bad run starts `FAILED`. Run them on the development project only.

## Troubleshooting
- **"Setup required" screen:** a `VITE_` value is missing or wrong in `.env.local` (the screen names the variable, never its value). Restart `npm run dev` after editing.
- **Page is blank, red errors in the browser Console (F12):** copy the first red line; it usually names the file.
- **A page says "not found" in dev:** the URL is not in `routes.config.js`, or its `.html` file is missing.
- **Function answers `CONFIG_MISSING` (503):** a secret from the list above is not set.
- **Function answers `SERVER_ERROR` and the log says "permission denied for table":** a database permission (GRANT) is missing; see `supabase/functions/DEPLOY.md`.
- **No emails arrive:** emails are queued in the database and sent by the `send-email` function on a timer; check the secrets and that the timer is set.
- **Customers cannot log in after signup:** email confirmation in Supabase Auth is not working (SMTP not set up, or the redirect URL is not allowed).
- **Build warns about `VITE_SITE_URL`:** canonical and sharing links would carry a placeholder; set the variable in Netlify.
- **`npm run test:e2e` fails on a field or button name:** those tests find fields by their visible words; send the error text so the test can be matched.

## Where to read more
`ARCHITECTURE.md` (how it fits together), `CONTRACTS.md` (function names and data shapes), `DECISIONS_LOG.md` (why things were decided), `docs/BACKUP_RESTORE.md`, `docs/MIGRATION_GUIDE.md`, `docs/LAUNCH_CHECKLIST.md`.

<!-- END OF FILE -->

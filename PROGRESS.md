# PROGRESS

**Last updated:** end of Phase 0 (31 October 2026).

## Current status

**Phase 0 is built and every check that can run in my workspace passes.** Two things I could not do there need
you (they are marked ⚠ below): run the real-browser tests, and look at the pages in your own browser.
**Do not start Phase 1 until you have done the "Before you continue" steps at the bottom.**

## Checklist

- [x] **Phase 0** - Decisions, scaffold and tooling (built; ⚠ browser checks waiting for you)
- [ ] Phase 1 - Database, security and server logic
- [ ] Phase 2 - Application layers and shared components
- [ ] Phase 3 - Storefront browsing
- [ ] Phase 4 - Authentication, cart and wishlist
- [ ] Phase 5 - Checkout, payments and order confirmation
- [ ] Phase 6 - Account, returns, support, reviews and content pages
- [ ] Phase 7 - Admin foundation
- [ ] Phase 8 - Admin modules
- [ ] Phase 9 - Hardening and launch readiness

### Phase 0 steps (PART 4)
- [x] 1. Review PART 1 decisions (all 35 adopted; notes in DECISIONS_LOG.md section 1)
- [x] 2. Folders and tooling: Vite multi-page, ESLint, Prettier, Vitest, Playwright config
- [x] 3. `.env.example`, `.gitignore`, `netlify.toml`, `robots.txt`, git repository
- [x] 4. `routes.config.js` driving dev rewrites and generated `_redirects`; generated `_headers` with CSP
- [x] 5. `tokens.css` (exact copy), base styles, self-hosted fonts, `check:contrast`, `lint:tokens`, Supabase-import ESLint rule
- [x] 6. `src/core/*` utilities, `src/config` with `assertConfig()`, "Setup required" screen, shared page shell
- [x] 7. ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md
- [ ] ⚠ Run the 3 browser checks on your own computer (see "Before you continue")

## Where to resume

**Next step: Phase 1 - Database, security and server logic**, after the "Before you continue" list is done.
To resume in a new chat: upload `projectsf_v2.txt` and this project (zip), then say:
> "Read PROGRESS.md, ARCHITECTURE.md, CONTRACTS.md and DECISIONS_LOG.md, then PART 0-3 and the PHASE 1 section of PART 4 of projectsf_v2.txt. Do PHASE 1 only."

## Known gaps and things waiting on you

| Item | Detail |
|---|---|
| ⚠ Real-browser tests not run | `tests/e2e/shell.spec.js` is written but my workspace could not download a browser. Run it yourself (below). |
| ⚠ Content-Security-Policy not tested on a live server | The header text is generated and unit-tested. Whether Netlify merges or replaces the `/admin/*` rule, and whether Razorpay's checkout works under it, needs a real deploy (Phase 5/9). |
| Brand assets missing | `public/favicon.svg` is a placeholder. Needed from you: logo (SVG and PNG), favicon set, `public/brand/og-default.jpg` (1200x630), apple-touch-icon (180x180), hero photographs. |
| Hero text contrast | Needs the real hero photo. With the 40% scrim, white text stays readable only where the photo is no brighter than about 186/255 grey. |
| `bootstrap.js`, `status-labels.js` | Not yet created; need Phase 2 services (DECISIONS_LOG P0-13). |
| Placeholder pages | 21 placeholder pages exist. `src/pages/placeholder.js` is deleted when the last one is replaced. |
| Supabase SDK, Chart.js, marked | Not installed yet; added in the phase that uses them. |
| Git author | First commit uses a placeholder author (see below to fix). |
| `npm audit` findings | 5 moderate findings in dev tooling (ESLint's `minimatch`); production dependencies: 0. Not auto-fixed because npm's suggested fix would downgrade ESLint to v4. See DECISIONS_LOG P0-25. Re-check at the start of Phase 9. |

## Before you continue (what YOU must do)

1. **Unzip** `smart-fashion-phase0.zip`. Open a terminal **inside** the `smart-fashion` folder.
2. Install Node.js 22 (from nodejs.org, "LTS" version) if you have not. Check with `node -v` (should print v22.x or v20.19+).
3. Run `npm install`. Then run the commands in the final report and confirm you see the same results.
4. Run the browser tests once: `npx playwright install chromium` then `npm run test:e2e`.
5. Open `http://localhost:5173/shop`, `/products/anything`, `/admin` in your browser after `npm run dev`. Open the browser console (F12). You should see the placeholder card and **no red errors**.
6. Set your own git identity and fix the first commit's author:
   ```
   git config user.name "Your Name"
   git config user.email "you@example.com"
   git commit --amend --reset-author --no-edit
   ```
7. **Prepare for Phase 1** (from PART 0.5 and decision D23; you can do this while Phase 0 is reviewed):
   - Create a **Supabase account** and a **development project** (free plan is fine for dev; see the project-limit note in DECISIONS_LOG D23). Write down the project URL, the public ("anon" or "publishable") key and the database password. **Never paste the service-role/secret key into this project or into any chat.**
   - Install the **Supabase CLI** and the **Docker Desktop** app (the CLI needs Docker to run the database locally).
   - Create a **GitHub** account/repository and a **Netlify** account (you will connect them later).
   - Decide your **business details**: legal business name, GSTIN (if registered), support email, registered address, brand name spelling. Ask your accountant about GST settings (D07).
   - Decide an **email provider** for order emails (D12/D20) and create an account.
   - Create **Razorpay** (test mode is enough for now) and **Cloudflare Turnstile** accounts. You only need the public site keys for Phase 1-4 testing.

## Commands (quick reference)

| Command | Does |
|---|---|
| `npm run dev` | start the dev site at http://localhost:5173 |
| `npm run build` / `npm run preview` | production build / serve it at http://localhost:4173 |
| `npm test` | 117 unit tests |
| `npm run lint` | ESLint + no-raw-colours check |
| `npm run format:check` / `npm run format` | check / fix formatting |
| `npm run check:contrast` | colour contrast check |
| `npm run test:e2e` | real-browser tests |

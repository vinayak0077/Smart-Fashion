<!-- @path: docs/LAUNCH_CHECKLIST.md -->
# Launch checklist

How to use: go top to bottom. Write the date and result in the last column. A line with no result is NOT done. Items marked "you" cannot be done by code.

## 1. Code and database checks (run on the development project first)
| Check | How | Result |
|---|---|---|
| Unit tests | `npm test` (expect 87 files) | 11 Nov 2026: 87 files / 910 tests passed (owner-reported) |
| Lint | `npm run lint` | 11 Nov 2026: passed after the seo-tags.js fix; token check 434 files (owner-reported) |
| Database tests | run `supabase/tests/db/t00` to `t22` in the SQL Editor; each must say `ALL n CHECKS PASSED` (t21: 37, t22: 38) | 11 Nov 2026: t21 (37) and t22 (38) passed (owner-reported). Others earlier per PROGRESS.md; re-run all before launch |
| Build | `npm run build` with the live values for the `VITE_` variables | 11 Nov 2026: passed after the article-card.js fix (owner-reported; run again with the LIVE values before launch) |
| Header audit | `npm run check:headers` | 11 Nov 2026: OK (text only; still check a live site with curl -I) |
| Launch check | `npm run check:launch` must pass (no demo data flag, no TEMPLATE text, no placeholder pages, no components-test page, brand files present, robots.txt) | 11 Nov 2026: FAILED with 12 blockers, all launch-day tasks, see section 4A |
| Phase 8 end-to-end (PART 7 section 22) | by hand in the admin: create a product, see it in the shop, buy it with a test payment, process, return and refund it, check reports and the audit log | |
| Admin browser checks 8-D to 8-N | open each admin page with F12 open; no red Console errors; try save, filter, export | |
| Browser purchase and return tests | `E2E_ALLOW_ORDERS=yes E2E_PRODUCT_SLUG=<slug> npm run test:e2e` | |

## 2. Quality audits (you)
| Check | How | Result |
|---|---|---|
| Lighthouse | Chrome, F12, Lighthouse tab, run on home, a category, a product, cart, checkout (mobile). Write the four scores per page. Aim: Performance 90+, Accessibility 95+, Best Practices 95+, SEO 95+ | |
| axe | `npm run test:e2e -- a11y`; fix every serious or critical problem; write the count of minor ones | |
| Keyboard pass | unplug the mouse idea: Tab through home, product, cart, checkout, login. Every control reachable, visible focus, no trap, Esc closes menus and dialogs | |
| Screen reader pass | NVDA (Windows) or VoiceOver (Mac/iPhone) on the same pages. Buttons and fields have names, errors are announced | |
| Content-Security-Policy in a real browser | open the live site with F12 Console; no "Refused to load" lines on any page, including checkout with the Razorpay window and the admin | |
| Layout shift and image loading | Lighthouse CLS under 0.1; the first big image on home and product is not lazy-loaded | |

## 3. Accounts and keys (you)
| Item | Detail | Result |
|---|---|---|
| Razorpay LIVE keys | KYC finished; set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` as Supabase secrets; set `VITE_RAZORPAY_KEY_ID` (live id) in Netlify; create the LIVE webhook (see `supabase/functions/DEPLOY.md`); do one real small payment and one refund | |
| Razorpay TEST run (skipped earlier) | test payment, webhook, order emails, cart cleared after payment, on the development project BEFORE going live | |
| Email (SMTP/Resend) | domain verified (SPF, DKIM); `EMAIL_API_KEY`, `EMAIL_FROM`, `EMAIL_PROVIDER`, `EMAIL_WORKER_SECRET` set; the `send-email` timer runs; place a COD test order and receive the email | |
| Supabase Auth email | confirmation and password-reset emails arrive (custom SMTP set in Dashboard, Authentication); site URL and redirect URLs list the live address | |
| Password reset limit | Dashboard, Authentication, Rate Limits: write the value here. (It is Supabase's own limit; `t22` does not cover it) | |
| Captcha | `TURNSTILE_SECRET_KEY` and `VITE_CAPTCHA_SITE_KEY` set (without the secret, guest forms skip the captcha) | |
| Google sign-in | credentials set and tested, or the button removed (it was never verified) | |
| Netlify variables | `VITE_BACKEND`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL` (live address), and for Functions: `SITE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` | |
| SEO functions on live Netlify | view the page source of a product: title, description, canonical, Open Graph, JSON-LD; open `/sitemap.xml`; a draft or archived product is NOT in it | |
| Search engine and sharing | submit `/sitemap.xml` in Google Search Console; test one product link in a sharing preview | |
| Domain and HTTPS | live domain on Netlify, HTTPS on, `www` redirect chosen | |

## 4. Shop content and rules (you)
| Item | Detail | Result |
|---|---|---|
| Policy pages | About, Shipping, Returns, Privacy, Terms: replace every "TEMPLATE - REVIEW BEFORE LAUNCH" text with reviewed text (have a lawyer or qualified adviser read Privacy and Terms) | |
| GST settings | Admin, Settings: business name, GSTIN, state, tax rates by product class, "prices include tax" choice; place test orders in-state and out-of-state and check CGST/SGST vs IGST and the invoice | |
| Shipping | zones, rates, PIN codes, Cash on Delivery charge checked with real PIN codes | |
| Brand files | `public/brand/logo.svg`, `public/brand/og-default.jpg`, `public/apple-touch-icon.png`, hero photos | |
| Demo data absent | all rows with `is_demo = true` removed from products, categories, collections, coupons, content, shipping and settings; shop shows only real products. (A removal script has NOT been written: ask for one, run it on a copy first) | |
| Owner account | the real Owner has MFA set up; test staff accounts removed; no account uses a shared password | |
| Support contact | contact form works; the inbox address in Settings is monitored | |

## 4A. Launch-day tasks (found by `npm run check:launch` on 11 Nov 2026)
Do NOT do these on the development site: they would make it look live, or break tests. Do them when you go live, then run `npm run check:launch` until it ends without "FAILED". It checks files only, not database rows.
| Task | Detail | Done |
|---|---|---|
| Live site address | set `VITE_SITE_URL` to the live address starting with `https://` in Netlify (local `http://localhost` is right for development) | |
| robots.txt sitemap line | add `Sitemap: https://YOUR-DOMAIN/sitemap.xml` to `public/robots.txt` once the domain is known | |
| Delete the developer page | delete `components-test.html`, then run `npm test` to confirm nothing used it | |
| Logo | `public/brand/logo.svg` (you supply it) | |
| Sharing picture | `public/brand/og-default.jpg`, 1200 x 630 | |
| Phone icon | `public/apple-touch-icon.png`, 180 x 180 | |
| Remove "noindex" from 7 pages | `index.html`, `shop.html`, `category.html`, `collection.html`, `product.html`, `articles.html`, `article.html` (it keeps Google off the test site). Upload them to me to edit. Leave cart, checkout, account, admin, login and other private pages with noindex | |
| Re-run | `npm run build` with live values, then `npm run check:headers` and `npm run check:launch` | |

## 5. Safety (you)
| Item | Detail | Result |
|---|---|---|
| Backups | plan has backups checked; one full restore drill done (`docs/BACKUP_RESTORE.md`); date | |
| Secrets | none in git (search the git history for pasted keys: nothing found); keys saved in a password manager | |
| Separate projects | live shop uses its own Supabase project, not the development one | |
| Rate limits | `t22` passed; Supabase Auth limits written above | |
| Monitoring | someone checks Netlify deploy status, Supabase function logs and the admin "Needs attention" box daily during the first weeks | |

## 6. Known open items and unverified parts (as of 11 Nov 2026)
This list is what is NOT proven. Do not delete a line until you have checked it.
- Phase 8 ACCEPT (end-to-end in a browser) and browser checks 8-D to 8-N: not done.
- Online payment (Razorpay test), webhook, order emails, cart clearing after online payment: not tested.
- Google sign-in: never verified. Email verification for new accounts was the blocker for several checks (invite with a new email, add existing account, change role, disable/enable, notification bell actions, activity-log filters).
- Edge Functions `admin-customer-actions` and `admin-support-reply`: deployed (owner-reported) but their calls are not tested in a browser.
- Migration `20261111001600_seo_public_reads.sql` and tests `t21`, `t22`: written, run not reported.
- SEO and sitemap Edge Functions: not tested on a live Netlify site.
- Playwright tests: written; locators for the address form, size picker, payment choice and sign-in form are guesses until a first run.
- Real `npm test` and `npm run lint` after the Phase 8 and Phase 9 files: reported for 8-N (83 files); not reported for Phase 9 files.
- Refunds that Razorpay finishes later are not picked up (webhook ignores refund events); after-paid steps not fully wired; only the refund email is queued (see DECISIONS_LOG P1-51, P1-53).
- Remaining outside dependencies: Razorpay, an email service, Cloudflare Turnstile, Supabase (plan with backups), Netlify, your domain.

## 7. Sign-off
Date: ____  Done by: ____  Everything in sections 1 to 5 has a result and section 6 was re-read: yes / no

<!-- END OF FILE -->

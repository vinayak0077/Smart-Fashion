<!-- @path: docs/BACKUP_RESTORE.md -->
# Backup and restore

**Honest status:** nothing in this guide has been run yet. Do one full practice restore into a spare Supabase project BEFORE launch. A backup you have never restored is only a hope.

## What must be saved
| Part | Where it lives | Saved by |
|---|---|---|
| Orders, products, customers, settings, audit log | Supabase database | Supabase backups + your own dump (A) |
| Product and content pictures | Supabase Storage buckets `product-images`, `content-images` | your own copy (B) |
| Customer files (avatars, return photos) | private buckets | your own copy (B) |
| Login accounts | Supabase Auth (inside the database, schema `auth`) | database backup |
| Code and migrations | git | your git host (push to a remote!) |
| Secrets (Razorpay, email, Turnstile) | Supabase secrets, Netlify variables | YOUR password manager. They cannot be read back. |

## A. Database
1. **Supabase's own backups.** Dashboard, Database, Backups. Check which plan you have: daily backups and point-in-time recovery depend on the plan. Write the result in `docs/LAUNCH_CHECKLIST.md`. A project on a plan without backups has NONE.
2. **Your own dump** (weekly, and before any big change). In the Dashboard open Project Settings, Database, and copy the connection string (replace the password). Then on your computer, with PostgreSQL tools installed:
   `pg_dump "<connection string>" --no-owner --format=custom --file=smartfashion-YYYY-MM-DD.dump`
   (The Supabase CLI has `supabase db dump` as another way; it needs Docker.) Keep the file somewhere other than this computer. It contains customer data: encrypt it and do not email it.
3. **Restore (practice on a spare project, never over the live one first):**
   1. Create a new empty Supabase project.
   2. `pg_restore --no-owner --clean --if-exists -d "<new connection string>" smartfashion-YYYY-MM-DD.dump`
   3. If errors mention roles or the `auth` and `storage` schemas, restore only the `public` schema (`--schema=public`), then run `supabase/migrations/` files that create extensions, and re-create users by having them sign up again (or ask me for the steps for your case).
   4. Run `supabase/tests/db/t00` to `t22` that apply (t00 needs the demo seed). Passing tests prove the rules (security, prices, stock) came back.
   5. Point a test copy of the site at the new project (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) and open `/shop`.
4. **Re-deploy functions and secrets** on the new project (`supabase/functions/DEPLOY.md`). Backups do not include them.

## B. Pictures (Storage)
Database dumps do NOT contain the picture files. Download each bucket regularly: Dashboard, Storage, open the bucket, select all, download (small shops), or use the Supabase CLI storage commands (`supabase storage cp -r ss:///product-images ./backup/product-images --experimental`). To restore: create the same buckets (the migration for storage creates them) and upload the files back with the same paths. The database stores the paths, so paths must stay identical.

## C. After a bad change (undo)
- Wrong admin edit: the admin keeps an audit log (`/admin/activity-log.html`); fix by editing back. Orders cannot be deleted by design.
- Bad migration: restore the latest dump into a spare project first, compare, then decide. Never run `drop` or `delete` statements on the live project without a fresh dump.

## D. Yearly drill (put it in your calendar)
Restore the newest dump into a spare project, run the database tests, open the site against it, then delete the spare project. Write the date and result in the launch checklist.

<!-- END OF FILE -->

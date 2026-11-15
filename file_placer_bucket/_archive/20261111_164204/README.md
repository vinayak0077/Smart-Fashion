# Smart Fashion

Men's fashion e-commerce website. Vite multi-page app, vanilla JavaScript (ES modules), Supabase backend, Razorpay payments, hosted on Netlify.

**Status:** Phase 0 (scaffold) complete. See `PROGRESS.md` for what is done and what is next.

## Quick start

```
npm install
cp .env.example .env.local      # then fill in the YOUR_... values (not needed to see the placeholder pages)
npm run dev                      # http://localhost:5173
```

Until you add real Supabase settings every page shows a **Setup required** panel. That is expected.

## Documents

| File | Read it for |
|---|---|
| `PROGRESS.md` | What is finished, what is next, what you must do |
| `ARCHITECTURE.md` | How the project is organised |
| `CONTRACTS.md` | Exact function signatures |
| `DECISIONS_LOG.md` | Why things are the way they are |
| `projectsf_v2.txt` | The full project brief (not stored in this folder) |

## Rules to remember

* Colors, fonts and sizes live **only** in `src/styles/tokens.css`.
* Only `src/adapters/backend/` and `src/adapters/storage/` may import the Supabase SDK.
* Never put a real secret in any file in this folder. Only `.env.local` (git-ignored) holds your own settings, and server-only secrets never go there at all.

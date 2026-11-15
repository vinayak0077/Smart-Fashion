# Deploying the Edge Functions

Use your **development** Supabase project first. Run every command in a terminal **inside your `smart-fashion` folder**.
Never paste the service-role key or any secret below into a chat, a file in the repository, or a screenshot.

## 1. One-time setup

```
supabase login
supabase link --project-ref YOUR_PROJECT_REF
```
`YOUR_PROJECT_REF` is the part of your project URL before `.supabase.co`.

## 2. Secrets

Supabase fills in `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` itself. You cannot and must not set those.
You set the rest.

| Secret | Needed for | Where to get it |
|---|---|---|
| `RAZORPAY_KEY_ID` | payments | Razorpay dashboard, Settings, API Keys (use **Test mode** now) |
| `RAZORPAY_KEY_SECRET` | payments | same page (shown once) |
| `RAZORPAY_WEBHOOK_SECRET` | webhook | you invent a long random text and enter the same text in Razorpay (step 5) |
| `SITE_URL` | browser access (CORS) | your site address, for example `http://localhost:5173` while testing |
| `ALLOWED_ORIGINS` | browser access (CORS) | optional extra addresses, comma separated, for example `http://localhost:4173` |
| `TURNSTILE_SECRET_KEY` | guest CAPTCHA | Cloudflare Turnstile, the **secret** key. Optional now; **set it before launch** |
| `RATE_LIMIT_SALT` | rate limits | optional, any long random text |

Safest way (keeps secrets out of your command history):

1. Create the file `supabase/.env.functions` with one `NAME=value` per line, for example:
   ```
   RAZORPAY_KEY_ID=rzp_test_xxxxxxxx
   RAZORPAY_KEY_SECRET=xxxxxxxx
   RAZORPAY_WEBHOOK_SECRET=a-long-random-text
   SITE_URL=http://localhost:5173
   ```
2. Add this line to your `.gitignore` so it is never committed: `supabase/.env.functions`
3. Run:
   ```
   supabase secrets set --env-file supabase/.env.functions
   ```
4. Check the names (values are hidden): `supabase secrets list`

A missing secret never crashes a function: it answers `CONFIG_MISSING` and the log names the secret.

## 3. Deploy

```
supabase functions deploy validate-coupon
supabase functions deploy create-order
supabase functions deploy start-payment
supabase functions deploy verify-payment
supabase functions deploy lookup-guest-order
supabase functions deploy generate-order-token
supabase functions deploy admin-staff-actions
supabase functions deploy csv-import-validate
supabase functions deploy razorpay-webhook --no-verify-jwt
```
`razorpay-webhook` uses `--no-verify-jwt` because Razorpay does not send a Supabase token; the function checks Razorpay's signature instead.
Re-run a line after you change that function (or anything in `_shared/`: then re-deploy all of them).

## 4. Database permission check (SQL Editor, new query)

```sql
select table_name, string_agg(privilege_type, ', ' order by privilege_type) as privileges
from information_schema.role_table_grants
where grantee = 'service_role' and table_schema = 'public'
  and table_name in ('orders','order_items','order_events','payments','payment_events','audit_log','staff_members','rate_limits')
group by table_name order by table_name;
```
Expect all 8 tables listed, each with at least SELECT, INSERT and UPDATE (`order_events` and `audit_log` may show no UPDATE: that is correct, they are append-only).
If a table is missing, a function will fail with "permission denied for table ...": send me the result and I will write the GRANT.

## 5. Razorpay webhook (test mode)

Razorpay dashboard, Settings, Webhooks, Add new webhook:
* URL: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/razorpay-webhook`
* Secret: the same text as `RAZORPAY_WEBHOOK_SECRET`
* Events: `payment.captured`, `payment.failed`, `order.paid`

## 6. Quick checks (replace the two placeholders; the anon key is the PUBLIC key from Settings, API)

Deployed and answering in the standard error format. Expect HTTP 400 and `"code":"VALIDATION_FAILED"`:
```
curl -i -X POST https://YOUR_PROJECT_REF.supabase.co/functions/v1/validate-coupon -H "Authorization: Bearer YOUR_ANON_KEY" -H "apikey: YOUR_ANON_KEY" -H "Content-Type: application/json" -d "{}"
```
The webhook refuses an unsigned request. Expect HTTP 403 and `"code":"FORBIDDEN"`:
```
curl -i -X POST https://YOUR_PROJECT_REF.supabase.co/functions/v1/razorpay-webhook -H "Content-Type: application/json" -d "{}"
```
On Windows `cmd` keep the double quotes as shown; in PowerShell use `curl.exe` instead of `curl`.

Logs: Supabase dashboard, Edge Functions, choose a function, Logs.

## Not deployed yet (waiting for migrations 004, 007, 009)

`create-refund`, `send-email` (and `_shared/email.ts`). Until they exist, refund and email steps are not available, and the "after paid" follow-ups (email, admin notification, clear cart) are logged as waiting.

<!-- END OF FILE -->

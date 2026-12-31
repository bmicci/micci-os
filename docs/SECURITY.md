# micci-os — Access & Security

Single-owner app holding one person's finances. Policy lives in
`src/lib/auth/owner.ts`; enforced in `src/proxy.ts` (every request) and again
in every API route (`verifiedOwner` / `requireUser` in
`src/lib/supabase/require-user.ts`).

## Who gets in
1. **SSO** — Google only (magic-link email sign-in removed Oct 19, 2026), and
   only allowlisted accounts: default `brandon@brandonmicci.com` (Google
   Workspace, protected by Google 2-Step Verification). Override with the
   `MICCI_ALLOWED_EMAILS` env var (comma-separated). Any other signed-in
   account is signed out immediately.
2. **Second factor** — TOTP authenticator code on every new session
   (Supabase MFA, assurance level `aal2`). First visit to `/mfa` enrolls the
   authenticator; pages redirect to `/mfa` and APIs return
   `401 {error:"mfa_required"}` until it's passed.

**Lost phone:** delete the factor in Supabase → Authentication → Users →
brandon@brandonmicci.com → MFA factors, then sign in and re-enroll.

## Defense in depth (Nov 2026 audit)

`src/proxy.ts` is the front gate, but nothing may rely on it alone:

- **Every server page** under `src/app/(app)` calls `await requireOwnerPage()`
  first (owner + Google SSO + aal2, else redirect to `/login`).
  `tests/auth/pages.test.ts` fails when a page forgets.
- **Every API route and server action** that touches data calls
  `verifiedOwner` / `requireUser` and 401s.
- **Import** (`/api/import`): the target table must be on the allowlist;
  "Replace all" is limited to the small list tables and needs the table name
  typed back. Merge is the default.
- Post-login redirects go through `safeRedirectPath` (`lib/auth/redirect.ts`).
- Keep `next` on a current patch release: proxy-bypass advisories are the
  reason the page-level check exists.

## Machine endpoints (no browser session)
| Path | Auth |
|---|---|
| `GET /api/plaid/sync`, `GET /api/investments/refresh-prices` | `Authorization: Bearer $CRON_SECRET` (Vercel cron) |
| `/api/mcp/<token>` | secret path segment = `MICCI_MCP_TOKEN` (≥32 chars), read-only tools. Treat the URL as a password; rotate by changing the env var |
| `/auth/callback` | OAuth code exchange; `next` limited to same-origin paths |

## Headers (next.config.ts)
HSTS (2y, includeSubDomains), `X-Frame-Options: DENY` + CSP
`frame-ancestors 'none'`, nosniff, strict referrer, Permissions-Policy
(camera/mic/geo/payment off), `X-Robots-Tag: noindex` + `robots.txt`
disallow-all, no `X-Powered-By`.

## Data
Supabase RLS on every table; service-role client server-only. Plaid access
tokens stay in `plaid_items` (deny-all RLS), never sent to the browser, and
are encrypted at rest with AES-256-GCM (`src/lib/plaidTokens.ts`). The key is
`PLAID_TOKEN_KEY` in Vercel (32 random bytes, base64: `openssl rand -base64 32`),
set for Production only (Dec 29, 2026), so a sync started from a preview
deployment can't read the tokens. All 5 items were encrypted by the Dec 30 sync.
Never rotate or remove the key without first decrypting the stored tokens:
without it every bank link stops syncing until it is re-linked.
Row-level security mirrors the app's owner rule (migration
`20261224_rls_owner_only.sql`, applied Dec 30, 2026; rollback in
`supabase/rollback/`): every table the browser can reach requires
`private.is_owner()`: the Google SSO owner account listed in
`private.app_owners`, with a second factor (JWT `aal` = `aal2`). Per-user
tables also keep `user_id = auth.uid()`. Tables with no policies stay
deny-all (service client only), including `transactions_archive` (CSV copies
of Plaid rows set aside Dec 30, 2026). Any new table needs an `owner_all`
policy, never `using (true)` or `auth.role() = 'authenticated'`; the
migration's guard refuses to commit while such a policy exists.
Statement PDFs in the private `statements` bucket, served only via 5-minute
signed URLs to the owner.

## Custom domain — os.brandonmicci.com
brandonmicci.com DNS is on Vercel (same team), so the subdomain is attached
to the micci-os project in Vercel → Domains (CNAME + TLS automatic). Attach
it only once SSO + MFA are live in production. Then:
- Supabase → Authentication → URL Configuration: Site URL
  `https://os.brandonmicci.com`; add redirect URL
  `https://os.brandonmicci.com/auth/callback` (keep the vercel.app one until
  the switch is done).
- Plaid → API → Allowed redirect URIs: add `https://os.brandonmicci.com/import`.
- Google OAuth needs no change (it returns to Supabase, not the app).
- Claude connector: optionally re-add with the new host; the old
  micci-os.vercel.app URL keeps working.

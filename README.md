# Skyline Data Intelligence Pro — Netlify Edition

A Netlify-hosted dataset analytics service with client accounts, administrator login, manual EcoCash payment review, and server-side CSV processing.

## Project structure

- `public/index.html` — responsive client portal, account registration/login, analysis request form, results viewer and administrator portal.
- `netlify/functions/api.mjs` — account authentication, hashed client passwords, expiring server-side sessions, requests, payment-reference validation, administrator approvals, and job access checks.
- `netlify/functions/analysis.mjs` — server-side descriptive statistics, correlation, outlier screening, supervised learning baselines, clustering and conclusions.
- `netlify/functions/process-job-background.mjs` — asynchronous Netlify background processing.
- `netlify/functions/retention-cleanup-background.mjs` — scheduled retention cleanup for old requests, jobs, results, expired sessions and temporary security records.
- `netlify.toml` — Netlify build and function configuration.

## Deploy from GitHub

1. Extract the ZIP.
2. Upload the **contents** of the `skyline-data-intelligence-netlify` folder to the root of a GitHub repository. `netlify.toml`, `package.json`, `public/` and `netlify/` should be at the repository root.
3. In Netlify, choose **Add new project / Import an existing project**, connect GitHub and select the repository.
4. Build command: `npm run build`
5. Publish directory: `public`
6. Functions directory: `netlify/functions`

## Required Netlify environment variables

Set these under **Site configuration → Environment variables** (menu labels may vary):

- `ADMIN_USERNAME` — your chosen private administrator username.
- `ADMIN_PASSWORD` — a long, unique administrator password (recommend 16+ characters). This is a Netlify secret; never put it in GitHub, HTML, or messages to clients.
- `INTERNAL_JOB_TOKEN` — a separate long random secret used only for server-to-server background-job triggering.
- `RESEND_API_KEY` — private API key for Resend password recovery emails.
- `FROM_EMAIL` — verified sender address configured in your Resend account.
- `PUBLIC_SITE_URL` — full public site URL, e.g. `https://your-site.netlify.app`, used to build password reset links.
- `DATA_RETENTION_DAYS` — optional; request/job/report retention period, default 90 days (allowed range 7–365).

After setting or changing variables, trigger a new deploy. Do not use your EcoCash PIN as any application password. `ADMIN_TOKEN` is no longer the administrator login method in this version.

## Client accounts and data

- Clients register with a name, email address or phone number, and a password of at least 10 characters.
- Client passwords are stored as salted scrypt hashes, not plaintext.
- Sessions are stored server-side in Netlify Blobs; session tokens are random, stored hashed, and expire after 7 days.
- Client requests are linked to the signed-in client account. Request ID and private access key are also issued to support request/payment/analysis checks.
- The administrator signs in using `ADMIN_USERNAME` and `ADMIN_PASSWORD` environment variables, then reviews submitted EcoCash references and approves/rejects requests.
- EcoCash payment number shown in the app: **0784061274**. The administrator must verify payments in the actual EcoCash account. The app does not verify EcoCash automatically.
- Server processing requires an approved request. The background function checks approval before processing and again before publishing results.

## Processing limits and caveats

This starter accepts CSV uploads up to 4 MB. Practical row/column limits and processing time depend on Netlify's current function plan/runtime. It is a server-side analytics starter, not a distributed enterprise big-data cluster. ML outputs are baseline models and need domain validation. No automated causal conclusions are guaranteed.

## Added safeguards

- Best-effort IP-based request throttling and stricter limits on authentication, registration, payment-reference submission and analysis-job creation. These limits use Netlify Blobs counters and are not a substitute for a dedicated WAF/rate-limit service under high concurrency.
- Email password recovery via one-time, hashed reset tokens that expire after 30 minutes; successful resets invalidate the token and revoke the account’s existing sessions. Configure `RESEND_API_KEY`, `FROM_EMAIL` (verified with Resend), and `PUBLIC_SITE_URL`. Recovery is email-only; phone-only accounts need an SMS provider or manual identity-verified recovery.
- Scheduled daily cleanup at 03:00 UTC removes requests, jobs and reports older than `DATA_RETENTION_DAYS` (default 90 days), expired sessions and expired temporary security records. Uploaded CSVs are also deleted after processing. Accounts are retained until an explicit account-deletion process is implemented.
- Server errors shown to clients are generic; detailed error messages are written to function logs.

## Before public launch

- Test registration, login, logout, password reset email, expired/used reset links, throttling, payment submission, admin approval/rejection, upload, background processing, result retrieval, scheduled cleanup and cross-client access isolation.
- Set `PUBLIC_SITE_URL` to the exact deployed HTTPS origin, verify the Resend sender domain, and review privacy terms and backups.
- Rate limiting is best-effort; consider Netlify edge protection/WAF and monitoring before a large public launch.
- Never upload real sensitive datasets during testing.

## Local syntax checks

Run `node --check` on each `.mjs` function file. Full integration testing requires a deployed Netlify site with Blobs enabled and the environment variables configured.

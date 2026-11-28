# D&Z Client Hub

Client-first inbox for Dingus & Zazzy account managers. Every inbound and outbound client message — Missive today, Slack, Teams, ClickUp, Asana, Fireflies, and anything else later — lands on one timeline per client.

The reply box can save a draft or ask a signed-in D&Z user to approve a send. The cron worker is the only thing that delivers an approved message. Unapproved drafts are never sent.

## Stack

Next.js (App Router, TypeScript), Postgres, Prisma, Tailwind, Auth.js (Google). Designed to run on Vercel, Render, or Railway in front of a managed Postgres.

## Local setup

Postgres via Docker:

```bash
docker compose up -d
cp .env.example .env
# Fill AUTH_SECRET (openssl rand -base64 32) and the keys below.
npm install
npm run db:setup          # migrate + seed clients, domains, AMs, squads
npm run db:seed:sample    # optional labeled sample messages for the UI
npm run dev
```

Open http://localhost:3000. With `DEV_AUTH_BYPASS=true` (and `NODE_ENV` not `production`) the app signs you in as `dev@<ALLOWED_EMAIL_DOMAIN>` so you can click around before Google OAuth exists. The bypass is ignored in production.

`db:setup` is idempotent. Run it again after editing `data/am_lookup.csv`. It upserts clients by name, refreshes domains, AM links, and preferred channels, and does not delete clients that have left the file.

Sample messages are prefixed `SAMPLE` and carry `sample = true`. The UI shows a banner while any of them exist. They are not real client communications.

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:seed` | Seed from `data/am_lookup.csv` |
| `npm run db:seed:sample` | Insert labeled sample threads |
| `npm run missive:backfill` | Pull 90 days of Missive mail |
| `npm run missive:sync` | Incremental sync (safe to cron every 5 minutes) |
| `npm test` | Ingest, seed, matching, draft-safety, and rate-limit tests |
| `npm run typecheck` | `tsc --noEmit` |

## Environment

See `.env.example`. Secrets stay in the environment. Do not commit `.env`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string |
| `AUTH_SECRET` | yes in prod | Auth.js session secret |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | yes in prod | Google OAuth client |
| `ALLOWED_EMAIL_DOMAIN` | yes | Sign-in is rejected unless the Google account is on this domain |
| `AUTH_URL` | yes | Public URL of the app (`https://hub.example.com`) |
| `INGEST_API_KEY` | yes to ingest | Bearer token for `POST /api/ingest` |
| `CRON_SECRET` | yes to cron | Bearer token for `/api/cron/sync` |
| `MISSIVE_API_TOKEN` | no | Personal Missive API token. Empty = sync and drafts degrade, the app still runs |
| `MISSIVE_TEAM_ID` | with token | Mailbox filter `team_all`. Conversations require one mailbox filter |
| `MISSIVE_SHARED_LABEL_ID` | alternative | Comma-separated shared label ids (`shared_label`) if you are not using a team mailbox |
| `MISSIVE_ORGANIZATION_ID` | no | Sent with drafts when you want the conversation linked to the org |
| `MISSIVE_ALIASES` | no | Extra Missive aliases outside `ALLOWED_EMAIL_DOMAIN`, comma-separated. Matched as reply-from addresses |
| `MISSIVE_FROM_ADDRESS` / `MISSIVE_FROM_NAME` | no | Fallback From only when the thread has no D&Z recipient. Drafts are blocked if this is empty too |
| `MISSIVE_FETCH_BODIES` | no | `false` stores previews only and skips `GET /v1/messages/:id` |
| `MISSIVE_PAGE_LIMIT` | no | Conversation page size, clamped to 2..50. Default 25 |
| `APP_TIME_ZONE` | no | Default `America/Toronto` |
| `ADMIN_EMAILS` | no | Comma-separated emails that are always admins, even with no `ams` row |
| `QUO_API_KEY` | no | Quo (OpenPhone) key. Empty skips SMS ingest and sending |
| `QUO_API_BASE` | no | Defaults to `https://api.openphone.com` |
| `DEV_AUTH_BYPASS` | local only | `true` skips Google. Never set this in production. That dev address sees no clients unless it is an AM or listed in `ADMIN_EMAILS` |

## Auth

Google sign-in goes through Auth.js. The `signIn` callback allows the account only when the email is verified and ends with `@ALLOWED_EMAIL_DOMAIN`. Everyone else lands on the login page with an access-denied message.

Each signed-in email is matched to `ams.email`. `ams.role` is `am` or `admin`. `ADMIN_EMAILS` is always admin. Admins see every client. Account managers see only clients linked in `client_ams`, and that filter is applied in the queries and API routes. A D&Z user with no `ams` row sees only “Ask an admin to assign you”. They cannot approve a send. An account manager can approve only their own clients.

Approved rows live in `outbound_messages`. `/api/cron/sync` and `/api/cron/send` (same `CRON_SECRET`) claim each row by setting `status=sending`, deliver it, then mark `sent` or return it to `approved` until 3 attempts. Missive email is `POST /v1/drafts` with `send: true`, from `threads.reply_from_address`, and only if that address is on the agency domain or `MISSIVE_ALIASES`. Quo SMS is `POST /v1/messages` on `QUO_API_BASE` with `Authorization: $QUO_API_KEY`, from the Quo phone number id stored on the thread. Slack, Teams, and Monday adapters return `not connected`. ClickUp is not a client channel. Quo calls and messages are imported for every D&Z number from `GET /v1/phone-numbers`, then conversations, messages, and calls. Contacts are looked up one phone at a time (`/v1/contacts/search`, or `/contacts/search` on the versioned API) and cached in memory for that run. The contact book is never listed or stored. A thread is `not_client` with reason `unmatched` until it matches `client_phones`, a Quo contact email on a client domain, or the contact's company name. Admins assign those threads at `/review`, which stores the number in `client_phones`. `/api/cron/sync` gives Quo 100 seconds and Missive 120 seconds, 240 seconds in total, and a lock older than 6 minutes is stale. `/api/cron/send` only delivers approved messages.

An account manager can click **Create task** on a client thread. The bot fills the task draft through `/api/bot/task-requests`. Approving it also approves a linked client reply, and the bot later records the ClickUp task. The Hub does not call ClickUp itself.

API routes that are not the hub UI use their own bearer tokens and do not accept a browser session:

- `POST /api/ingest` — `Authorization: Bearer $INGEST_API_KEY`
- `GET` or `POST /api/cron/sync` — `Authorization: Bearer $CRON_SECRET` (or `x-cron-secret`)

If the matching secret is unset, the route returns 503 instead of running open.

## Missive

Base URL `https://public.missiveapp.com/v1`, bearer `MISSIVE_API_TOKEN`.

- **Backfill** walks the mailbox from newest mail back 90 days. Each cron run has a 240 second budget so it can finish inside Vercel Hobby's 300 second limit. It writes each page as it goes and stores the next Missive `until` cursor on `sync_state.backfill_until`. The following run continues toward older conversations instead of starting over. Conversations whose `last_activity_at` already matches `threads.last_message_at` are not fetched again, and message bodies we already stored are not downloaded again. When the 90-day window is covered, `backfill_complete` is set and the sync cursor advances to now.
- **Incremental** (`npm run missive:sync` or `/api/cron/sync`) is that same job. Until the backfill flag is set it keeps resuming the historical walk. After that it overlaps the cursor by 6 hours. A lock older than 6 minutes is treated as stale, because a killed function may not reach `finally`.
- Incoming Missive mail can also arrive at `POST /api/webhooks/missive`. The 5-minute sync stays as the backup. Threads are classified `client` or `not_client`. Account managers only see client mail. Admins review the rest at `/review`. `npm run classify:threads` labels rows already in the database. A sent Hub reply closes the Missive conversation and leaves a comment. Failures there are logged and do not undo the send.
- A sync lock row skips a second run while one is in progress. The lock expires after 30 minutes so a crashed job does not stick.
- Clients match on Missive shared labels first (name, then id learned from the API), then on an email domain that belongs to exactly one client. Free inboxes (`gmail.com`, `icloud.com`, `yahoo.com`, and the rest of the public-email list) and tool domains (`mailchimp.com`, …) are never stored as a client domain and never assign a client. A free-inbox address is kept as an exact `client_contacts` row instead. The conversation assignee becomes the thread's AM.
- Messages and threads upsert on `(platform, external_id)`.
- The client spaces requests to about 5 per second and 900 per 15 minutes, and backs off on HTTP 429 using `Retry-After` or exponential delay.
- **Drafts** are `POST /v1/drafts` with `send: false`. The payload builder throws if `send` is anything else or if `send_at` is present. There is no send endpoint in this app.
- The From address is the D&Z recipient on the latest inbound message in the thread (To, then Cc). That includes `@ALLOWED_EMAIL_DOMAIN` and any `MISSIVE_ALIASES`. Sync, backfill, and ingest store it on `threads.reply_from_address`. A forwarded message uses the original To/Cc inside the forwarded header. The composer lists the aliases already seen on that client's threads and sends the chosen one as `from_field`. `MISSIVE_FROM_ADDRESS` is used only when that lookup finds nothing. If neither exists, draft creation is blocked and nothing is written to Missive.

When `MISSIVE_API_TOKEN` is missing, backfill and sync print a skip reason and exit 0. The reply box records a failed draft plus an audit row and does not call Missive.

`MISSIVE_FROM_ADDRESS` still has to be an alias the token's user can send as when it is used. Missive rejects drafts from an address that alias does not own.

## Other connectors

Slack, Fireflies, and ClickUp implement the same `Connector` interface and are stubs. See the TODO notes in:

- `src/lib/connectors/slack.ts`
- `src/lib/connectors/fireflies.ts`
- `src/lib/connectors/clickup.ts`

The cron route reports them as not implemented. Until those land, push their messages through ingest.

### Ingest

```bash
curl -X POST http://localhost:3000/api/ingest \
  -H "Authorization: Bearer $INGEST_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "platform": "slack",
    "externalId": "123.456",
    "direction": "inbound",
    "sentAt": "2026-11-28T15:00:00.000Z",
    "bodyText": "Can we move Thursday?",
    "sender": { "name": "Jordan Lee", "address": "jordan@weekendbudget.com" },
    "thread": { "externalId": "C0123", "subject": "#client-weekend-budget" }
  }'
```

The body is validated with Zod (unknown keys are rejected). Posting the same `platform` + `externalId` updates the row instead of inserting a second one. A client is chosen from `clientId`, then `clientHint.label` / `clientHint.name` / email domain.

## Scheduling

Every 5 minutes is enough for the incremental job.

**Vercel.** The Hobby plan rejects cron schedules more frequent than once a day, so `vercel.json` runs `GET /api/cron/sync` daily at 13:00 UTC (`0 13 * * *`). The 5-minute incremental sync is Supabase `pg_cron`, which calls `/api/cron/sync` with `Authorization: Bearer $CRON_SECRET`. That route gives Quo 100 seconds and Missive 120 seconds. Separate routes exist if you want two jobs: `/api/cron/sync/quo` and `/api/cron/sync/missive`. Leave the existing job on `/api/cron/sync` unless you want them isolated. Set `CRON_SECRET` on the Vercel project too; Vercel sends that same bearer on the daily run.

**Render or a VM.**

```cron
*/5 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://hub.example.com/api/cron/sync
```

Or run the script directly where `DATABASE_URL` and `MISSIVE_API_TOKEN` are set:

```cron
*/5 * * * * cd /app && npm run missive:sync >> /var/log/client-hub-sync.log 2>&1
```

Run `npm run missive:backfill` once by hand. Do not put the 90-day backfill on a 5-minute cron.

**Railway.** Add a cron service with start command `npm run missive:sync`.

## Deploy

1. Create a managed Postgres and set `DATABASE_URL`.
2. Set every variable in the table above. Leave `DEV_AUTH_BYPASS` unset.
3. Create a Google OAuth client. Authorized redirect URI: `https://<your-domain>/api/auth/callback/google`.
4. Build command: `npx prisma migrate deploy && npm run build`
5. Start command: `npm start`
6. After the first deploy, run `npm run db:seed` against that database (clients only). Skip `db:seed:sample` in production.
7. Run `npm run missive:backfill` once from a machine that has the Missive token, then enable the 5-minute sync.

Build does not run the seed. Migrate runs before `next build` so the database exists when you later open the app. On Vercel, `DATABASE_URL` must be available at build time because migrate is part of the build command.

## Data model

`clients`, `client_domains`, `ams`, `client_ams`, `channels`, `threads`, `messages`, `drafts`, `audit_log`. Threads and messages are unique on `(platform, external_id)`. Threads store `reply_from_address`, the D&Z alias a reply draft should use, and `last_message_at`, the Missive `last_activity_at` last imported. Messages store direction, sender, recipients, subject, text, html, `sent_at`, and the raw provider JSON. `read_states` tracks per-AM unread. `sync_state` stores the Missive cursor plus `backfill_until` and `backfill_complete` so a timed-out run can resume.

## Tests

`npm test` needs the same Postgres as `DATABASE_URL`. It covers ingest auth, Zod validation, idempotent upserts, seed replay, label/domain matching, conversation pagination, the 5 req/s budget, reply-from selection (several recipients, Cc, forwarded mail, no match), and the guarantee that a Missive draft payload cannot set `send: true`.

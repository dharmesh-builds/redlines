# Supabase

Redline stores three per-user tables: `documents`, `reports` and `red_lines`. Every one has row-level security (RLS) on, with owner-only policies, so a user can read and change only their own rows.

## Files

| Path | What it is |
| --- | --- |
| `migrations/20261118000100_documents_reports.sql` | `documents` and `reports` tables, RLS, policies |
| `migrations/20261118000200_red_lines.sql` | `red_lines` table, RLS, policies |
| `migrations/20261212000100_keep_alive.sql` | one-row `keep_alive` heartbeat table (RLS on, no policies) and the `keep_alive()` / `last_keep_alive()` functions the daily cron uses |
| `seed.sql` | **Test-only.** A read-only function the isolation suite uses to check RLS flags. Never apply it to production. |
| `config.toml` | Settings for the local stack (`npx supabase start`). Not used by a hosted project. |

## Applying the migrations by hand

Run them in filename order. Each one runs once.

**Option A, dashboard.** Open the project, go to SQL Editor, paste the contents of `migrations/20261118000100_documents_reports.sql` and run it. Then do the same with `migrations/20261118000200_red_lines.sql`, then `migrations/20261212000100_keep_alive.sql`. Don't paste `seed.sql`.

**Option B, CLI.**

```sh
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

`db push` applies only `migrations/`. It skips `seed.sql` unless you pass `--include-seed`, so don't.

Then, in Authentication > URL Configuration, set the Site URL to the app's address and add `<app address>/auth/callback` to the redirect URLs (sign-in uses email magic links).

## Running the isolation suite

`npm run test:isolation` signs in two real users, A and B, against a real Supabase instance. A creates a document, a report and a red line. The suite checks that B can't select, update, delete or plant rows in A's data, that A's rows are unchanged afterwards, and that RLS is switched on for all three tables. Nothing is mocked. It's separate from `npm test`, which runs without Supabase.

It reads three variables, from the shell or `.env.local`:

| Variable | Value |
| --- | --- |
| `SUPABASE_TEST_URL` | API URL of the test instance |
| `SUPABASE_TEST_ANON_KEY` | its anon (publishable) key |
| `SUPABASE_TEST_SERVICE_ROLE_KEY` | its service-role (secret) key. Only the test process reads it, to create and delete the two test users and read the RLS flags |

Never prefix these with `NEXT_PUBLIC_`. If any is missing, the command stops with an error that names it. It does not pass or skip.

### Locally, with Docker

1. Install and start Docker Desktop.
2. From the repo root:

   ```sh
   npx supabase start
   ```

   This starts the local stack, applies `migrations/` and then `seed.sql`. It prints an API URL (`http://127.0.0.1:54321`), an anon key and a service_role key. `npx supabase status` prints them again.
3. Put them in `.env.local`:

   ```sh
   SUPABASE_TEST_URL=http://127.0.0.1:54321
   SUPABASE_TEST_ANON_KEY=<anon key>
   SUPABASE_TEST_SERVICE_ROLE_KEY=<service_role key>
   ```

4. Run `npm run test:isolation`.
5. `npx supabase stop` when done. After changing a migration, `npx supabase db reset` rebuilds the local database from `migrations/` and `seed.sql`.

### Against a dedicated test project

Use a separate, throwaway project, never the production one. The suite creates and deletes users, and it refuses to run if `SUPABASE_TEST_URL` matches `NEXT_PUBLIC_SUPABASE_URL` (unless both are the local stack). Run both migrations and then `seed.sql` in that project's SQL editor, set the three variables, then run `npm run test:isolation`.

## The static check in `npm test`

`tests/migrations/rls-static.test.ts` reads the SQL files and fails if a public table has no `enable row level security`, or if `documents`, `reports` or `red_lines` lacks a select, insert, update or delete policy that checks `auth.uid()`. It only reads text. It catches a migration that forgets RLS, but it can't prove isolation. Only the real-instance suite does that.

## Keeping the free project awake

Supabase pauses a free project after about a week without enough database activity. `vercel.json` schedules a Vercel Cron call to `GET /api/keep-alive` once a day (09:17 UTC, within that hour on Hobby).

The route calls `public.keep_alive()` (`migrations/20261212000100_keep_alive.sql`), which writes one heartbeat row. A write is unambiguous database activity, and the row's time proves the cron ran. The table holds no user data, has RLS on and no policies; only the two functions can touch it. Until that migration is applied, the route falls back to an anonymous read of `documents` (RLS returns no rows) and reports `"mode":"read"`.

Each call logs one line (`{"route":"keep-alive","status":200,"mode":"write",...}`) in Vercel's runtime logs.

**Check that it runs**, from anywhere, with the anon key:

```sh
curl -s -X POST "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/rpc/last_keep_alive" \
  -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" -H "Content-Type: application/json" -d '{}'
```

It returns the time of the last ping. Older than a day means the cron didn't run.

**Backup and monitor: GitHub Actions.** `.github/workflows/keep-supabase-awake.yml` runs daily at 21:43 UTC, independent of Vercel. It first reads `last_keep_alive()`: if the last heartbeat is more than 20 hours old, Vercel's cron missed that day. It then writes a heartbeat itself, so the database stays awake either way, and finally fails the run when Vercel missed, so GitHub emails the repo owner. It needs one repository secret, `SUPABASE_ANON_KEY` (Settings > Secrets and variables > Actions), set to the same anon key as `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Run it once by hand from the Actions tab to check it. GitHub turns off scheduled workflows in a public repo after 60 days without a commit; re-enable it there if that happens.

The route refuses every call unless `CRON_SECRET` is set in Vercel (Production). Vercel sends it as `Authorization: Bearer <CRON_SECRET>` on cron calls. Set it to a long random string, for example `openssl rand -hex 32`, then redeploy. Runs are listed under the project's Settings > Cron Jobs.

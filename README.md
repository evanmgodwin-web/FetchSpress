# Catalogue and purchase order management — Phase 1

Milestone 1: workspace model, Postgres schema + migrations, workspace isolation (RLS + private storage), seed data.
The source of truth is `docs/Phase-1-Requirements.md` (its change log records every decision made here).

## Layout

| Path | Purpose |
| --- | --- |
| `supabase/migrations/` | Ordered SQL migrations (foundations → workspaces → catalogue → orders/payments → files → audit → RLS → storage → provisioning) |
| `supabase/seed.sql` | **Dev/test only.** Users, two workspaces, sample catalogue and one multi-line order with a deposit |
| `supabase/tests/milestone1.sql` | Acceptance checks (isolation, roles, constraints, audit) |
| `scripts/run-db-tests.sh` | Runs the acceptance script against local Supabase |
| `scripts/static-check.mjs` | Static checks of the migrations (no database needed) |

## Web app (Next.js, deployed on Vercel)

`src/` is the Next.js App Router app (TypeScript). Slice 1: sign in / create account, first-run workspace setup, and a read-only Catalogue with cartons on hand.

```bash
npm install
cp .env.example .env.local   # fill in your Supabase URL and anon (public) key
npm run dev                  # http://localhost:3000
```

Vercel needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the Vercel and Supabase integration adds them).
In Supabase, set Authentication, URL Configuration, Site URL to your Vercel URL and add `<your Vercel URL>/auth/callback` to the redirect URLs.
`prototype/index.html` is the clickable design prototype; it is not part of the app build.

## Local setup

Requires the Supabase CLI, Docker, `psql` and Node 20+. Postgres 15+.

```bash
supabase start
supabase db reset                # applies migrations, then seed.sql
scripts/run-db-tests.sh          # database acceptance checks
node scripts/static-check.mjs    # structural checks (also runs without a database)
```

Seed logins (development only, password `password123`): `owner@bitlounger.test`, `member@bitlounger.test`,
`owner@acme.test`.

## Schema at a glance

- **Tenancy:** `workspaces`, `workspace_members` (owner | member). Policies use `private.member_workspace_ids()` /
  `private.owner_workspace_ids()` (SECURITY DEFINER, empty search_path). The `private` schema is not exposed by the API.
- **Catalogue:** `suppliers`, `categories`, `subcategories`, `products`, `supplier_products`.
- **Orders:** `orders`, `order_lines`, `payments`, `order_counters` (server-only).
- **Cross-cutting:** `files` (+ private `workspace-files` bucket), `audit_events` (append-only).
- Every business table has `workspace_id` and `UNIQUE (workspace_id, id)`; relations are composite FKs, so a
  cross-workspace link is impossible even for the service role.

## Production bootstrap (pilot workspace)

1. Create the pilot user(s) in Supabase Auth (dashboard or admin API). Keep public sign-ups disabled.
2. In the SQL editor (service role / postgres):
   `select private.provision_workspace('<owner-user-uuid>', 'BitLounger', 'USD', 'America/Chicago');`
3. Never run `seed.sql` against production. Apply migrations with `supabase db push`.

## Writing to storage (for the API in milestone 2+)

Clients have no write access to `storage.objects`. The API must: authorise the parent record → insert the
`public.files` row (path `<workspace_id>/<file_id>/<name>`) → create a signed upload URL with the service role.
Downloads: authorise the `files` row, then create a short-lived signed URL.

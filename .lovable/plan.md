# SaaS Admin Panel — Lexware Bookkeeping Automation

An operator-facing system admin panel for your SaaS that automates multi-step bookkeeping in Lexware for many client companies. Visual style follows the Tailwind Admin template (clean shadcn-style admin: left sidebar, top header, card-based content, soft blue accent), with light/dark mode toggle.

## What gets built

### 1. Backend & Auth (Lovable Cloud)
- Enable Lovable Cloud (database + auth + server functions).
- Email/password auth: sign-in and sign-up pages; all admin pages live behind a protected area that redirects signed-out users to sign-in.
- Admin roles stored in a dedicated `user_roles` table (secure `has_role` check) so only admins reach the panel.

### 2. App shell (Tailwind Admin look)
- Collapsible icon sidebar (Dashboard, Companies, Bookkeeping Jobs, Users, Settings), sticky header with search, dark/light toggle, user menu with sign-out.
- Theme tokens in `src/styles.css` matching Tailwind Admin: soft blue primary accent, neutral surfaces, rounded cards, light + dark variants.

### 3. Dashboard + analytics
- KPI cards: connected companies, jobs running today, success rate, failed syncs needing attention.
- Charts (jobs per day, success vs. failure trend) and a recent activity feed.

### 4. Companies (CRUD)
- Searchable/sortable/paginated table of client companies: name, Lexware connection status, last sync, onboarding state.
- Create/edit/delete dialogs; per-company detail with its Lexware connection and job history.

### 5. Bookkeeping jobs (CRUD + workflow view)
- Table of multi-step bookkeeping runs per company: step progress (e.g. fetch invoices → validate → post to Lexware → confirm), status, errors, retry action.
- Sync/error log per run for troubleshooting.

### 6. Settings & profile
- Profile settings (name, password) and workspace settings, including the Lexware API connection details used to talk to client companies (stored server-side as secrets, never in the browser).

## Lexware integration approach
- Lexware API credentials are stored as server-side secrets; a server function proxies Lexware API calls so tokens never touch the browser.
- If a ready-made Lexware connector is available in the workspace, I will link it; otherwise the panel ships with the connection-management UI and a server-side API client you can point at your Lexware credentials.
- Lexware data (invoices, postings) is fetched on demand or through job runs; the panel manages and monitors, Lexware stays the source of truth.

## Technical details
- Stack: TanStack Start (React 19) + Tailwind v4 + shadcn-style components; Recharts for charts.
- Routes: public `/` landing with sign-in CTA, `/auth` sign-in/sign-up; protected area under the integration-managed `_authenticated` gate: `/dashboard`, `/companies`, `/companies/$id`, `/jobs`, `/users`, `/settings`. Every route gets its own head() metadata.
- Database tables (each with RLS + grants + `service_role` access): `profiles`, `user_roles` (+ `has_role` function), `companies`, `lexware_connections`, `bookkeeping_jobs`, `job_steps`, `sync_logs`. Migration includes a first admin bootstrap path.
- All data access through `createServerFn` server functions with `requireSupabaseAuth` middleware; admin-only actions verify `has_role` server-side before any privileged operation. Sign-out clears the query cache and redirects to `/auth`.
- Seed/demo rows: none by default (real backend chosen) — you create the first admin and companies through the UI.

## Out of scope (later phases)
- Automated scheduled sync runs (cron) and Lexware OAuth flow for client companies
- Billing/subscriptions, end-customer (client company) portal

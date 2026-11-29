#!/usr/bin/env bash
# One-time migration: copies your local vatblitz Postgres data into the
# cloud Prisma Postgres database. Run this yourself from the project root:
#   bash scripts/migrate-local-to-cloud.sh
#
# Nothing here sends credentials anywhere except Vercel's own CLI and
# Postgres itself -- no credential ever leaves your machine via Claude.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Linking Vercel project (skip if already linked)..."
npx vercel link --yes || npx vercel link

echo "==> Pulling cloud env vars to .env.production.local..."
npx vercel env pull .env.production.local --environment=production

CLOUD_DB=$(grep '^DATABASE_POSTGRES_URL=' .env.production.local | cut -d '=' -f2- | tr -d '"')
if [ -z "$CLOUD_DB" ]; then
  echo "Could not find DATABASE_POSTGRES_URL in .env.production.local -- check the file and adjust the script." >&2
  exit 1
fi

LOCAL_DB=$(grep '^DATABASE_URL=' .env | cut -d '=' -f2- | tr -d '"')

echo "==> Dumping local data (data only)..."
pg_dump "$LOCAL_DB" --data-only --no-owner --no-privileges -Fc -f vatblitz_local_data.dump

echo "==> Restoring into cloud database..."
pg_restore --no-owner --no-privileges --data-only --single-transaction -d "$CLOUD_DB" vatblitz_local_data.dump

echo "==> Cleaning up sensitive local files..."
rm -f .env.production.local vatblitz_local_data.dump

echo "==> Done. Reload your Vercel app and check Flavero UG / the plugin registry."

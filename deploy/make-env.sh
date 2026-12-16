#!/usr/bin/env bash
# Generates deploy/.env.prod with fresh random secrets (gitignored). Run once on your Mac,
# fill in the empty values, then copy it to the laptop as /opt/lifeos/.env.
# Usage: deploy/make-env.sh [host]     default: app.kenessary.com
set -euo pipefail
host="${1:-app.kenessary.com}"
out="$(dirname "$0")/.env.prod"
[ -e "$out" ] && { echo "$out already exists, not overwriting" >&2; exit 1; }

rand() { python3 -c "import secrets; print(secrets.token_urlsafe($1))"; }
pg_pass="$(rand 24)"

umask 077
cat > "$out" <<EOF
ENV=prod
PUBLIC_URL=https://${host}
# Caddy TLS via Route53 DNS-01: append the output of
#   terraform -chdir=infra/dns output -raw caddy_env
# (SITE_ADDRESS, ROUTE53_ZONE_ID, CADDY_AWS_ACCESS_KEY_ID, CADDY_AWS_SECRET_ACCESS_KEY)

# optional: laptop's LAN address, so the site also opens from the home network
# (see deploy/README.md, "Доступ из LAN"). Empty = tailnet only.
LAN_IP=

POSTGRES_USER=lifeos
POSTGRES_PASSWORD=${pg_pass}
POSTGRES_DB=lifeos
DATABASE_URL=postgresql+asyncpg://lifeos:${pg_pass}@db:5432/lifeos

SECRET_KEY=$(rand 48)
DEV_AUTH_BYPASS=false

# --- fill these in (required in prod) ---
ALLOWED_EMAIL=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
ANTHROPIC_API_KEY=

LLM_MODEL_INTERVIEW=claude-opus-5-5

# backups (deploy/backup.sh)
BACKUP_DIR=/var/backups/lifeos
BACKUP_KEEP_DAYS=14
HEALTHCHECK_URL=
EOF
echo "wrote $out (mode 600). Next:"
echo "  terraform -chdir=infra/dns output -raw caddy_env >> $out"
echo "  fill in ALLOWED_EMAIL, GOOGLE_*, ANTHROPIC_API_KEY"
echo "  scp $out deploy@lifeos:/opt/lifeos/.env"

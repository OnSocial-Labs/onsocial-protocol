#!/bin/bash
# =============================================================================
# Create Google Secret Manager secrets for OnSocial
# =============================================================================
# Stores actual secrets in GSM. Non-secret config stays in networks/*.env.
#
# Usage:
#   # First time — create secrets with placeholder values:
#   ./setup-secrets.sh
#
#   # Set a real value:
#   echo -n "my-real-password" | gcloud secrets versions add POSTGRES_PASSWORD --data-file=- --project=onsocial-protocol
#
# Prerequisites:
#   gcloud auth login
#   gcloud config set project onsocial-protocol
#   Secret Manager API enabled (gcloud services enable secretmanager.googleapis.com)

set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[0;33m'
NC='\033[0m'

PROJECT="${GCP_PROJECT:-onsocial-protocol}"

# Secrets to create — only actual sensitive values
# Format: SECRET_NAME:DESCRIPTION
SECRETS=(
  "POSTGRES_PASSWORD:PostgreSQL database password"
  "HASURA_ADMIN_SECRET:Hasura GraphQL admin secret"
  "JWT_SECRET:Gateway JWT signing secret (min 32 chars)"
  "LIGHTHOUSE_API_KEY:Lighthouse storage API key"
  "RELAYER_API_KEY:Relayer authentication key (min 32 chars)"
  "LAVA_API_KEY:Lava RPC private endpoint key"
  "GRAPH_API_KEY:Graph indexer API key"
  "GRAPH_DEPLOY_KEY:Graph deploy key"
  "TELEGRAM_BOT_TOKEN_TESTNET:Telegram bot token for the testnet OnSocial Pulse rewards bot"
  "TELEGRAM_BOT_TOKEN_MAINNET:Telegram bot token for the mainnet OnSocial Pulse rewards bot"
  "ADMIN_SECRET:Backend admin API secret for partner approval (min 32 chars)"
  "SEASON_SETTLEMENT_ADMIN_KEY:Backend-only admin key for Season settlement finalize/publish (min 32 chars)"
  "ONSOCIAL_PORTAL_REWARDS_API_KEY:Server-only Portal rewards partner API key"
  "REVOLUT_SECRET_KEY:Revolut Merchant API secret key (sk_live_...)"
  "REVOLUT_PUBLIC_KEY:Revolut Merchant API public key (pk_live_...)"
  "REVOLUT_WEBHOOK_SIGNING_SECRET:Revolut webhook signing secret (wsk_...)"
  "REVOLUT_SECRET_KEY_SANDBOX:Revolut Merchant sandbox secret key"
  "REVOLUT_PUBLIC_KEY_SANDBOX:Revolut Merchant sandbox public key"
  "REVOLUT_WEBHOOK_SIGNING_SECRET_SANDBOX:Revolut sandbox webhook signing secret"
  "REVOLUT_SECRET_KEY_PRODUCTION:Revolut Merchant production secret key"
  "REVOLUT_PUBLIC_KEY_PRODUCTION:Revolut Merchant production public key"
  "REVOLUT_WEBHOOK_SIGNING_SECRET_PRODUCTION:Revolut production webhook signing secret"
  "REVOLUT_ENVIRONMENT:Revolut environment selector (sandbox or production)"
  "REVOLUT_PRO_VARIATION_ID:Revolut Pro plan variation UUID"
  "REVOLUT_SCALE_VARIATION_ID:Revolut Scale plan variation UUID"
  "REVOLUT_API_URL:Optional Revolut API base URL override"
  "REVOLUT_API_VERSION:Optional Revolut API version override"
  "REVOLUT_PRO_VARIATION_ID_SANDBOX:Revolut Pro sandbox plan variation UUID"
  "REVOLUT_SCALE_VARIATION_ID_SANDBOX:Revolut Scale sandbox plan variation UUID"
  "REVOLUT_API_URL_SANDBOX:Optional Revolut sandbox API base URL override"
  "REVOLUT_API_VERSION_SANDBOX:Optional Revolut sandbox API version override"
  "REVOLUT_PRO_VARIATION_ID_PRODUCTION:Revolut Pro production plan variation UUID"
  "REVOLUT_SCALE_VARIATION_ID_PRODUCTION:Revolut Scale production plan variation UUID"
  "REVOLUT_API_URL_PRODUCTION:Optional Revolut production API base URL override"
  "REVOLUT_API_VERSION_PRODUCTION:Optional Revolut production API version override"
)

echo "============================================"
echo " Google Secret Manager Setup"
echo " Project: $PROJECT"
echo " Secrets: ${#SECRETS[@]}"
echo "============================================"
echo ""

created=0
existing=0

for entry in "${SECRETS[@]}"; do
  name="${entry%%:*}"
  desc="${entry#*:}"

  if gcloud secrets describe "$name" --project="$PROJECT" &>/dev/null; then
    echo -e "  ${YELLOW}⚠ $name — already exists${NC}"
    existing=$((existing + 1))
  else
    echo -n "CHANGE_ME" | gcloud secrets create "$name" \
      --project="$PROJECT" \
      --replication-policy="automatic" \
      --labels="app=onsocial" \
      --data-file=- 2>/dev/null
    echo -e "  ${GREEN}✅ $name — created${NC} ($desc)"
    created=$((created + 1))
  fi
done

echo ""
echo "Optional secrets are not created with a placeholder."
OPTIONAL=(
  "FASTNEAR_API_KEY:FastNear RPC bearer token"
  "NEAR_RPC_URL:Private node or rpc-bridge URL (data host only)"
)
for entry in "${OPTIONAL[@]}"; do
  name="${entry%%:*}"
  desc="${entry#*:}"
  if gcloud secrets describe "$name" --project="$PROJECT" &>/dev/null; then
    echo -e "  ${YELLOW}⚠ $name — already exists${NC} ($desc)"
  else
    echo -e "  ${YELLOW}… $name — missing${NC} ($desc)"
    echo "    printf '%s' 'VALUE' | gcloud secrets create $name --data-file=- --replication-policy=automatic --project=$PROJECT"
  fi
done

echo ""
echo "============================================"
echo -e "${GREEN}Done: $created created, $existing already existed${NC}"
echo ""
echo "Next: set real values for each secret:"
echo ""

for entry in "${SECRETS[@]}"; do
  name="${entry%%:*}"
  echo "  echo -n 'VALUE' | gcloud secrets versions add $name --data-file=- --project=$PROJECT"
done

echo ""
echo "Verify:"
echo "  gcloud secrets list --project=$PROJECT"
echo "  scripts/pull-secrets.sh   # test pulling"

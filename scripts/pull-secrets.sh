#!/bin/bash
# =============================================================================
# Pull secrets from Google Secret Manager → stdout as KEY=VALUE pairs
# =============================================================================
# Outputs env vars to stdout. Pipe into a file or eval as needed.
#
# Usage:
#   scripts/pull-secrets.sh                  # print KEY=VALUE pairs
#   scripts/pull-secrets.sh > .env.secrets   # save to file (not recommended)
#   eval "$(scripts/pull-secrets.sh)"        # load into current shell
#
# Used by: scripts/generate-env.sh (when --gsm flag is passed)

set -euo pipefail

PROJECT="${GCP_PROJECT:-onsocial-protocol}"
NEAR_NETWORK="${NEAR_NETWORK:-testnet}"
DEFAULT_DELEGATE_POOL_SIZE="50"
TELEGRAM_BOT_SECRET_NAME="TELEGRAM_BOT_TOKEN_TESTNET"
GCLOUD_BIN="${GCLOUD_BIN:-gcloud}"

if ! command -v "$GCLOUD_BIN" >/dev/null 2>&1; then
  if [ -x "$HOME/google-cloud-sdk/bin/gcloud" ]; then
    GCLOUD_BIN="$HOME/google-cloud-sdk/bin/gcloud"
  fi
fi

if [ "$NEAR_NETWORK" = "mainnet" ]; then
  TELEGRAM_BOT_SECRET_NAME="TELEGRAM_BOT_TOKEN_MAINNET"
fi

# Secrets stored in GSM
SECRETS=(
  POSTGRES_PASSWORD
  HASURA_ADMIN_SECRET
  JWT_SECRET
  LIGHTHOUSE_API_KEY
  RELAYER_API_KEY
  LAVA_API_KEY
  GRAPH_API_KEY
  GRAPH_DEPLOY_KEY
  ADMIN_SECRET
  SEASON_SETTLEMENT_ADMIN_KEY
  ADMIN_WALLETS
  ONSOCIAL_PORTAL_REWARDS_API_KEY
  REVOLUT_SECRET_KEY
  REVOLUT_PUBLIC_KEY
  REVOLUT_WEBHOOK_SIGNING_SECRET
  REVOLUT_SECRET_KEY_SANDBOX
  REVOLUT_PUBLIC_KEY_SANDBOX
  REVOLUT_WEBHOOK_SIGNING_SECRET_SANDBOX
  REVOLUT_SECRET_KEY_PRODUCTION
  REVOLUT_PUBLIC_KEY_PRODUCTION
  REVOLUT_WEBHOOK_SIGNING_SECRET_PRODUCTION
)

OPTIONAL_SECRETS=(
  FASTNEAR_API_KEY
  # Private node / bridge URL on the data host (e.g. http://172.18.0.1:3030).
  # Missing is fine — backend then starts at keyed FastNear / Lava.
  NEAR_RPC_URL
  REVOLUT_ENVIRONMENT
  NEARBLOCKS_API_KEY
  NEAR_AI_API_KEY
  REVOLUT_PRO_VARIATION_ID
  REVOLUT_SCALE_VARIATION_ID
  REVOLUT_API_URL
  REVOLUT_API_VERSION
  REVOLUT_PRO_VARIATION_ID_SANDBOX
  REVOLUT_SCALE_VARIATION_ID_SANDBOX
  REVOLUT_API_URL_SANDBOX
  REVOLUT_API_VERSION_SANDBOX
  REVOLUT_PRO_VARIATION_ID_PRODUCTION
  REVOLUT_SCALE_VARIATION_ID_PRODUCTION
  REVOLUT_API_URL_PRODUCTION
  REVOLUT_API_VERSION_PRODUCTION
)

fetch_secret() {
  local name="$1"
  local err_file
  local value
  local err

  err_file="$(mktemp)"
  if value="$($GCLOUD_BIN secrets versions access latest --secret="$name" --project="$PROJECT" 2>"$err_file")"; then
    rm -f "$err_file"
    # GSM values often include a trailing newline; strip whitespace for env files.
    value="${value//$'\r'/}"
    value="${value//$'\n'/}"
    value="${value%"${value##*[![:space:]]}"}"
    value="${value#"${value%%[![:space:]]*}"}"
    printf '%s' "$value"
    return 0
  fi

  err="$(tr '\n' ' ' < "$err_file" | sed 's/[[:space:]]\+/ /g; s/^ //; s/ $//')"
  rm -f "$err_file"

  if [ -n "$err" ]; then
    echo "# WARNING: $name — $err" >&2
  else
    echo "# WARNING: $name — not found or empty in GSM" >&2
  fi

  return 1
}

for name in "${SECRETS[@]}"; do
  value="$(fetch_secret "$name" || true)"
  if [ -n "$value" ]; then
    echo "$name=$value"
  fi
done

# Canonical portal/gateway service OnAPI key (GSM name varies by network).
service_onapi_secret() {
  if [ "$NEAR_NETWORK" = "mainnet" ]; then
    echo "ONSOCIAL_MAINNET_SERVICE_ONAPI_KEY"
  else
    echo "ONSOCIAL_SERVICE_ONAPI_KEY"
  fi
}

SERVICE_ONAPI_KEY="$(fetch_secret "$(service_onapi_secret)" || true)"
if [ -z "$SERVICE_ONAPI_KEY" ]; then
  SERVICE_ONAPI_KEY="$(fetch_secret "GATEWAY_SERVICE_KEY" || true)"
fi
if [ -n "$SERVICE_ONAPI_KEY" ]; then
  echo "ONSOCIAL_API_KEY=$SERVICE_ONAPI_KEY"
fi

value="$(fetch_secret "$TELEGRAM_BOT_SECRET_NAME" || true)"
if [ -n "$value" ]; then
  echo "TELEGRAM_BOT_TOKEN=$value"
fi

# Testnet GSM names for the DM media object store. Mainnet is left unset
# until a mainnet secret name exists. Values are emitted as KEY=VALUE the
# same way as TELEGRAM_BOT_TOKEN; this script does not print them elsewhere.
if [ "$NEAR_NETWORK" != "mainnet" ]; then
  value="$(fetch_secret "DM_MEDIA_S3_ACCESS_KEY_ID_TESTNET" || true)"
  if [ -n "$value" ]; then
    echo "DM_MEDIA_S3_ACCESS_KEY_ID=$value"
  fi
  value="$(fetch_secret "DM_MEDIA_S3_SECRET_ACCESS_KEY_TESTNET" || true)"
  if [ -n "$value" ]; then
    echo "DM_MEDIA_S3_SECRET_ACCESS_KEY=$value"
  fi
  # Non-secret testnet object-storage location. Mainnet does not receive these.
  echo "DM_MEDIA_S3_BUCKET=onsocial-dm-media-testnet"
  echo "DM_MEDIA_S3_ENDPOINT=https://nbg1.your-objectstorage.com"
  echo "DM_MEDIA_S3_REGION=nbg1"
  # Web Push (Activity alerts). Mainnet is left unset like DM media.
  value="$(fetch_secret "VAPID_PUBLIC_KEY_TESTNET" || true)"
  if [ -n "$value" ]; then
    echo "VAPID_PUBLIC_KEY=$value"
  fi
  value="$(fetch_secret "VAPID_PRIVATE_KEY_TESTNET" || true)"
  if [ -n "$value" ]; then
    echo "VAPID_PRIVATE_KEY=$value"
  fi
fi

for name in "${OPTIONAL_SECRETS[@]}"; do
  value="$(fetch_secret "$name" || true)"
  if [ -n "$value" ]; then
    echo "$name=$value"
  fi
done

# Non-secret config that lives alongside secrets
echo "POSTGRES_USER=onsocial"
echo "POSTGRES_DB=onsocial_indexer"
echo "GCP_KMS_PROJECT=${PROJECT:-onsocial-protocol}"
echo "GCP_KMS_LOCATION=global"
echo "GCP_KMS_ADMIN_KEY=${GCP_KMS_ADMIN_KEY:-admin-key}"
echo "RELAYER_DELEGATE_POOL_SIZE=${RELAYER_DELEGATE_POOL_SIZE:-$DEFAULT_DELEGATE_POOL_SIZE}"
echo "PUBLIC_DOMAIN=${PUBLIC_DOMAIN:-testnet.onsocial.id}"
echo "ONSOCIAL_PORTAL_REWARDS_APP_ID=${ONSOCIAL_PORTAL_REWARDS_APP_ID:-onsocial_portal}"
echo "NEARBLOCKS_API_URL=${NEARBLOCKS_API_URL:-$([ \"$NEAR_NETWORK\" = \"mainnet\" ] && echo https://api.nearblocks.io || echo https://api-testnet.nearblocks.io)}"

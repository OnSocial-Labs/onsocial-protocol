#!/usr/bin/env bash
# Grant secretAccessor on the testnet DM media object-store keys to the deploy account.
set -euo pipefail

PROJECT="${GCP_PROJECT:-onsocial-protocol}"
ROLE="roles/secretmanager.secretAccessor"
MEMBER="serviceAccount:github-ci-deploy@${PROJECT}.iam.gserviceaccount.com"

for SECRET in \
  DM_MEDIA_S3_ACCESS_KEY_ID_TESTNET \
  DM_MEDIA_S3_SECRET_ACCESS_KEY_TESTNET
do
  echo "Granting ${ROLE} on ${SECRET} to ${MEMBER}..."
  gcloud secrets add-iam-policy-binding "$SECRET" \
    --project="$PROJECT" \
    --member="$MEMBER" \
    --role="$ROLE" >/dev/null
  echo "Current IAM policy for ${SECRET}:"
  gcloud secrets get-iam-policy "$SECRET" --project="$PROJECT"
done

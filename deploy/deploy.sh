#!/bin/sh
# Deploys CrowdCompass to your AWS account. Needs only: aws CLI (configured), tar, python3. No edits required.
# Optional env: STACK (default crowdcompass), ALERT_EMAIL, AWS_REGION, ALLOWED_CIDR, INSTANCE_TYPE
set -eu
cd "$(dirname "$0")/.."
for t in aws tar python3; do command -v "$t" >/dev/null 2>&1 || { echo "Install $t first." >&2; exit 1; }; done
STACK=${STACK:-crowdcompass}
REGION=${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region 2>/dev/null || true)}}
[ -n "$REGION" ] || { echo "Set AWS_REGION (e.g. export AWS_REGION=us-east-1)." >&2; exit 1; }
export AWS_DEFAULT_REGION=$REGION
ACCT=$(aws sts get-caller-identity --query Account --output text)
BUCKET=crowdcompass-artifacts-$ACCT-$REGION
if ! aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  if [ "$REGION" = us-east-1 ]; then aws s3api create-bucket --bucket "$BUCKET" >/dev/null
  else aws s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration "LocationConstraint=$REGION" >/dev/null; fi
  aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
fi
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
V=$(date +%s)
tar --exclude=node_modules --exclude=__pycache__ --exclude=dist -czf "$TMP/app.tgz" Dockerfile backend frontend
python3 - "$TMP/fn.zip" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as z:
    z.write("lambda/handler.py", "handler.py")
    z.write("backend/app/scoring.py", "scoring.py")
PY
aws s3 cp "$TMP/app.tgz" "s3://$BUCKET/app-$V.tgz" --quiet
aws s3 cp "$TMP/fn.zip" "s3://$BUCKET/fn-$V.zip" --quiet
aws cloudformation deploy --stack-name "$STACK" --template-file infra/template.yaml --capabilities CAPABILITY_IAM \
  --parameter-overrides "ArtifactBucket=$BUCKET" "AppKey=app-$V.tgz" "FnKey=fn-$V.zip" "AlertEmail=${ALERT_EMAIL:-}" \
  "AllowedCidr=${ALLOWED_CIDR:-0.0.0.0/0}" "InstanceType=${INSTANCE_TYPE:-t3.small}"
aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
echo "The app takes ~3 minutes after the stack finishes to build and start. Sign in as: admin"

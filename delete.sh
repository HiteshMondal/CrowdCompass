#!/bin/sh
# Deletes everything CrowdCompass created on AWS, then checks that nothing is left.
# Usage: sh delete.sh          (asks first)
#        sh delete.sh --yes    (no questions)
# Optional env: AWS_REGION, STACK
set -eu
export AWS_PAGER=""
STACK=${STACK:-crowdcompass}

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

command -v aws >/dev/null 2>&1 || die "AWS CLI not found."
ACCOUNT=$(aws sts get-caller-identity --query Account --output text) || die "Not signed in. Run: aws login"
REGION=${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region 2>/dev/null || true)}}
[ -n "$REGION" ] || die "No region. Run: AWS_REGION=your-region sh delete.sh"
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION"
BUCKET="crowdcompass-artifacts-$ACCOUNT-$REGION"
LOWER=$(printf '%s' "$STACK" | tr '[:upper:]' '[:lower:]')

echo "Account $ACCOUNT, region $REGION, stack $STACK"
if [ "${1:-}" != "--yes" ]; then
  echo "This PERMANENTLY deletes the website, events, accounts and saved reports."
  printf 'Type yes to continue: '; read -r ANSWER || ANSWER=""
  [ "$ANSWER" = yes ] || die "Cancelled. Nothing was deleted."
fi

reports_bucket() { aws cloudformation describe-stack-resource --stack-name "$STACK" --logical-resource-id Reports --query StackResourceDetail.PhysicalResourceId --output text 2>/dev/null; }
delete_stack() {
  if R=$(reports_bucket); then aws s3 rm "s3://$R" --recursive || true; fi
  aws cloudformation delete-stack --stack-name "$STACK"
  aws cloudformation wait stack-delete-complete --stack-name "$STACK"
}

say "Deleting the stack (a few minutes)"
# A second try covers a report saved while the bucket was being emptied
delete_stack || delete_stack || die "Stack delete failed. Check CloudFormation in the AWS Console, region $REGION."

say "Deleting the upload bucket and any leftover logs"
if aws s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then aws s3 rb "s3://$BUCKET" --force; fi
for g in "/aws/lambda/$STACK-evaluator" "/$STACK/app"; do
  aws logs delete-log-group --log-group-name "$g" >/dev/null 2>&1 || true
done
rm -f "$HOME/.crowdcompass/$STACK-$REGION.password"

say "Checking that nothing is left"
LEFT=0
check() {
  name=$1; shift
  if ! found=$("$@" 2>&1); then printf '  ??    %s: could not check: %s\n' "$name" "$found"; LEFT=1
  elif [ -z "$found" ] || [ "$found" = None ]; then printf '  OK    %s\n' "$name"
  else printf '  LEFT  %s: %s\n' "$name" "$found"; LEFT=1
  fi
}
check "Servers" aws ec2 describe-instances --filters "Name=tag:aws:cloudformation:stack-name,Values=$STACK" \
  Name=instance-state-name,Values=pending,running,stopping,stopped --query "Reservations[].Instances[].InstanceId" --output text
check "Networks" aws ec2 describe-vpcs --filters "Name=tag:aws:cloudformation:stack-name,Values=$STACK" --query "Vpcs[].VpcId" --output text
check "Databases" aws dynamodb list-tables --query "TableNames[?starts_with(@,'$STACK-Table-')]" --output text
check "Buckets" aws s3api list-buckets --query "Buckets[?starts_with(Name,'$LOWER-reports-') || Name=='$BUCKET'].Name" --output text
check "App logs" aws logs describe-log-groups --log-group-name-prefix "/$STACK/" --query "logGroups[].logGroupName" --output text
check "Alert logs" aws logs describe-log-groups --log-group-name-prefix "/aws/lambda/$STACK-" --query "logGroups[].logGroupName" --output text

OTHER=$(aws s3api list-buckets --query "Buckets[?starts_with(Name,'crowdcompass-artifacts-$ACCOUNT-') && Name!='$BUCKET'].Name" --output text 2>/dev/null || true)
if [ -n "$OTHER" ] && [ "$OTHER" != None ]; then
  for b in $OTHER; do
    r=${b#"crowdcompass-artifacts-$ACCOUNT-"}
    printf '\nYou also deployed in %s. To delete that too: AWS_REGION=%s sh delete.sh\n' "$r" "$r"
  done
fi

[ "$LEFT" -eq 0 ] || die "Some items need attention (see above)."
echo
echo "Done. AWS keeps a free automatic database backup for 35 days, then removes it itself."

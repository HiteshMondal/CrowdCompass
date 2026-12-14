#!/bin/sh
# CrowdCompass: install tools, sign in to AWS, check the code, deploy, wait for the site and print everything you need.
# Run again any time to update. Usage: sh run.sh
# Optional env: AWS_REGION, STACK, ALERT_EMAIL, ALLOWED_CIDR, INSTANCE_TYPE, ADMIN_PASSWORD, NO_COLOR
set -eu
cd "$(dirname "$0")"
export AWS_PAGER=""
STACK=${STACK:-crowdcompass}

# Colours (off when piped, NO_COLOR is set, or TERM=dumb)
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != dumb ]; then
  BOLD=$(printf '\033[1m'); DIM=$(printf '\033[2m'); RST=$(printf '\033[0m')
  CYN=$(printf '\033[36m'); GRN=$(printf '\033[32m'); YEL=$(printf '\033[33m'); RED=$(printf '\033[31m')
else
  BOLD=""; DIM=""; RST=""; CYN=""; GRN=""; YEL=""; RED=""
fi

say() { printf '\n%s==>%s %s%s%s\n' "$CYN$BOLD" "$RST" "$BOLD" "$*" "$RST"; }
die() { printf '\n%sERROR:%s %s\n' "$RED$BOLD" "$RST" "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

[ -f deploy/deploy.sh ] || die "Put run.sh in the project folder (next to deploy/)."

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  if has sudo; then SUDO=sudo; elif has doas; then SUDO=doas; fi
fi

install_pkgs() {
  if has apt-get; then $SUDO apt-get update && $SUDO apt-get install -y "$@"
  elif has dnf; then $SUDO dnf install -y "$@"
  elif has yum; then $SUDO yum install -y "$@"
  elif has pacman; then $SUDO pacman -S --needed --noconfirm "$@"
  elif has zypper; then $SUDO zypper --non-interactive install "$@"
  elif has apk; then $SUDO apk add "$@"
  else die "No supported package manager. Please install: $*"
  fi
}

say "Checking tools"
NEED=""
for t in curl tar gzip; do has "$t" || NEED="$NEED $t"; done
if ! has python3; then
  if has pacman; then NEED="$NEED python"; else NEED="$NEED python3"; fi
fi
if ! has aws && ! has unzip && ! has apk; then NEED="$NEED unzip"; fi
# shellcheck disable=SC2086
[ -z "$NEED" ] || install_pkgs $NEED

if ! has aws; then
  say "Installing the AWS CLI"
  if has apk; then install_pkgs aws-cli
  else
    TMP=$(mktemp -d)
    curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o "$TMP/cli.zip"
    unzip -q "$TMP/cli.zip" -d "$TMP"
    $SUDO "$TMP/aws/install" --update
    rm -rf "$TMP"
  fi
fi
has aws || die "AWS CLI not found. Open a new terminal and run this again."

say "Checking the code before deploying"
# Syntax check of every Python file (needs nothing installed)
python3 - backend/app/*.py lambda/handler.py <<'PY' || die "Syntax error in the file above. Fix it, then run this again."
import ast, sys
bad = 0
for f in sys.argv[1:]:
    try:
        ast.parse(open(f, encoding="utf-8").read(), f)
    except SyntaxError as e:
        print(f"  {f}, line {e.lineno}: {e.msg}")
        bad = 1
sys.exit(bad)
PY
# Full import check of the web app (only when its libraries are installed on this computer)
if python3 -c 'import fastapi, boto3, jwt, pydantic' >/dev/null 2>&1; then
  if ! ERR=$(cd backend && PYTHONDONTWRITEBYTECODE=1 TABLE=check JWT_SECRET=check AWS_DEFAULT_REGION=us-east-1 python3 -c 'import app.main' 2>&1); then
    printf '%s\n' "$ERR" >&2
    die "backend/app/main.py does not start. Fix the error above, then run this again."
  fi
  echo "  Code OK"
else
  echo "  Syntax OK ${DIM}(pip install -r backend/requirements.txt for a full start-up check)${RST}"
fi

say "Checking AWS sign-in"
if ! aws sts get-caller-identity >/dev/null 2>&1; then
  V=$(aws --version 2>&1); V=${V#aws-cli/}; V=${V%% *}
  MAJOR=${V%%.*}; MINOR=${V#*.}; MINOR=${MINOR%%.*}
  if [ "$MAJOR" -gt 2 ] || { [ "$MAJOR" -eq 2 ] && [ "$MINOR" -ge 32 ]; }; then
    if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then aws login; else aws login --remote; fi
  else
    aws configure
  fi
  aws sts get-caller-identity >/dev/null || die "AWS sign-in failed."
fi
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

REGION=${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region 2>/dev/null || true)}}
if [ -z "$REGION" ]; then
  printf 'AWS region [us-east-1]: '; read -r REGION || REGION=""
  REGION=${REGION:-us-east-1}
fi
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION"
echo "Account $ACCOUNT, region $REGION, stack $STACK"

stack_status() { aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].StackStatus' --output text 2>/dev/null || echo NONE; }
output() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
resource() { aws cloudformation describe-stack-resource --stack-name "$STACK" --logical-resource-id "$1" --query StackResourceDetail.PhysicalResourceId --output text; }
previous() {
  v=$(aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Parameters[?ParameterKey=='$1'].ParameterValue" --output text 2>/dev/null || true)
  [ "$v" = None ] && v=""
  printf '%s' "$v"
}

STATUS=$(stack_status)
case $STATUS in
  ROLLBACK_COMPLETE)
    say "Removing the earlier failed deployment"
    aws cloudformation delete-stack --stack-name "$STACK"
    aws cloudformation wait stack-delete-complete --stack-name "$STACK"
    STATUS=NONE ;;
  ROLLBACK_FAILED|DELETE_FAILED|UPDATE_ROLLBACK_FAILED) die "Stack is $STATUS. Run: sh delete.sh" ;;
  REVIEW_IN_PROGRESS|NONE) ;;
  *_IN_PROGRESS) die "Stack is busy ($STATUS). Wait a few minutes and run this again." ;;
esac

# Keep the settings of an existing deployment unless you give new ones
EMAIL=${ALERT_EMAIL:-$(previous AlertEmail)}
CIDR=${ALLOWED_CIDR:-$(previous AllowedCidr)}
ITYPE=${INSTANCE_TYPE:-$(previous InstanceType)}
if [ -z "$EMAIL" ]; then
  printf 'Email for crowd alerts (Enter to skip): '; read -r EMAIL || EMAIL=""
fi

say "Deploying (about 5 minutes)"
if ! STACK="$STACK" ALERT_EMAIL="$EMAIL" ALLOWED_CIDR="$CIDR" INSTANCE_TYPE="$ITYPE" sh deploy/deploy.sh; then
  aws cloudformation describe-stack-events --stack-name "$STACK" \
    --query "StackEvents[?contains(ResourceStatus,'FAILED')].[LogicalResourceId,ResourceStatusReason]" --output table 2>/dev/null || true
  die "Deployment failed. See the messages above."
fi

URL=$(output Url)
TABLE=$(resource Table)
INSTANCE=$(resource Host)
REPORTS=$(output ReportsBucket)
TOPIC=$(output AlertTopic)

say "Waiting for the website to start (usually 3 to 5 minutes)"
READY=no; i=0
while [ "$i" -lt 90 ]; do
  if curl -sf --max-time 5 "$URL/api/health" >/dev/null 2>&1; then READY=yes; break; fi
  printf '.'; i=$((i + 1)); sleep 10
done
echo

say "Setting the admin password"
PWFILE="$HOME/.crowdcompass/$STACK-$REGION.password"
mkdir -p "$HOME/.crowdcompass"; chmod 700 "$HOME/.crowdcompass"
if [ -n "${ADMIN_PASSWORD:-}" ]; then PW=$ADMIN_PASSWORD
elif [ -s "$PWFILE" ]; then PW=$(cat "$PWFILE")
else PW=$(python3 -c 'import secrets; print(secrets.token_hex(8))')
fi
# Same hash format as backend/app/main.py. Only the hash is sent to AWS.
ITEM=$(PW="$PW" python3 -c '
import hashlib, json, os, secrets
salt = secrets.token_hex(8)
h = hashlib.pbkdf2_hmac("sha256", os.environ["PW"].encode(), salt.encode(), 120000).hex()
print(json.dumps({"pk": {"S": "USER"}, "sk": {"S": "admin"}, "role": {"S": "admin"}, "pw": {"S": salt + "$" + h}}))')
aws dynamodb put-item --table-name "$TABLE" --item "$ITEM"
(umask 077; printf '%s\n' "$PW" > "$PWFILE")

LOGIN="not tested"
if [ "$READY" = yes ]; then
  if URL="$URL" PW="$PW" python3 -c '
import json, os, urllib.request as u
body = json.dumps({"username": "admin", "password": os.environ["PW"]}).encode()
u.urlopen(u.Request(os.environ["URL"] + "/api/login", body, {"Content-Type": "application/json"}), timeout=15)' 2>/dev/null
  then LOGIN="tested, works"; else LOGIN="FAILED, run this script again"; fi
fi

ALERTS="off (no email given)"
if [ -n "$EMAIL" ]; then
  SUB=$(aws sns list-subscriptions-by-topic --topic-arn "$TOPIC" --query "Subscriptions[?Endpoint=='$EMAIL'].SubscriptionArn" --output text 2>/dev/null || true)
  case $SUB in
    arn:*) ALERTS="$EMAIL (confirmed)" ;;
    *) ALERTS="$EMAIL (NOT confirmed: open the AWS Notifications email and click Confirm subscription)" ;;
  esac
fi

case $LOGIN in
  "tested, works") LC=$GRN ;;
  FAILED*) LC=$RED ;;
  *) LC=$YEL ;;
esac
case $ALERTS in
  off*) AC=$DIM ;;
  *"NOT confirmed"*) AC=$YEL ;;
  *) AC=$GRN ;;
esac

cat <<INFO

${CYN}      N${RST}
${CYN}    .-+-.${RST}
${CYN}  W | ${BOLD}o${RST}${CYN} | E${RST}    ${BOLD}CrowdCompass is deployed${RST}
${CYN}    '-+-'${RST}      ${DIM}know where the crowd is heading${RST}
${CYN}      S${RST}

${BOLD}${CYN}1. OPEN THE SITE${RST}
   Website     ${BOLD}$URL${RST}
   API docs    $URL/api/docs
   ${DIM}Use http:// (not https://)${RST}

${BOLD}${CYN}2. SIGN IN AS ADMIN (you, the first time)${RST}
   Username    ${BOLD}admin${RST}
   Password    ${BOLD}${GRN}$PW${RST}   ${LC}(login $LOGIN)${RST}
   Saved in    ${DIM}$PWFILE${RST}

${BOLD}${CYN}3. ADD YOUR TEAM${RST}
   Volunteer   Create account > Volunteer > pick a username and password. No code.
   Organizer   Create account > Organizer > username, password + organizer code.
   Admin       Create account > Admin > username, password + admin code.
   ${YEL}Get the codes:${RST} sign in as admin > ${BOLD}Team${RST} tab > copy the code.
   ${DIM}Everyone chooses their own username and password. Only "admin" exists by default.${RST}

${BOLD}${CYN}4. ALERTS${RST}
   Email       ${AC}$ALERTS${RST}

${DIM}   Region $REGION | Account $ACCOUNT | Stack $STACK
   Server $INSTANCE | Database $TABLE
   Reports bucket $REPORTS
   Logs: /$STACK/app and /aws/lambda/$STACK-evaluator${RST}

${YEL}AWS charges while this is running.${RST} To remove everything: ${BOLD}sh delete.sh${RST}
INFO

if [ "$READY" != yes ]; then
  printf '\n%sWARNING:%s the website did not answer from this computer yet.\n' "$RED$BOLD" "$RST"
  echo "Wait a few minutes and open it in your browser, or check the app logs: aws logs tail /$STACK/app --region $REGION --since 1h"
  exit 1
fi
<div align="center">

# 🧭 CrowdCompass

### Event Crowd and Queue Coordinator

*See which gates, food counters and help desks are filling up, and steer people to quieter ones before the line gets out of hand.*

![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.12-009688?logo=fastapi&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-EC2_%7C_Lambda_%7C_DynamoDB-FF9900?logo=amazonaws&logoColor=white)
![IaC](https://img.shields.io/badge/IaC-CloudFormation-8C4FFF)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)

</div>

---

## ✨ What it does

| Role | What they do |
|---|---|
| 🎪 **Organizer** | Creates events, adds venue areas, sets capacity and queue limits, watches the live dashboard, reviews reports |
| 🙋 **Volunteer** | Sends a quick queue and crowd estimate for their assigned area |
| 🛡️ **Admin** | Everything an organizer can do, plus creating organizer and admin accounts |
| 👥 **Attendee** | Benefits from shorter lines when staff redirect them to the suggested alternatives |

**Example:** a food counter reports a queue of 40 against a limit of 25. CrowdCompass scores it 160, marks it **Busy**, suggests the quietest nearby counter, and emails staff through SNS.

## 🏗️ Architecture

```mermaid
flowchart LR
  U[Organizers and volunteers] -->|HTTP| EC2[EC2: Docker<br/>React + FastAPI]
  EC2 --> DDB[(DynamoDB)]
  DDB -- stream --> L[Lambda<br/>threshold evaluator]
  L --> DDB
  L --> SNS[SNS alerts]
  SNS --> M[Staff email]
  EC2 --> S3[(S3 reports)]
  EC2 -. logs .-> CW[CloudWatch]
  L -. logs and alarm .-> CW
```

| AWS service | Role in the project |
|---|---|
| **EC2** | Runs the web app (React build served by FastAPI) in Docker |
| **IAM** | Least-privilege roles for the instance and the Lambda |
| **DynamoDB** | Single table for users, events, areas, crowd updates and alerts |
| **Lambda** | Evaluates thresholds on every new update, writes alerts, builds recommendations |
| **SNS** | Emails staff when an area becomes Busy |
| **S3** | Stores saved event reports (private, encrypted) |
| **CloudWatch** | App and function logs, plus an alarm when the Lambda errors |
| **VPC** | Dedicated network with gateway endpoints for DynamoDB and S3 |

## 📐 How scoring works

> The score is a simple project metric for coordination. It is **not** a safety certification.

```
score = round( 100 × max( queue ÷ queue_limit , people ÷ capacity ) )
```

| Score | Status | Meaning |
|---|---|---|
| below 60 | 🟢 Low | Comfortable |
| 60 to 99 | 🟡 Moderate | Getting busy |
| 100 or more | 🔴 Busy | Over the configured limit, alert sent |
| report older than 20 min | ⚪ Stale | Expired, needs a fresh update (never suggested as an alternative) |

Alternatives are fresh, non-busy areas of the same kind with the shortest reported queue. Alerts repeat at most once per area every 10 minutes.

## 📁 Project layout

```
crowdcompass/
├── backend/        FastAPI app, scoring logic, unit tests
├── frontend/       React + Vite interface
├── lambda/         Threshold evaluator (uses backend/app/scoring.py)
├── infra/          CloudFormation template (whole stack)
├── deploy/         One-command deploy script
├── run.sh          Does everything: install tools, sign in, deploy, print the link
├── delete.sh       Deletes everything on AWS and checks nothing is left
├── Dockerfile      Builds the frontend and serves everything with FastAPI
└── .gitignore
```

---

## 🚀 Deploy to AWS (step by step)

New to AWS? Follow the steps in order. Copy each grey block, paste it into your terminal and press **Enter**. Allow about 15 minutes.

> 💰 **This creates real AWS resources that can cost money for as long as they exist.** When you finish testing, run `sh delete.sh` or do [Step 7](#step-7-delete-everything).

**Before you start:** you need an AWS account, signed in with a user that has administrator access.

### Quick way: run.sh and delete.sh

Two scripts do all the work. Open a terminal ([Step 1](#step-1-open-a-terminal), Option A or any Linux terminal) and download the project ([Step 3](#step-3-download-the-project)). Then, inside the project folder:

```sh
sudo chmod +x run.sh
./run.sh
```

`run.sh` does this for you:

1. Installs any missing tools, including the AWS CLI (it may ask for your `sudo` password).
2. Signs you in to AWS if you are not signed in, and asks for a region if none is set.
3. Asks for an alert email the first time (press Enter to skip).
4. Deploys, then waits for the website to start (about 10 minutes in total).
5. Sets the `admin` password and tests the login.
6. Prints the **website link**, username, password, email status and the names of your AWS resources.

If you gave an email, open the **AWS Notifications** message and click **Confirm subscription**.

**Update or get the details again:** run `sh run.sh` again. It keeps your data, password and alert email. The server is replaced, so the **website link changes**.

**Delete everything:**

```sh
sudo chmod +x delete.sh
./delete.sh
```

Type `yes` when asked. It **permanently deletes** the website, events, accounts and saved reports, then checks that nothing is left. Use `sh delete.sh --yes` to skip the question.

<details>
<summary><b>Script settings</b></summary>

Put these in front of the command, for example `AWS_REGION=us-east-1 sh run.sh`.

| Setting | Used by | Purpose |
|---|---|---|
| `AWS_REGION` | both | Region to deploy to or delete from |
| `STACK` | both | Name of the deployment (default `crowdcompass`) |
| `ALERT_EMAIL` | `run.sh` | Email that receives alerts |
| `ALLOWED_CIDR` | `run.sh` | Who may open the website (default: everyone) |
| `INSTANCE_TYPE` | `run.sh` | Server size (default `t3.small`) |
| `ADMIN_PASSWORD` | `run.sh` | Choose your own admin password |

If you set `AWS_REGION` or `STACK` when deploying, use the same values with `delete.sh`.
</details>

> 🔑 The admin password is saved in plain text in `~/.crowdcompass/`, readable only by your user. If you run `run.sh` from another computer without that file, it creates a new password.

**Prefer to do it by hand?** Follow Steps 1 to 7 below.

### Step 1: Open a terminal

Pick **one** option.

**Option A: AWS CloudShell (easiest, nothing to install)**

1. Sign in to the [AWS Console](https://console.aws.amazon.com/).
2. Choose a region in the top right corner, for example **N. Virginia (us-east-1)**. Remember which one you chose.
3. Click the **CloudShell** icon (`>_`) in the top bar. A terminal opens, already signed in.
4. **Skip to Step 3.**

**Option B: your own Linux computer**

Install the basic tools using the line for your system:

| System | Command |
|---|---|
| Ubuntu, Debian | `sudo apt update && sudo apt install -y git curl unzip tar python3` |
| Fedora, RHEL | `sudo dnf install -y git unzip tar python3` |
| Arch | `sudo pacman -S --needed git curl unzip tar python` |
| openSUSE | `sudo zypper install -y git curl unzip tar python3` |
| Alpine | `sudo apk add git curl tar python3 aws-cli` |

Then install the AWS command line tool (**Alpine users skip this**, you already have it):

```sh
(
set -e
cd "$(mktemp -d)"
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o awscliv2.zip
unzip -q awscliv2.zip
sudo ./aws/install --update
)
aws --version
```

### Step 2: Sign in to AWS (Option B only)

```sh
aws login
```

If it asks for a region, type one such as `us-east-1`. Then finish signing in through your browser. On a computer with no browser, use `aws login --remote`.

- `aws login` needs AWS CLI 2.32.0 or newer. On an older version, run `aws configure` and enter an access key instead.
- If you sign in as an IAM user (not the root user), that user also needs the `SignInLocalDevelopmentAccess` policy.

Check that it worked. You should see your account number:

```sh
aws sts get-caller-identity
```

### Step 3: Download the project

Replace `<your-repo-url>` with this project's address:

```sh
git clone <your-repo-url> crowdcompass
cd crowdcompass
```

### Step 4: Deploy

Paste this, then type your email address when asked (or just press Enter to skip email alerts):

```sh
(
printf 'Email for crowd alerts: '
read -r EMAIL
ALERT_EMAIL="$EMAIL" sh deploy/deploy.sh
)
```

Wait about 5 minutes. It has worked when you see a line starting with `Url`. You can ignore `AdminPasswordCommand`, because Step 5 shows an easier way.

**Now check your email.** Open the message from **AWS Notifications** and click **Confirm subscription**. No alerts arrive until you do.

<details>
<summary><b>The deploy failed</b></summary>

See the reason:

```sh
aws cloudformation describe-stack-events --stack-name crowdcompass \
  --query "StackEvents[?contains(ResourceStatus,'FAILED')].[LogicalResourceId,ResourceStatusReason]" --output table
```

Fix the problem, run the delete block in [Step 7](#step-7-delete-everything), then deploy again.
</details>

<details>
<summary><b>Optional settings</b></summary>

Put these in front of the deploy command, for example `INSTANCE_TYPE=t3.medium sh deploy/deploy.sh`.

| Setting | Default | Purpose |
|---|---|---|
| `ALERT_EMAIL` | none | Email that receives alerts |
| `AWS_REGION` | your current region | Where to deploy |
| `STACK` | `crowdcompass` | Name of the deployment |
| `ALLOWED_CIDR` | `0.0.0.0/0` (everyone) | Who may open the website, for example `203.0.113.0/24` |
| `INSTANCE_TYPE` | `t3.small` | Server size |

If you change `STACK`, use that name in place of `crowdcompass` in the commands below.
</details>

### Step 5: Open the website and sign in

**1. Wait for the website to start** (about 3 more minutes):

```sh
(
set -e
URL=$(aws cloudformation describe-stacks --stack-name crowdcompass \
  --query "Stacks[0].Outputs[?OutputKey=='Url'].OutputValue" --output text)
echo "Waiting for $URL ..."
until curl -sf "$URL/api/health" >/dev/null; do sleep 10; done
echo "Ready! Open $URL"
)
```

Open the address in your browser. It starts with `http://`, **not** `https://`. If you are still waiting after 10 minutes, press **Ctrl+C** and see Troubleshooting below. If you set `ALLOWED_CIDR`, this check may not be able to reach the site even though your browser can.

**2. Get your admin password:**

1. In the AWS Console, check the region is the one you deployed to, then open **EC2** → **Instances**.
2. Select **crowdcompass**, click **Connect**, choose the **Session Manager** tab, then click **Connect**.
3. In the black window that opens, run:

```sh
sudo grep ADMIN_PASSWORD /opt/cc/.env
```

**3. Sign in** with username `admin` and the text after `ADMIN_PASSWORD=`.

> 📝 **Save this password now.** After a redeploy, that file shows a new password, but your original one is still the one that works. If you used `run.sh`, use the password it printed instead.

<details>
<summary><b>I lost the admin password</b></summary>

Quickest fix: run `sh run.sh`. It sets the password again and prints it. To do it by hand instead:

1. In the AWS Console, open **DynamoDB** → **Explore items** and select the table starting with `crowdcompass-Table`.
2. Delete the item with `pk` = `USER` and `sk` = `admin`.
3. Connect to the server as above and run `sudo docker restart cc`.
4. The password in `/opt/cc/.env` now works.
</details>

### Step 6: Try it out

1. **Setup** tab: create an event and tick **Load sample campus venue**.
2. **Send update** tab: choose a food counter, enter `40` people in the queue and send.
3. **Dashboard** tab: the counter turns **Busy** and suggests a quieter one (once another has reported). An alert appears and is emailed to you.
4. **Reports** tab: view the summary and click **Save to S3 and open**.

**Add a volunteer account (optional).** Paste this in your first terminal and answer the three questions. Avoid `"` and `\` in your answers.

```sh
(
set -e
URL=$(aws cloudformation describe-stacks --stack-name crowdcompass \
  --query "Stacks[0].Outputs[?OutputKey=='Url'].OutputValue" --output text)
printf 'Admin password: '; read -r ADMIN_PW
printf 'New volunteer username: '; read -r NAME
printf 'New volunteer password (8 or more characters): '; read -r PW
TOKEN=$(curl -sf "$URL/api/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$ADMIN_PW\"}" \
  | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
curl -s "$URL/api/users" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$NAME\",\"password\":\"$PW\",\"role\":\"volunteer\"}"
echo
)
```

`{"ok":true}` means the account was created. A long Python error usually means the admin password was wrong.

<details>
<summary><b>Updating the website after you change the code</b></summary>

Run the Step 4 block again from the project folder. Enter the **same email** (leaving it blank removes your alerts) and repeat any optional settings you used. The server is replaced, so the website address changes: run Step 5 again to find it. Your events, accounts and admin password are kept.
</details>

### Step 7: Delete everything

> ⚠️ **This permanently deletes the website, events, accounts and saved reports.**

The quickest way is `sh delete.sh`. The steps below do the same by hand.

**Want to keep your saved reports?** Download them first:

```sh
aws s3 sync "s3://$(aws cloudformation describe-stack-resource --stack-name crowdcompass \
  --logical-resource-id Reports --query StackResourceDetail.PhysicalResourceId --output text)" ./crowdcompass-reports
```

**1. Delete.** Paste the whole block into the same kind of terminal you deployed from. It takes a few minutes.

```sh
(
set -eu
STACK=${STACK:-crowdcompass}
REGION=${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region || true)}}
[ -n "$REGION" ] || { echo "Set AWS_REGION first."; exit 1; }
export AWS_DEFAULT_REGION="$REGION"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
echo "Deleting $STACK in $REGION ..."

# Empty the reports bucket (AWS will not delete a bucket that has files in it)
if REPORTS=$(aws cloudformation describe-stack-resource --stack-name "$STACK" \
  --logical-resource-id Reports --query StackResourceDetail.PhysicalResourceId --output text 2>/dev/null); then
  aws s3 rm "s3://$REPORTS" --recursive || true
fi

# Delete the server, database, network, alerts, logs and permissions
aws cloudformation delete-stack --stack-name "$STACK"
aws cloudformation wait stack-delete-complete --stack-name "$STACK"

# Delete the upload bucket that deploy.sh made (it is not part of the stack)
BUCKET="crowdcompass-artifacts-$ACCOUNT-$REGION"
if aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  aws s3 rb "s3://$BUCKET" --force
fi
echo "Done."
)
```

Make sure the region it prints is the one you deployed to.

**2. Check nothing is left:**

```sh
(
export AWS_PAGER=""
echo "--- Stack (a 'does not exist' error is GOOD):"
aws cloudformation describe-stacks --stack-name crowdcompass
echo "--- Servers:"
aws ec2 describe-instances --filters Name=tag:Name,Values=crowdcompass \
  Name=instance-state-name,Values=pending,running,stopping,stopped \
  --query "Reservations[].Instances[].InstanceId" --output text
echo "--- Storage buckets:"
aws s3 ls | grep crowdcompass
echo "--- Database tables:"
aws dynamodb list-tables --query "TableNames[?contains(@,'crowdcompass')]" --output text
echo "--- Logs:"
aws logs describe-log-groups --query "logGroups[?contains(logGroupName,'crowdcompass')].logGroupName" --output text
)
```

Apart from the stack message, every heading should have **nothing under it**.

**Good to know**

- AWS automatically keeps a backup of the deleted database for 35 days at no extra cost, then removes it.
- If you used `aws login`, run `aws logout`. If you created an access key only for this project, delete it in **IAM** → **Users** → **Security credentials**.

---

## 🧪 Run the tests

No dependencies needed:

```sh
cd backend
python3 -m unittest tests.test_scoring
```

They cover the 40 versus 25 example, score boundaries, report expiry at 19, 20 and 21 minutes, and alternative selection.

## 💻 Run locally (optional)

Uses DynamoDB Local in Docker. Alerts (Lambda and SNS) and S3 report saving only work on AWS.

```sh
# 1. Local database
docker run -d --name ddb -p 8001:8000 amazon/dynamodb-local
export AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local AWS_REGION=us-east-1
export AWS_ENDPOINT_URL_DYNAMODB=http://localhost:8001
aws dynamodb create-table --table-name crowdcompass \
  --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

# 2. Backend (terminal 1)
cd backend && python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
TABLE=crowdcompass JWT_SECRET=dev-secret ADMIN_PASSWORD=admin12345 uvicorn app.main:app --reload --port 8000

# 3. Frontend (terminal 2)
cd frontend && npm install && npm run dev      # open http://localhost:5173, sign in as admin / admin12345
```

## 🔐 Security notes

- The website is plain HTTP. For production, put **CloudFront or an ALB with an ACM certificate** in front and restrict `ALLOWED_CIDR`.
- Passwords are salted PBKDF2 hashes, sessions are signed tokens that expire after 12 hours, and the instance needs no SSH key (use SSM Session Manager).
- The S3 bucket blocks all public access and encrypts data; DynamoDB has encryption and point-in-time recovery on.

## 🛠️ Troubleshooting

<details>
<summary><b>The site does not load after deploy</b></summary>

The instance builds the Docker image on first boot, which takes about 3 minutes. Check logs in CloudWatch under `/crowdcompass/app`, or on the instance run `sudo docker logs cc`.
</details>

<details>
<summary><b>No alert emails</b></summary>

Confirm the SNS subscription email, check spam, and verify the Lambda log group `/aws/lambda/crowdcompass-evaluator`. Alerts only fire when an area becomes Busy, and at most once per area every 10 minutes.
</details>

<details>
<summary><b>"Set AWS_REGION" error</b></summary>

Run `export AWS_REGION=us-east-1` (or your region) and try again.
</details>

<details>
<summary><b>An area shows Stale</b></summary>

Its last report is older than 20 minutes. Send a fresh update from the Send update tab.
</details>

---

<div align="center">Built to keep events flowing. 🧭</div># CrowdCompass
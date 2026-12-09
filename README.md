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
├── Dockerfile      Builds the frontend and serves everything with FastAPI
└── .gitignore
```

---

## 🚀 Deploy to AWS (step by step)

### 1. Prerequisites

| Tool | Check with | Notes |
|---|---|---|
| AWS CLI v2 | `aws --version` | Install from the AWS docs |
| tar, python3 | `tar --version` and `python3 --version` | Present on virtually every Linux |
| AWS account access | `aws sts get-caller-identity` | Needs permission to create VPC, EC2, IAM, DynamoDB, Lambda, SNS, S3 and CloudWatch resources |

### 2. Configure credentials and region

```sh
aws configure                      # or use SSO / environment credentials
export AWS_REGION=us-east-1        # pick any region you like
```

### 3. Deploy

```sh
git clone <your-repo-url> crowdcompass && cd crowdcompass
ALERT_EMAIL=you@example.com sh deploy/deploy.sh
```

Optional settings (all have safe defaults):

| Variable | Default | Purpose |
|---|---|---|
| `ALERT_EMAIL` | none | Email that receives congestion alerts |
| `AWS_REGION` | your CLI region | Where to deploy |
| `STACK` | `crowdcompass` | CloudFormation stack name |
| `ALLOWED_CIDR` | `0.0.0.0/0` | Who may reach the website, for example `203.0.113.0/24` |
| `INSTANCE_TYPE` | `t3.small` | EC2 size |

The script uploads the app and Lambda code to a private artifact bucket, then creates the stack. This takes about 5 minutes.

### 4. Confirm the alert email

Open the **AWS Notification** email and click *Confirm subscription*. Alerts do not arrive until you do.

### 5. Open the site and sign in

1. Wait about 3 minutes after the stack finishes while the container builds.
2. Open the `Url` value printed at the end of the deploy.
3. Get the admin password: run the `AdminPasswordCommand` value from the outputs, then on the instance run `sudo grep ADMIN_PASSWORD /opt/cc/.env`.
4. Sign in with username `admin` and that password.

### 6. Try the full flow

1. **Setup** tab: create an event and tick *Load sample campus venue*.
2. **Send update** tab: report a queue above an area's limit (for example 40 for a food counter).
3. **Dashboard** tab: the area turns Busy, shows alternatives, and an alert appears in the history. Staff get the SNS email.
4. **Reports** tab: review peak hours and click *Save to S3 and open*.

### 7. Add volunteer accounts

Sign in at `/api/docs`, or use curl:

```sh
URL=http://your-instance-dns
TOKEN=$(curl -s "$URL/api/login" -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"YOUR_ADMIN_PASSWORD"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
curl -s "$URL/api/users" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"username":"gate-volunteer","password":"a-long-password","role":"volunteer"}'
```

### 8. Update or remove

```sh
sh deploy/deploy.sh                                   # redeploys with your latest code
aws s3 rm s3://<ReportsBucket-from-outputs> --recursive
aws cloudformation delete-stack --stack-name crowdcompass
```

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

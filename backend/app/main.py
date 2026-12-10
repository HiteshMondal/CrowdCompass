import hashlib, json, os, secrets, time, uuid
from collections import defaultdict
from typing import Literal

import boto3, jwt
from botocore.config import Config
from boto3.dynamodb.conditions import Key
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import scoring as sc

REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "us-east-1"
T = boto3.resource("dynamodb", region_name=REGION).Table(os.environ["TABLE"])
S3 = boto3.client("s3", region_name=REGION, endpoint_url=f"https://s3.{REGION}.amazonaws.com",
                  config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}))
SECRET = os.environ["JWT_SECRET"]
app = FastAPI(title="CrowdCompass", docs_url="/api/docs", openapi_url="/api/openapi.json")

# Sample campus venue used by "Load sample venue" (name, kind, capacity, queue threshold)
SAMPLE = [("Main Gate", "gate", 300, 30), ("North Gate", "gate", 200, 25), ("Food Counter 1", "food", 60, 25),
          ("Food Counter 2", "food", 60, 25), ("Help Desk", "help", 30, 10), ("Auditorium Lobby", "stage", 400, 60)]


class Login(BaseModel):
    username: str
    password: str


class NewUser(Login):
    password: str = Field(min_length=8)
    role: Literal["volunteer", "organizer", "admin"] = "volunteer"


class NewEvent(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    venue: str = Field("", max_length=120)
    sample: bool = False


class NewArea(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    kind: Literal["gate", "food", "help", "restroom", "stage", "other"] = "other"
    cap: int = Field(ge=1, le=100000)
    q_thr: int = Field(ge=1, le=10000)


class Report(BaseModel):
    event_id: str
    queue: int = Field(ge=0, le=100000)
    occupancy: int = Field(ge=0, le=100000)
    note: str = Field("", max_length=200)


def clean(o):
    return json.loads(json.dumps(o, default=lambda d: int(d) if d == int(d) else float(d)))


def hp(pw, salt=None):
    salt = salt or secrets.token_hex(8)
    return salt + "$" + hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 120_000).hex()


def user(authorization: str = Header("")):
    try:
        return jwt.decode(authorization.removeprefix("Bearer "), SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Please sign in again")


def staff(u=Depends(user)):
    if u["role"] not in ("organizer", "admin"):
        raise HTTPException(403, "Organizer access required")
    return u


@app.on_event("startup")
def boot():
    pw = os.environ.get("ADMIN_PASSWORD")
    if pw:
        try:
            T.put_item(Item={"pk": "USER", "sk": "admin", "role": "admin", "pw": hp(pw)}, ConditionExpression="attribute_not_exists(pk)")
        except Exception:
            pass  # admin already exists


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/login")
def login(b: Login):
    it = T.get_item(Key={"pk": "USER", "sk": b.username.strip().lower()}).get("Item")
    if not it or not secrets.compare_digest(hp(b.password, it["pw"].split("$")[0]), it["pw"]):
        raise HTTPException(401, "Invalid username or password")
    tok = jwt.encode({"sub": it["sk"], "role": it["role"], "exp": int(time.time()) + 43200}, SECRET, "HS256")
    return {"token": tok, "username": it["sk"], "role": it["role"]}


@app.post("/api/users")
def new_user(b: NewUser, u=Depends(staff)):
    if b.role != "volunteer" and u["role"] != "admin":
        raise HTTPException(403, "Only admins can create organizers or admins")
    try:
        T.put_item(Item={"pk": "USER", "sk": b.username.strip().lower(), "role": b.role, "pw": hp(b.password)}, ConditionExpression="attribute_not_exists(pk)")
    except T.meta.client.exceptions.ConditionalCheckFailedException:
        raise HTTPException(409, "That username is taken")
    return {"ok": True}


@app.get("/api/events")
def events(u=Depends(user)):
    return clean(sorted(T.query(KeyConditionExpression=Key("pk").eq("EVENTS"))["Items"], key=lambda e: e["created"], reverse=True))


def add_area(eid, b):
    aid = uuid.uuid4().hex[:8]
    T.put_item(Item={"pk": f"EVENT#{eid}", "sk": f"AREA#{aid}", "id": aid, "eid": eid, **b.model_dump()})
    return aid


@app.post("/api/events")
def new_event(b: NewEvent, u=Depends(staff)):
    eid = uuid.uuid4().hex[:8]
    T.put_item(Item={"pk": "EVENTS", "sk": eid, "id": eid, "name": b.name, "venue": b.venue, "created": sc.ts(), "by": u["sub"]})
    if b.sample:
        for n, k, c, q in SAMPLE:
            add_area(eid, NewArea(name=n, kind=k, cap=c, q_thr=q))
    return {"id": eid}


@app.post("/api/events/{eid}/areas")
def new_area(eid: str, b: NewArea, u=Depends(staff)):
    return {"id": add_area(eid, b)}


def view(eid):
    rows = clean(T.query(KeyConditionExpression=Key("pk").eq(f"EVENT#{eid}") & Key("sk").begins_with("AREA#"))["Items"])
    ev = [sc.evaluate(a) for a in rows]
    for a in ev:
        a["alt"] = sc.suggest(a, ev) if a["status"] == "Busy" else []
    return sorted(ev, key=lambda a: -(a["score"] if a["score"] is not None else -1))


@app.get("/api/events/{eid}/status")
def status(eid: str, u=Depends(user)):
    return view(eid)


@app.post("/api/areas/{aid}/updates")
def report_update(aid: str, r: Report, u=Depends(user)):
    key = {"pk": f"EVENT#{r.event_id}", "sk": f"AREA#{aid}"}
    if "Item" not in T.get_item(Key=key):
        raise HTTPException(404, "Area not found")
    now = sc.ts()
    T.put_item(Item={"pk": f"AREA#{aid}", "sk": f"UPD#{now}#{uuid.uuid4().hex[:4]}", "eid": r.event_id, "aid": aid,
                     "q": r.queue, "occ": r.occupancy, "by": u["sub"], "note": r.note})
    T.update_item(Key=key, UpdateExpression="SET last_q=:q, last_occ=:o, last_ts=:t, last_by=:b",
                  ExpressionAttributeValues={":q": r.queue, ":o": r.occupancy, ":t": now, ":b": u["sub"]})
    return next(a for a in view(r.event_id) if a["id"] == aid)


def alert_rows(eid, limit=50):
    q = Key("pk").eq(f"EVENT#{eid}") & Key("sk").begins_with("ALERT#")
    return clean(T.query(KeyConditionExpression=q, ScanIndexForward=False, Limit=limit)["Items"])


@app.get("/api/events/{eid}/alerts")
def alerts(eid: str, u=Depends(user)):
    return alert_rows(eid)


@app.get("/api/events/{eid}/report")
def report(eid: str, save: bool = False, u=Depends(staff)):
    hours, rows = defaultdict(int), []
    for a in view(eid):
        ups = clean(T.query(KeyConditionExpression=Key("pk").eq(f"AREA#{a['id']}"))["Items"])
        scores = [sc.score(x["q"], x["occ"], a["q_thr"], a["cap"]) for x in ups]
        for x, s in zip(ups, scores):
            h = x["sk"][4:17]  # UPD#YYYY-MM-DDTHH (UTC)
            hours[h] = max(hours[h], s)
        rows.append({"id": a["id"], "name": a["name"], "reports": len(ups), "peak": max(scores, default=0),
                     "avg_queue": round(sum(x["q"] for x in ups) / len(ups), 1) if ups else 0})
    out = {"event": eid, "generated": sc.ts(), "areas": rows, "alerts": len(alert_rows(eid, 1000)),
           "hourly": [{"hour": h, "score": s} for h, s in sorted(hours.items())[-12:]]}
    if save:
        key = f"reports/{eid}/{out['generated']}.json"
        S3.put_object(Bucket=os.environ["BUCKET"], Key=key, Body=json.dumps(out).encode(), ContentType="application/json")
        out["url"] = S3.generate_presigned_url("get_object", Params={"Bucket": os.environ["BUCKET"], "Key": key}, ExpiresIn=3600)
    return out


if os.path.isdir(os.environ.get("STATIC_DIR", "")):
    app.mount("/", StaticFiles(directory=os.environ["STATIC_DIR"], html=True))

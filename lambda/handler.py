"""Triggered by the DynamoDB stream for every new crowd update: evaluates thresholds,
stores an alert, and notifies staff through SNS (with a cooldown per area)."""
import os
from datetime import datetime, timezone

import boto3
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeDeserializer

import scoring as sc

T = boto3.resource("dynamodb").Table(os.environ["TABLE"])
SNS = boto3.client("sns")
D = TypeDeserializer()
COOLDOWN_MIN = int(os.environ.get("COOLDOWN_MIN", "10"))


def handler(event, _ctx):
    sent = 0
    for rec in event["Records"]:
        if rec["eventName"] != "INSERT":
            continue
        u = {k: D.deserialize(v) for k, v in rec["dynamodb"]["NewImage"].items()}
        pk = f"EVENT#{u['eid']}"
        key = {"pk": pk, "sk": f"AREA#{u['aid']}"}
        a = T.get_item(Key=key).get("Item")
        if not a:
            continue
        cur = sc.evaluate({**a, "last_q": u["q"], "last_occ": u["occ"], "last_ts": sc.ts()})
        if cur["status"] != "Busy":
            continue
        last = a.get("alert_ts")
        if last and (datetime.now(timezone.utc) - datetime.fromisoformat(last)).total_seconds() < COOLDOWN_MIN * 60:
            continue
        rows = T.query(KeyConditionExpression=Key("pk").eq(pk) & Key("sk").begins_with("AREA#"))["Items"]
        alts = sc.suggest(cur, [sc.evaluate(x) for x in rows])
        tip = "Try: " + ", ".join(f"{x['name']} ({x['queue']} waiting)" for x in alts) if alts else "No quieter alternative reported."
        msg = f"{a['name']} is Busy: queue {u['q']} (limit {a['q_thr']}), score {cur['score']}. {tip}"
        SNS.publish(TopicArn=os.environ["TOPIC_ARN"], Subject=f"CrowdCompass: {a['name']} is Busy"[:100], Message=msg)
        now = sc.ts()
        T.put_item(Item={"pk": pk, "sk": f"ALERT#{now}#{a['id']}", "aid": a["id"], "name": a["name"], "score": cur["score"], "queue": u["q"], "msg": msg})
        T.update_item(Key=key, UpdateExpression="SET alert_ts=:t", ExpressionAttributeValues={":t": now})
        sent += 1
    print({"alerts_sent": sent})
    return {"alerts_sent": sent}

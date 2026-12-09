"""CrowdCompass scoring: a simple project metric for coordination, NOT a safety certification.

score = round(100 * max(queue / queue_threshold, occupancy / capacity))
Low: score < 60   Moderate: 60 <= score < 100   Busy: score >= 100
A report older than STALE_MIN minutes expires and the area shows "Stale" until a volunteer reports again.
"""
from datetime import datetime, timezone

STALE_MIN = 20


def ts():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def score(queue, occ, q_thr, cap):
    return round(100 * max(float(queue) / max(float(q_thr), 1), float(occ) / max(float(cap), 1)))


def status(s):
    return "Low" if s < 60 else "Moderate" if s < 100 else "Busy"


def evaluate(a, now=None):
    now = now or datetime.now(timezone.utc)
    if not a.get("last_ts"):
        return {**a, "score": None, "status": "No data", "stale": True, "age_min": None}
    age = (now - datetime.fromisoformat(a["last_ts"])).total_seconds() / 60
    s = score(a["last_q"], a["last_occ"], a["q_thr"], a["cap"])
    stale = age > STALE_MIN
    return {**a, "score": s, "status": "Stale" if stale else status(s), "stale": stale, "age_min": round(age, 1)}


def suggest(a, areas, n=2):
    """Fresh, non-busy areas with the shortest reported queue; same kind of area first."""
    ok = [x for x in areas if x["id"] != a["id"] and x["status"] in ("Low", "Moderate")]
    ok.sort(key=lambda x: (x["kind"] != a["kind"], float(x["last_q"]), x["score"]))
    return [{"id": x["id"], "name": x["name"], "queue": x["last_q"], "status": x["status"]} for x in ok[:n]]

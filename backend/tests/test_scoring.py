import unittest
from datetime import datetime, timedelta, timezone
from app import scoring as sc

NOW = datetime(2026, 1, 10, 12, 0, tzinfo=timezone.utc)


def area(i, kind, q, occ, mins_ago, q_thr=25, cap=60):
    t = (NOW - timedelta(minutes=mins_ago)).isoformat()
    return {"id": i, "name": i, "kind": kind, "q_thr": q_thr, "cap": cap, "last_q": q, "last_occ": occ, "last_ts": t}


class Scoring(unittest.TestCase):
    def test_example_scenario(self):  # queue 40 vs threshold 25
        c1, c2 = area("c1", "food", 40, 30, 1), area("c2", "food", 8, 20, 2)
        gate = area("g", "gate", 1, 5, 1)
        ev = [sc.evaluate(x, NOW) for x in (c1, c2, gate)]
        self.assertEqual((ev[0]["score"], ev[0]["status"]), (160, "Busy"))
        self.assertEqual(sc.suggest(ev[0], ev)[0]["id"], "c2")

    def test_boundaries(self):
        self.assertEqual(sc.status(59), "Low")
        self.assertEqual(sc.status(60), "Moderate")
        self.assertEqual(sc.status(99), "Moderate")
        self.assertEqual(sc.status(100), "Busy")

    def test_occupancy_can_drive_score(self):
        self.assertEqual(sc.score(0, 90, 25, 60), 150)

    def test_report_expiry(self):
        self.assertEqual(sc.evaluate(area("a", "gate", 40, 0, 19), NOW)["status"], "Busy")
        self.assertEqual(sc.evaluate(area("a", "gate", 40, 0, 20), NOW)["status"], "Busy")
        self.assertEqual(sc.evaluate(area("a", "gate", 40, 0, 21), NOW)["status"], "Stale")

    def test_no_data_and_stale_never_suggested(self):
        busy = sc.evaluate(area("b", "food", 40, 0, 1), NOW)
        stale = sc.evaluate(area("s", "food", 1, 0, 90), NOW)
        empty = sc.evaluate({"id": "e", "name": "e", "kind": "food", "q_thr": 25, "cap": 60}, NOW)
        self.assertEqual(empty["status"], "No data")
        self.assertEqual(sc.suggest(busy, [busy, stale, empty]), [])


if __name__ == "__main__":
    unittest.main()

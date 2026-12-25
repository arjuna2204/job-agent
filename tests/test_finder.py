"""Run with: python -m unittest discover -s tests"""
import gzip
import io
import json
import re
import sqlite3
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import finder


class FakeResponse(io.BytesIO):
    def __init__(self, body, encoding=""):
        super().__init__(body)
        self.status, self.headers = 200, {"Content-Encoding": encoding}


def job(slug, n, title="Analyst"):
    return {"id": f"ashby:{slug}:{n}", "company": slug, "ats": "ashby", "slug": slug, "title": title, "location": "New York",
            "remote": 0, "department": "", "url": "", "apply_url": "", "posted": "", "description": "", "compensation": ""}


class TestHttp(unittest.TestCase):
    def test_reads_gzip_and_plain(self):
        want = {"jobs": [{"title": "Analyst – é"}]}
        raw = json.dumps(want).encode()
        for body, enc in ((gzip.compress(raw), "gzip"), (raw, "")):
            with mock.patch("urllib.request.urlopen", return_value=FakeResponse(body, enc)):
                self.assertEqual(finder.http_get_json("https://x.test"), (200, want))

    def test_keepalive_falls_back_when_the_connection_drops(self):
        api = finder.KeepAlive("x.test")
        with mock.patch.object(api, "_call", side_effect=ConnectionError), \
                mock.patch.object(finder, "http_get_json", return_value=(200, {"a": 1})) as get, \
                mock.patch.object(finder, "http_post_json", return_value=(200, {"b": 2})) as post:
            self.assertEqual(api.get("/p"), (200, {"a": 1}))
            self.assertEqual(api.post("/q", {}), (200, {"b": 2}))
        get.assert_called_once_with("https://x.test/p")
        post.assert_called_once_with("https://x.test/q", {})


class TestFilters(unittest.TestCase):
    def test_has_any_matches_the_simple_version(self):
        def simple(text, terms):
            for t in terms:
                t = t.lower().strip()
                if t and re.search(r"(?<![a-z0-9])" + re.escape(t) + r"(?![a-z0-9])", text):
                    return t
            return None
        terms = ["sales", "Sales Development", "c++", "m&a", " ", "ops", "vp, finance", "analyst"]
        for text in ("sales development rep", "senior c++ dev", "m&a analyst", "opspec", "wholesales", "", "vp, finance", "ops"):
            self.assertEqual(finder._has_any(text, terms), simple(text, terms), text)
        self.assertIsNone(finder._has_any("anything", []))

    def test_already_applied(self):
        applied = [{"company": "Ramp, Inc", "title": "Account Executive", "job_id": "ashby:ramp:1"}]
        self.assertTrue(finder.already_applied("other", "other", "ashby:ramp:1", applied))
        self.assertTrue(finder.already_applied("ramp inc", "Account  Executive!", "", applied))
        self.assertFalse(finder.already_applied("ramp inc", "Data Analyst", "", applied))
        self.assertFalse(finder.already_applied("brex", "Account Executive", "", applied))
        self.assertFalse(finder.already_applied("brex", "x", "", [{"company": "a", "title": "b", "job_id": ""}]))


class TestStore(unittest.TestCase):
    def test_vanished_jobs_close_and_the_board_index_is_used(self):
        con = sqlite3.connect(":memory:")
        con.row_factory = sqlite3.Row
        con.executescript(finder.SCHEMA)
        cfg = {"title_include": ["analyst"], "locations": ["new york"]}
        self.assertEqual(len(finder.store_jobs(con, "ashby", "a", [job("a", 1), job("a", 2)], cfg)), 2)
        finder.store_jobs(con, "ashby", "b", [job("b", 1)], cfg)
        self.assertEqual(finder.store_jobs(con, "ashby", "a", [job("a", 2)], cfg), [])
        self.assertEqual({r["id"]: r["open"] for r in con.execute("SELECT id, open FROM jobs")},
                         {"ashby:a:1": 0, "ashby:a:2": 1, "ashby:b:1": 1})
        plan = " ".join(r["detail"] for r in con.execute(
            "EXPLAIN QUERY PLAN UPDATE jobs SET open=0 WHERE ats='ashby' AND slug='a' AND open=1 AND id NOT IN ('x')"))
        self.assertIn("idx_jobs_board", plan)

    def test_boards_come_back_in_order(self):
        boards = [("A", "workday", "a"), ("B", "ashby", "b"), ("C", "workday", "c"), ("D", "lever", "d")]
        with mock.patch.object(finder, "fetch_board", side_effect=lambda ats, slug, co: (True, [co])):
            self.assertEqual([r[1][0] for r in finder.fetch_boards(boards, {})], ["A", "B", "C", "D"])


if __name__ == "__main__":
    unittest.main()

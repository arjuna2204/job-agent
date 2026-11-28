#!/usr/bin/env python3
"""Track employer replies and report what's working.

  python tools/outcomes.py add data.json   # list of {date, company, role, outcome, subject, url}
  python tools/outcomes.py report          # writes data/outcomes_report.md

outcome: interview | assessment | recruiter | offer | rejected | filled
"""
import csv, json, re, sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import finder

OUT = finder.DATA / "outcomes.csv"
FIELDS = ["date", "company", "role", "outcome", "subject", "url"]
POSITIVE = {"interview", "assessment", "recruiter", "offer"}
norm = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())


def load():
    return list(csv.DictReader(open(OUT))) if OUT.exists() else []


def add(path):
    rows = load()
    seen = {(r["url"] or r["subject"]) for r in rows}
    new = 0
    for o in json.load(open(path)):
        key = o.get("url") or o.get("subject")
        if key in seen:
            continue
        seen.add(key)
        rows.append({k: o.get(k, "") for k in FIELDS})
        new += 1
    rows.sort(key=lambda r: r["date"])
    with open(OUT, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS); w.writeheader(); w.writerows(rows)
    print(f"added {new} outcomes ({len(rows)} total)")


def category(title):
    cfg = finder.load_config()
    t = (title or "").lower()
    names = ["GTM / sales", "Product", "Finance / strategy / valuation", "Other analyst / associate"]
    for name, tier in zip(names, (cfg.get("priority") or {}).get("role_tiers", [])):
        if finder._has_any(t, tier["terms"]):
            return name
    return "Other"


def match_application(o, applied):
    """Find the application an outcome belongs to (same company; best title overlap)."""
    cands = [a for a in applied if norm(a["company"]) and (norm(a["company"]) in norm(o["company"]) or norm(o["company"]) in norm(a["company"]))]
    if not cands:
        return None
    ow = set(finder._title_key(o["role"]).split())
    return max(cands, key=lambda a: len(ow & set(finder._title_key(a["title"]).split())))


def report():
    applied = finder.load_applied()
    outs = load()
    by_app = {}
    for o in outs:
        a = match_application(o, applied)
        if a:
            k = (a["company"], a["title"])
            # keep the best outcome per application (positive beats rejection)
            if k not in by_app or (o["outcome"] in POSITIVE and by_app[k]["outcome"] not in POSITIVE):
                by_app[k] = o
    stats = defaultdict(Counter)
    for a in applied:
        if a.get("source", "").startswith("blocked"):
            continue
        cat = category(a["title"])
        o = by_app.get((a["company"], a["title"]))
        res = "positive" if o and o["outcome"] in POSITIVE else ("rejected" if o else "no reply yet")
        stats[cat][res] += 1
        stats["All"][res] += 1
    today = date.today().isoformat()
    lines = [f"# Job search outcomes (updated {today})", "",
             "| Role type | Applied | Positive (interview/assessment/recruiter) | Rejected | No reply yet | Positive rate |",
             "|---|---|---|---|---|---|"]
    for cat in ["All", "GTM / sales", "Product", "Finance / strategy / valuation", "Other analyst / associate", "Other"]:
        c = stats.get(cat)
        if not c:
            continue
        n = sum(c.values())
        lines.append(f"| {cat} | {n} | {c['positive']} | {c['rejected']} | {c['no reply yet']} | {c['positive'] / n:.0%} |")
    pos = [o for o in outs if o["outcome"] in POSITIVE]
    lines += ["", "## Positive replies", ""] + ([f"- {o['date']}: **{o['company']}** — {o['role']} ({o['outcome']})" for o in pos] or ["- none yet"])
    lines += ["", "## Recent rejections", ""] + [f"- {o['date']}: {o['company']} — {o['role']} ({o['outcome']})" for o in outs[::-1] if o["outcome"] not in POSITIVE][:15]
    unmatched = [o for o in outs if not match_application(o, applied)]
    if unmatched:
        lines += ["", f"_{len(unmatched)} replies are for applications not in applied.csv (applied before tracking started)._"]
    (finder.DATA / "outcomes_report.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "add":
        add(sys.argv[2])
    else:
        report()

"""Work out which rows to append to the Google Sheet tracker, and log jobs
Arjun ticked as applied.

Usage:
  python3 tools/sheet_sync.py plan <apply_tab.json> <applied_tab.json>
    Each json is the get_values result (or just its "values" list) for
    'Apply yourself'!A:F and 'Applied for me'!A:E.
    Prints JSON: {"apply_rows": [...], "applied_rows": [...], "self_applied": n}
    - apply_rows: new rows for 'Apply yourself'!A:H (Company, Role, Rating,
      Location, Posted, Date added, Link, Applied=false), keyed by Link (G),
      never touching existing rows. Dates are =DATE() formulas; the columns
      are formatted mm-dd-yyyy.
    - applied_rows: new rows for 'Applied for me'!A:E (Date, Company, Role, Link, Source).
    - Rows ticked TRUE in 'Apply yourself' are added to data/applied.csv
      (source "self (sheet)") so the finder never resurfaces them.
"""
import csv, json, sys, datetime, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPLY = os.path.join(ROOT, "data", "apply_yourself.csv")
APPLIED = os.path.join(ROOT, "data", "applied.csv")


def date_formula(iso):
    """'2026-11-24...' -> '=DATE(2026,11,24)' (blank if unparseable)."""
    try:
        y, m, d = (int(x) for x in (iso or "")[:10].split("-"))
        return f"=DATE({y},{m},{d})"
    except ValueError:
        return ""


def rating(priority):
    """Map finder priority (about -25..75) onto a fixed 1-10 scale."""
    try:
        p = float(priority)
    except (TypeError, ValueError):
        return ""
    return max(1, min(10, round((p + 25) / 100 * 9) + 1))


def today_et():
    try:
        from zoneinfo import ZoneInfo
        return datetime.datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    except Exception:
        return datetime.date.today().isoformat()


def load_values(path):
    d = json.load(open(path))
    if isinstance(d, dict):
        d = d.get("values") or d.get("content", {}).get("values", [])
    return d[1:] if d else []


def plan(apply_json, applied_json):
    sheet_apply = load_values(apply_json)
    sheet_applied = load_values(applied_json)
    LINK, CHECK = 6, 7  # G = Link, H = Applied
    links_apply = {(r[LINK] if len(r) > LINK else "").strip() for r in sheet_apply}

    applied = list(csv.DictReader(open(APPLIED)))
    fields = list(applied[0].keys()) if applied else ["company", "title", "job_id", "url", "date", "source"]
    known_urls = {a["url"].strip() for a in applied if a.get("url")}
    known_pairs = {(a["company"].strip().lower(), a["title"].strip().lower()) for a in applied}

    # 1) ticked boxes -> applied.csv
    today = today_et()
    added = 0
    for r in sheet_apply:
        if len(r) > CHECK and str(r[CHECK]).upper() == "TRUE":
            url = r[LINK].strip()
            if url not in known_urls and (r[1].lower(), r[2].lower()) not in known_pairs:
                applied.append({"company": r[1], "title": r[2], "job_id": "", "url": url,
                                "date": today, "source": "self (sheet)"})
                known_urls.add(url); added += 1
    if added:
        with open(APPLIED, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(applied)

    # 2) new self-apply roles
    apply_rows = []
    for r in csv.DictReader(open(APPLY)):
        url = r["url"].strip()
        if url and url not in links_apply and url not in known_urls:
            apply_rows.append([r["company"], r["title"], rating(r.get("priority")), r["location"],
                               date_formula(r["posted"]), date_formula(today), url, False])
            links_apply.add(url)

    # 3) new applications (excluding ones he ticked himself, already visible on tab 1)
    have = {((x[1] if len(x) > 1 else "").lower(), (x[2] if len(x) > 2 else "").lower()) for x in sheet_applied}
    applied_rows = []
    for a in sorted(applied, key=lambda a: a["date"]):
        if a.get("source") == "self (sheet)":
            continue
        k = (a["company"].lower(), a["title"].lower())
        if k not in have:
            applied_rows.append([date_formula(a["date"]), a["company"], a["title"], a.get("url", ""), a.get("source", "")])
            have.add(k)
    return {"apply_rows": apply_rows, "applied_rows": applied_rows, "self_applied": added}


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] != "plan":
        print(__doc__); sys.exit(1)
    print(json.dumps(plan(sys.argv[2], sys.argv[3])))

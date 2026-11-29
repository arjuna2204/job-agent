"""Work out which rows to append to the Google Sheet tracker, and log jobs
Arjun ticked as applied.

Usage:
  python3 tools/sheet_sync.py plan <apply_tab.json> <applied_tab.json>
    Each json is the get_values result (or just its "values" list) for
    'Apply yourself'!A:F and 'Applied for me'!A:E.
    Prints JSON: {"apply_rows": [...], "applied_rows": [...], "self_applied": n}
    - apply_rows: new rows for 'Apply yourself' (A=false, Company, Role,
      Location, Posted, Link), keyed by Link, never touching existing rows.
    - applied_rows: new rows for 'Applied for me' (Date, Company, Role, Link, Source).
    - Rows ticked TRUE in 'Apply yourself' are added to data/applied.csv
      (source "self (sheet)") so the finder never resurfaces them.
"""
import csv, json, sys, datetime, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPLY = os.path.join(ROOT, "data", "apply_yourself.csv")
APPLIED = os.path.join(ROOT, "data", "applied.csv")


def load_values(path):
    d = json.load(open(path))
    if isinstance(d, dict):
        d = d.get("values") or d.get("content", {}).get("values", [])
    return d[1:] if d else []


def plan(apply_json, applied_json):
    sheet_apply = load_values(apply_json)
    sheet_applied = load_values(applied_json)
    links_apply = {(r[5] if len(r) > 5 else "").strip() for r in sheet_apply}

    applied = list(csv.DictReader(open(APPLIED)))
    fields = list(applied[0].keys()) if applied else ["company", "title", "job_id", "url", "date", "source"]
    known_urls = {a["url"].strip() for a in applied if a.get("url")}
    known_pairs = {(a["company"].strip().lower(), a["title"].strip().lower()) for a in applied}

    # 1) ticked boxes -> applied.csv
    today = datetime.date.today().isoformat()
    added = 0
    for r in sheet_apply:
        if len(r) > 5 and str(r[0]).upper() == "TRUE":
            url = r[5].strip()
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
            apply_rows.append([False, r["company"], r["title"], r["location"], r["posted"][:10], url])
            links_apply.add(url)

    # 3) new applications (excluding ones he ticked himself, already visible on tab 1)
    have = {((x[1] if len(x) > 1 else "").lower(), (x[2] if len(x) > 2 else "").lower()) for x in sheet_applied}
    applied_rows = []
    for a in sorted(applied, key=lambda a: a["date"]):
        if a.get("source") == "self (sheet)":
            continue
        k = (a["company"].lower(), a["title"].lower())
        if k not in have:
            applied_rows.append([a["date"], a["company"], a["title"], a.get("url", ""), a.get("source", "")])
            have.add(k)
    return {"apply_rows": apply_rows, "applied_rows": applied_rows, "self_applied": added}


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] != "plan":
        print(__doc__); sys.exit(1)
    print(json.dumps(plan(sys.argv[2], sys.argv[3])))

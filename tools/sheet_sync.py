"""Work out which rows to append to the Google Sheet tracker, and log jobs
Arjun ticked as applied.

Usage:
  python3 tools/sheet_sync.py status <apply_tab.json> <applied_tab.json>
    Prints {"applied_status": rows for 'Applied for me'!F2:G (Status, Status date),
            "apply_status": rows for 'Apply yourself'!I2:I (Status, only for ticked rows)}.
    Run it after appending (re-read both tabs first) and write both with update_values.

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

    # 2b) postings found on plain career pages (tools/careers_watch.py)
    cpath = os.path.join(ROOT, "data", "careers_found.csv")
    if os.path.exists(cpath):
        import re as _re
        for r in csv.DictReader(open(cpath)):
            url = (r.get("url") or r.get("page") or "").strip()
            if not url:
                continue
            if url == (r.get("page") or "").strip():  # posting has no own link: make it unique per title
                url = url.split("#")[0] + "#" + _re.sub(r"[^a-z0-9]+", "-", r["title"].lower()).strip("-")
            if url in links_apply or url in known_urls:
                continue
            apply_rows.append([r["company"], r["title"], rating(r.get("priority")), r.get("location") or "(see career page)",
                               "", date_formula(today), url, False])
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


LABEL = {"offer": "Offer", "interview": "Interview", "assessment": "Assessment",
         "recruiter": "Recruiter reached out", "rejected": "Rejected", "filled": "Position filled"}
RANK = {"blocked": 99, "offer": 6, "interview": 5, "assessment": 4, "recruiter": 3, "rejected": 2, "filled": 1}
NO_REPLY = "Applied - no reply yet"


def _put(res, a, label, o):
    k = (a["company"].strip().lower(), a["title"].strip().lower())
    if k not in res or RANK.get(o["outcome"], 0) > RANK.get(res[k][2], 0):
        res[k] = (label, o["date"], o["outcome"])


def statuses(applied):
    """{(company_lower, title_lower): (label, iso_date)} from data/outcomes.csv (filled from Gmail).
    An email counts for an application only when it clearly points at it: the company matches
    and, if Arjun applied to several roles there, its role matches one of them better than the rest."""
    sys.path.insert(0, ROOT)
    import finder
    path = os.path.join(ROOT, "data", "outcomes.csv")
    outs = list(csv.DictReader(open(path))) if os.path.exists(path) else []
    norm = lambda x: "".join(ch for ch in (x or "").lower() if ch.isalnum())
    res = {}
    blocked = [a for a in applied if a.get("source", "").startswith("blocked")]
    applied = [a for a in applied if not a.get("source", "").startswith("blocked")]
    for a in blocked:
        res[(a["company"].strip().lower(), a["title"].strip().lower())] = ("Not submitted (blocked)", "", "blocked")
    for o in outs:
        oc = norm(o["company"])
        cands = [a for a in applied if norm(a["company"]) and oc and (norm(a["company"]) in oc or oc in norm(a["company"]))]
        if not cands:
            continue
        exact = [a for a in cands if norm(a["company"]) == oc]
        cands = exact or cands
        if len(cands) > 1:
            ow = set(finder._title_key(o["role"]).split())
            scored = sorted(((len(ow & set(finder._title_key(a["title"]).split())), i) for i, a in enumerate(cands)), reverse=True)
            top = [cands[i] for sc, i in scored if sc == scored[0][0]]
            if scored[0][0] == 0 or len(top) > 1:
                # Unclear which role it's about. Good news is still shown on each possible role
                # (flagged); a rejection is left off rather than risk marking the wrong role.
                if o["outcome"] in ("offer", "interview", "assessment", "recruiter") and scored[0][0] > 0:
                    for a in top:
                        _put(res, a, LABEL[o["outcome"]] + " (role not named)", o)
                continue
            cands = [cands[scored[0][1]]]
        _put(res, cands[0], LABEL.get(o["outcome"], o["outcome"].title()), o)
    return {k: (v[0], v[1]) for k, v in res.items()}


def status_columns(apply_json, applied_json):
    """Full replacement values for the computed Status columns (never the checkboxes):
    'Applied for me'!F2:G and 'Apply yourself'!I2:I, in the sheet's current row order."""
    applied = list(csv.DictReader(open(APPLIED)))
    st = statuses(applied)
    tab2 = []
    for r in load_values(applied_json):
        k = ((r[1] if len(r) > 1 else "").strip().lower(), (r[2] if len(r) > 2 else "").strip().lower())
        lab, d = st.get(k, (NO_REPLY, ""))
        tab2.append([lab, date_formula(d) if d else ""])
    tab1 = []
    for r in load_values(apply_json):
        ticked = len(r) > 7 and str(r[7]).upper() == "TRUE"
        k = ((r[0] if r else "").strip().lower(), (r[1] if len(r) > 1 else "").strip().lower())
        tab1.append([st.get(k, (NO_REPLY,))[0] if ticked else ""])
    return {"applied_status": tab2, "apply_status": tab1}


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "status":
        print(json.dumps(status_columns(sys.argv[2], sys.argv[3]))); sys.exit(0)
    if len(sys.argv) != 4 or sys.argv[1] != "plan":
        print(__doc__); sys.exit(1)
    print(json.dumps(plan(sys.argv[2], sys.argv[3])))

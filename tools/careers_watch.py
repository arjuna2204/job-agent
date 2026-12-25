#!/usr/bin/env python3
"""Watch plain company career pages (firms with no Greenhouse/Ashby/Lever/Workday board).

  python tools/careers_watch.py discover   # find career pages for not-found watchlist firms
  python tools/careers_watch.py scan       # look for new analyst/associate/intern postings

discover -> data/careers_pages.csv  (company, homepage, careers_url, ats_hint, checked)
            If a page links to a real job board (Greenhouse, Lever, Ashby, Workable...), that is
            recorded in ats_hint so the board can be added to the watchlist instead.
scan     -> data/careers_found.csv  (company, title, location, url, page, first_seen, priority)
            Only new titles are added; data/careers_seen.json remembers what was already seen.
Pages that build their job list with JavaScript can't be read; those are simply skipped.
"""
import csv, html, json, re, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import finder

DATA = finder.DATA
PAGES = DATA / "careers_pages.csv"
FOUND = DATA / "careers_found.csv"
SEEN = DATA / "careers_seen.json"
WATCH_SOURCES = {"small-ma-boutique", "lmm-pe", "search-fund-investor", "small-finance",
                 "list-banks_advisory", "list-private_credit_pe", "list-am", "list-credit",
                 "family-office", "wealth-management", "endowment-ocio", "insurance"}
SUFFIXES = {"partners", "capital", "group", "company", "co", "inc", "llc", "advisors", "advisory",
            "securities", "investment", "investments", "management", "equity", "holdings", "the", "and"}
CAREER_WORDS = re.compile(r"career|join[-_ ]?us|join[-_ ]our|opportunit|jobs|work[-_ ]with[-_ ]us|recruit|hiring|open[-_ ]positions", re.I)
ROLE_WORDS = re.compile(r"\b(analyst|associate|intern|internship|summer|fellow|coordinator|representative|investment|m&a|private equity)\b", re.I)


def fetch(url, timeout=15):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": finder.UA, "Accept": "text/html"})
        with finder.host_lock(url), urllib.request.urlopen(req, timeout=timeout, context=finder.SSL_CTX) as r:
            if "html" not in (r.headers.get("Content-Type") or "html"):
                return None, None
            return r.geturl(), r.read(600_000).decode("utf-8", "ignore")
    except Exception:
        return None, None


def domain_guesses(name):
    words = [w for w in re.findall(r"[a-z0-9]+", name.lower().replace("&", " and "))]
    core = [w for w in words if w not in SUFFIXES] or words
    joined_all = "".join(w for w in words if w != "and")
    out = [joined_all, "".join(core), "".join(core) + "partners", "".join(core) + "capital",
           "-".join(w for w in words if w != "and"), core[0] + "partners" if core else ""]
    seen, res = set(), []
    for d in out:
        if d and d not in seen and len(d) > 2:
            seen.add(d); res.append(f"https://www.{d}.com")
    return res[:6]


def links(page_html, base):
    for m in re.finditer(r'<a\b[^>]*href=["\']([^"\'#]+)["\'][^>]*>(.*?)</a>', page_html, re.I | re.S):
        try:
            href = urllib.parse.urljoin(base, html.unescape(m.group(1)).strip())
        except ValueError:
            continue
        text = re.sub(r"\s+", " ", finder.html_to_text(m.group(2))).strip()
        yield href, text


def discover_one(company):
    try:
        return _discover_one(company)
    except Exception:
        return {"company": company, "homepage": "", "careers_url": "", "ats_hint": "", "checked": finder.now_iso()[:10]}


def _discover_one(company):
    name_words = [w for w in re.findall(r"[a-z]+", company.lower()) if w not in SUFFIXES and len(w) > 2]
    for home in domain_guesses(company):
        final, page = fetch(home)
        if not page:
            continue
        if name_words and not any(w in page.lower() for w in name_words[:2]):
            continue  # some other company's site
        host = urllib.parse.urlparse(final).netloc
        hint = set(finder.slugs_from_text(page))
        best = None
        for href, text in links(page, final):
            if CAREER_WORDS.search(href) or CAREER_WORDS.search(text):
                h = urllib.parse.urlparse(href).netloc
                if h == host or h.endswith("." + host.split("www.")[-1]):
                    best = href; break
                if not best:
                    best = href  # off-site career link (often an ATS)
        if best:
            _, cpage = fetch(best)
            if cpage:
                hint |= set(finder.slugs_from_text(cpage))
        hint_s = ";".join(f"{a}:{s}" for a, s in sorted(hint)[:3])
        return {"company": company, "homepage": final, "careers_url": best or "", "ats_hint": hint_s,
                "checked": finder.now_iso()[:10]}
    return {"company": company, "homepage": "", "careers_url": "", "ats_hint": "", "checked": finder.now_iso()[:10]}


def discover():
    rows = finder.load_watchlist()
    have = {r["company"] for r in csv.DictReader(open(PAGES))} if PAGES.exists() else set()
    todo = [r["company"] for r in rows if r.get("status") == "not_found"
            and r.get("source") in WATCH_SOURCES and r["company"] not in have]
    print(f"discovering career pages for {len(todo)} firms", flush=True)
    out = list(csv.DictReader(open(PAGES))) if PAGES.exists() else []
    with ThreadPoolExecutor(max_workers=12) as ex:
        for res in ex.map(discover_one, todo):
            out.append(res)
    with open(PAGES, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["company", "homepage", "careers_url", "ats_hint", "checked"])
        w.writeheader(); w.writerows(out)
    print(f"{sum(1 for o in out if o['careers_url'])} of {len(out)} have a career page; "
          f"{sum(1 for o in out if o['ats_hint'])} link to a job board")


def postings(company, url):
    try:
        return _postings(company, url)
    except Exception:
        return []


ROLE_NOUN = re.compile(r"\b(analyst|associate|intern|internship|fellow|fellowship|representative|coordinator)\b", re.I)
NOT_A_TITLE = re.compile(r"http|@|\bjobs\b|coverage|appearance|criteria|insight|policy|overview|\d+\+?\s*years|years of|experience|required|preferred|"
                         r"certification|talent acquisition|toggle|menu|navigate|submit|copyright|disclosure|fraud|"
                         r"we |our |you |your |\?|\bthe firm\b|\bview\b|learn more|read more|click|careers?\b|section|available|more on|phd|& associates|market review|outlook", re.I)
TOO_SENIOR = re.compile(r"\b(senior|sr\.?|vp|vice president|director|principal|managing|head of|lead|partner|"
                        r"second|third|2nd|3rd|manager)\b", re.I)
ATS_HOSTS = ("greenhouse.io", "lever.co", "ashbyhq.com", "workable.com", "bamboohr.com", "myworkdayjobs.com",
             "icims.com", "rippling.com", "paylocity.com", "adp.com", "jobvite.com", "smartrecruiters.com", "breezy.hr", "dover.com")


def looks_like_title(text):
    t = re.sub(r"\s+", " ", text).strip(" -|•·")
    words = t.split()
    if not (2 <= len(words) <= 12) or len(t) > 90:
        return False
    if t.endswith(".") or NOT_A_TITLE.search(t) or TOO_SENIOR.search(t):
        return False
    if re.fullmatch(r"[A-Z][a-z]+ [A-Z][a-z]+,? [A-Z ,]{6,}", t):  # "Jane Doe ASSOCIATE" on a team page
        return False
    return bool(ROLE_NOUN.search(t))


def _postings(company, url):
    if "linkedin.com" in url:
        return []
    final, page = fetch(url)
    if not page:
        return []
    host = urllib.parse.urlparse(final).netloc.replace("www.", "")
    cfg = finder.load_config()
    found = []
    blocks = []
    for h, t in links(page, final):
        hh = urllib.parse.urlparse(h).netloc.replace("www.", "")
        if hh == host or hh.endswith("." + host) or any(a in hh for a in ATS_HOSTS):
            blocks.append((t, h))
    for m in re.finditer(r"<(h[1-5]|li|strong)\b[^>]*>(.*?)</\1>", page, re.I | re.S):
        blocks.append((re.sub(r"\s+", " ", finder.html_to_text(m.group(2))).strip(), final))
    for text, href in blocks:
        if not text or not looks_like_title(text):
            continue
        t = text.lower()
        if any(finder._has_any(t, [x]) for x in cfg.get("title_exclude", [])):
            continue
        job = {"title": text, "location": "", "remote": 0, "posted": "", "description": ""}
        found.append({"company": company, "title": text, "location": "", "url": href, "page": final,
                      "priority": finder.priority_score(job, cfg)})
    uniq = {}
    for f in found:
        k = re.sub(r"[^a-z0-9]", "", f["title"].lower())
        if k not in uniq or uniq[k]["url"] == uniq[k]["page"]:
            uniq[k] = f
    return list(uniq.values())


def scan():
    tracked = {r["company"] for r in finder.load_watchlist() if r.get("ats")}  # board already polled
    pages = [r for r in csv.DictReader(open(PAGES)) if r.get("careers_url") and r["company"] not in tracked] if PAGES.exists() else []
    seen = set(json.load(open(SEEN))) if SEEN.exists() else set()
    first_run = not SEEN.exists()
    rows = list(csv.DictReader(open(FOUND))) if FOUND.exists() else []
    new = 0
    with ThreadPoolExecutor(max_workers=12) as ex:
        for r, posts in zip(pages, ex.map(lambda r: postings(r["company"], r["careers_url"]), pages)):
            for p in posts:
                key = f'{r["company"]}|{p["title"].lower()}'
                if key in seen:
                    continue
                seen.add(key)
                p["first_seen"] = datetime.now(timezone.utc).isoformat()[:19]
                rows.append(p); new += 1
    with open(FOUND, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["company", "title", "location", "url", "page", "first_seen", "priority"])
        w.writeheader(); w.writerows(rows)
    json.dump(sorted(seen), open(SEEN, "w"))
    print(f"scanned {len(pages)} career pages: {new} new postings{' (first run)' if first_run else ''}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "discover":
        discover()
    elif cmd == "scan":
        scan()
    else:
        print(__doc__)

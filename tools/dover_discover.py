"""Check the Dover reader on Citrini Research, then find other companies hiring through Dover
(jobs.dover.com boards in Common Crawl) and add the ones with matching roles to the watchlist."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import finder  # noqa: E402

ok, jobs = finder.fetch_dover("citrini", "Citrini Research")
print(f"Citrini Research: ok={ok}, {len(jobs)} jobs")
for j in jobs:
    print(f"  {j['title']} | {j['location']} | posted {j['posted'][:10]} | {len(j['description'])} chars | {j['url']}")
if not ok:
    sys.exit("Dover reader failed")

slugs = finder.commoncrawl_slugs(max_pages=40, ats_filter=["dover"], n_indexes=4)
print(f"Dover boards found in Common Crawl: {len(slugs)}")
finder.screen_and_add(slugs, "dover", finder.load_config(), limit=600)

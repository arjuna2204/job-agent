"""Find companies hiring through Workable and BambooHR (boards in Common Crawl), screen them
against Arjun's filters, and add the ones with matching roles to the watchlist.
The board list is cached in data/<ats>_boards.txt so later runs skip the slow crawl."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import finder  # noqa: E402

cfg = finder.load_config()
for ats in ("workable", "bamboohr"):
    cache = finder.DATA / f"{ats}_boards.txt"
    if cache.exists():
        slugs = {(ats, s) for s in cache.read_text().split()}
    else:
        slugs = {x for x in finder.commoncrawl_slugs(max_pages=25, ats_filter=[ats], n_indexes=3) if x[0] == ats}
        finder.DATA.mkdir(exist_ok=True)
        if len(slugs) >= 50:  # only keep a list from a crawl that actually worked
            cache.write_text("\n".join(sorted(s for _, s in slugs)))
    print(f"{ats} boards: {len(slugs)}")
    finder.screen_and_add(slugs, ats, cfg, limit=700)

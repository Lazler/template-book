#!/usr/bin/env python3
"""Look for a newer DPM 2.0 database on the EBA website (issue #10).

    python pipeline/check_releases.py            # report only
    python pipeline/check_releases.py --update   # also write the new download into config/dpm.json

Reads the EBA overview page "Reporting frameworks", opens the newest framework pages and collects links
to "DPM2 Database*.zip". Only those links are evaluated, so changes to the page layout do not matter
as long as the download keeps its name. The newest database (by version in the file name, then by the
upload month in the URL) is compared with config/dpm.json.

Exit code 0 in both cases; with GITHUB_OUTPUT set, writes new=true|false, code=<version>, url=<link>.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://www.eba.europa.eu"
INDEX = f"{BASE}/risk-and-data-analysis/reporting-frameworks"
UA = {"User-Agent": "template-book release check"}

PAGE_RE = re.compile(r'href="((?:https://www\.eba\.europa\.eu)?/[^"]*/reporting-framework-(\d+(?:\.\d+)?))"')
ZIP_RE = re.compile(r'href="([^"]+\.zip)"', re.I)
# "DPM2 Database_v 4_2_20251125.zip", "DPM2 Database_v_4_2_1.zip"
VERSION_RE = re.compile(r"v[\s_]*(\d+)_(\d+)(?:_(\d{1,2})(?!\d))?", re.I)
MONTH_RE = re.compile(r"/files/(\d{4}-\d{2})/")


def get(url: str) -> str:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def page_version(slug: str) -> tuple[int, ...]:
    """'3.4' -> (3, 4); new style '42' -> (4, 2), '210' -> (2, 10)."""
    if "." in slug:
        return tuple(int(x) for x in slug.split("."))
    return (int(slug[0]), int(slug[1:] or 0))


def framework_pages(html: str, newest: int = 2) -> list[str]:
    pages: dict[tuple[int, ...], str] = {}
    for href, slug in PAGE_RE.findall(html):
        pages.setdefault(page_version(slug), urllib.parse.urljoin(BASE, href))
    return [pages[v] for v in sorted(pages, reverse=True)[:newest]]


def database_links(html: str) -> list[dict]:
    out = []
    for href in ZIP_RE.findall(html):
        url = urllib.parse.urljoin(BASE, href.replace(" ", "%20"))
        name = urllib.parse.unquote(url.rsplit("/", 1)[-1])
        if not re.search(r"dpm\s*2(\.0)?\s*database", name, re.I):
            continue
        m = VERSION_RE.search(name)
        if not m:
            continue
        version = tuple(int(x) for x in m.groups() if x is not None)
        month = (MONTH_RE.search(url) or [None, ""])[1]
        out.append({"code": ".".join(map(str, version)), "version": version, "month": month, "url": url, "name": name})
    return out


def newest_database() -> dict | None:
    found: dict[str, dict] = {}
    for page in framework_pages(get(INDEX)):
        print(f"checking {page}")
        for d in database_links(get(page)):
            found[d["url"]] = d
    if not found:
        return None
    return max(found.values(), key=lambda d: (d["version"], d["month"]))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", type=Path, default=ROOT / "config" / "dpm.json")
    ap.add_argument("--update", action="store_true", help="write the new download into the config")
    args = ap.parse_args()

    cfg = json.loads(args.config.read_text())
    known = {r["url"] for r in cfg["releases"]}
    best = newest_database()
    new = bool(best) and best["url"] not in known
    if not best:
        print("no DPM 2.0 database link found – has the page changed?", file=sys.stderr)
    elif new:
        print(f"new database: {best['name']} ({best['code']}, {best['month']})\n  {best['url']}")
        if args.update:
            # one DPM 2.0 database carries all releases since 3.4: replace the download, keep what is built
            entry = cfg["releases"][-1]
            entry["code"], entry["url"] = best["code"], best["url"]
            args.config.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n")
            print(f"updated {args.config}")
    else:
        print(f"up to date: {best['name']}")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"new={'true' if new else 'false'}\n")
            if best:
                f.write(f"code={best['code']}\nurl={best['url']}\nname={best['name']}\n")
    return 0 if best else 1


if __name__ == "__main__":
    sys.exit(main())

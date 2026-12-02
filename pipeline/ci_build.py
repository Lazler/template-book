#!/usr/bin/env python3
"""Download, export and build every release listed in config/dpm.json.

Each entry names one database download. A DPM 2.0 database carries several releases; "builds_from"
builds every release in it from that code on (so a newer database adds its new releases by itself),
"builds" lists them explicitly instead.

    python pipeline/ci_build.py                 # uses ./data as work dir, writes web/public/data
    python pipeline/ci_build.py --data /tmp/dpm

Already exported releases (data/parquet/<code>/Release.parquet exists) are not downloaded again.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HERE = Path(__file__).resolve().parent


def fetch_and_export(code: str, url: str, parquet: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        zpath = Path(tmp) / "dpm.zip"
        print(f"[{code}] downloading {url}", flush=True)
        req = urllib.request.Request(url, headers={"User-Agent": "template-book (DPM export)"})
        with urllib.request.urlopen(req) as r, zpath.open("wb") as f:
            shutil.copyfileobj(r, f, length=1 << 20)
        with zipfile.ZipFile(zpath) as z:
            names = [n for n in z.namelist() if n.lower().endswith((".accdb", ".mdb"))]
            if len(names) != 1:
                raise SystemExit(f"[{code}] expected one Access file in the zip, found {names}")
            # extract under a fixed name; never trust paths inside the archive
            accdb = Path(tmp) / "dpm.accdb"
            with z.open(names[0]) as src, accdb.open("wb") as dst:
                shutil.copyfileobj(src, dst, length=1 << 20)
        zpath.unlink()
        subprocess.run([sys.executable, str(HERE / "export_mdb.py"), str(accdb), str(parquet)], check=True)


def releases_in(parquet: Path, start: str | None) -> list[str]:
    """Release codes in an exported database, oldest first, from `start` on."""
    import duckdb
    codes = [r[0] for r in duckdb.sql(f"SELECT Code FROM read_parquet('{parquet / 'Release.parquet'}') ORDER BY ReleaseID").fetchall()]
    return codes[codes.index(start):] if start in codes else codes


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", type=Path, default=ROOT / "config" / "dpm.json")
    ap.add_argument("--data", type=Path, default=ROOT / "data")
    ap.add_argument("--out", type=Path, default=ROOT / "web" / "public" / "data")
    ap.add_argument("--export-only", action="store_true", help="only download and export to Parquet (for the release assets)")
    args = ap.parse_args()

    cfg = json.loads(args.config.read_text())
    for rel in cfg["releases"]:
        parquet = args.data / "parquet" / rel["code"]
        if not (parquet / "Release.parquet").exists():
            fetch_and_export(rel["code"], rel["url"], parquet)
        else:
            print(f"[{rel['code']}] using existing export in {parquet}")
        if args.export_only:
            continue
        # one DPM 2.0 database contains several releases (versioned rows); build each one listed
        builds = rel["builds"] if "builds" in rel else releases_in(parquet, rel.get("builds_from")) if "builds_from" in rel else [rel["code"]]
        if cfg.get("keep_latest"):
            builds = builds[-cfg["keep_latest"]:]   # GitHub Pages allows 1 GB per site
        print(f"[{rel['code']}] building releases {', '.join(builds)}", flush=True)
        # the newest releases get every framework, older ones only the frameworks listed (keeps the site < 1 GB)
        latest_all = set(builds[-cfg.get("all_frameworks_latest", 0):]) if cfg.get("all_frameworks_latest") else set()
        for code in builds:
            selection = ["--tables", *cfg["templates"]] if cfg.get("templates") else \
                ["--frameworks", *(["ALL"] if code in latest_all else cfg["frameworks"])]
            subprocess.run([sys.executable, str(HERE / "build_site.py"), str(parquet), str(args.out), *selection,
                            "--release", code], check=True)
    if args.export_only:
        return 0
    # what changed between any two releases (needs all releases built)
    subprocess.run([sys.executable, str(HERE / "build_diff.py"), str(args.out), "--all"], check=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

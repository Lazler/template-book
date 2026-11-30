#!/usr/bin/env python3
"""Download, export and build every release listed in config/dpm.json.

Each entry names one database download; its optional "builds" list says which releases
contained in that database are built (a DPM 2.0 database carries several releases).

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


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", type=Path, default=ROOT / "config" / "dpm.json")
    ap.add_argument("--data", type=Path, default=ROOT / "data")
    ap.add_argument("--out", type=Path, default=ROOT / "web" / "public" / "data")
    args = ap.parse_args()

    cfg = json.loads(args.config.read_text())
    for rel in cfg["releases"]:
        parquet = args.data / "parquet" / rel["code"]
        if not (parquet / "Release.parquet").exists():
            fetch_and_export(rel["code"], rel["url"], parquet)
        else:
            print(f"[{rel['code']}] using existing export in {parquet}")
        selection = ["--tables", *cfg["templates"]] if cfg.get("templates") else ["--frameworks", *cfg["frameworks"]]
        # one DPM 2.0 database contains several releases (versioned rows); build each one listed
        for code in rel.get("builds", [rel["code"]]):
            subprocess.run([sys.executable, str(HERE / "build_site.py"), str(parquet), str(args.out), *selection,
                            "--release", code], check=True)
    # what changed between neighbouring releases (needs all releases built)
    subprocess.run([sys.executable, str(HERE / "build_diff.py"), str(args.out), "--consecutive"], check=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

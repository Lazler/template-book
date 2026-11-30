#!/usr/bin/env python3
"""Export every table of an EBA DPM Access database (.accdb) to Parquet.

Uses mdbtools (mdb-tables, mdb-schema, mdb-export) to read the Access file and
DuckDB to write typed Parquet files, one per table.

    python pipeline/export_mdb.py "DPM2 Database_v 4_2_20251125.accdb" data/parquet/4.2

Column types are taken from the Access schema (not guessed from the data), so
the Parquet files are stable across releases.
"""
from __future__ import annotations

import argparse
import csv as _csv
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import duckdb

# Access type (as printed by `mdb-schema ... access`) -> DuckDB type
ACCESS_TO_DUCKDB = {
    "boolean": "BOOLEAN",
    "byte": "UTINYINT",
    "integer": "SMALLINT",
    "long integer": "INTEGER",
    "single": "FLOAT",
    "double": "DOUBLE",
    "currency": "DECIMAL(19,4)",
    "numeric": "DECIMAL(28,6)",
    "datetime": "TIMESTAMP",
    "date": "DATE",
    "date/time": "TIMESTAMP",
    "text": "VARCHAR",
    "memo/hyperlink": "VARCHAR",
    "memo": "VARCHAR",
    "replication id": "VARCHAR",
    "ole": "BLOB",
    "complex": "VARCHAR",
}

COL_RE = re.compile(r"^\s*\[(?P<name>[^\]]+)\]\s+(?P<type>[A-Za-z/ ]+?)(?:\s*\([\d,\s]+\))?(?:\s+NOT NULL)?\s*,?\s*$")


def list_tables(mdb: Path) -> list[str]:
    out = subprocess.run(["mdb-tables", "-1", str(mdb)], check=True, capture_output=True, text=True).stdout
    return [t for t in out.splitlines() if t.strip()]


def table_columns(mdb: Path, table: str) -> list[tuple[str, str]]:
    """Return [(column, duckdb_type)] from the Access DDL that mdb-schema prints."""
    ddl = subprocess.run(
        ["mdb-schema", "--no-relations", "--no-indexes", "-T", table, str(mdb), "access"],
        check=True, capture_output=True, text=True,
    ).stdout
    cols = []
    for line in ddl.splitlines():
        m = COL_RE.match(line)
        if not m:
            continue
        acc = m["type"].strip().lower()
        cols.append((m["name"], ACCESS_TO_DUCKDB.get(acc, "VARCHAR")))
    return cols


def export_table(con: duckdb.DuckDBPyConnection, mdb: Path, table: str, out_dir: Path, tmp: Path) -> int:
    cols = table_columns(mdb, table)
    csv = tmp / f"{table}.csv"
    # -b raw keeps Replication IDs (GUIDs) readable; "strip" would blank them.
    # Real OLE blobs would break the CSV, so only those tables are exported as hex.
    binmode = "hex" if any(t == "BLOB" for _, t in cols) else "raw"
    with csv.open("wb") as fh:
        # -D/-T: same ISO format for date-only and date-time values; embedded quotes are doubled
        subprocess.run(
            ["mdb-export", "-D", "%Y-%m-%d %H:%M:%S", "-T", "%Y-%m-%d %H:%M:%S", "-b", binmode, str(mdb), table],
            check=True, stdout=fh,
        )
    with csv.open(newline="", encoding="utf-8") as fh:
        header = next(_csv.reader(fh), [])
    if cols and [n for n, _ in cols] != header:
        raise RuntimeError(f"DDL columns {[n for n, _ in cols]} do not match CSV header {header}")
    target = out_dir / f"{table}.parquet"
    if cols:
        types = ", ".join(f"'{n}': '{t}'" for n, t in cols)
        src = f"read_csv('{csv}', header=true, quote='\"', escape='\"', columns={{{types}}}, " \
              f"timestampformat='%Y-%m-%d %H:%M:%S', dateformat='%Y-%m-%d', " \
              f"parallel=false, max_line_size=100000000)"
    else:  # fallback: let DuckDB infer
        src = f"read_csv('{csv}', header=true, sample_size=-1, parallel=false, max_line_size=100000000)"
    con.execute(f"COPY (SELECT * FROM {src}) TO '{target}' (FORMAT parquet, COMPRESSION zstd)")
    n = con.execute(f"SELECT count(*) FROM '{target}'").fetchone()[0]
    csv.unlink()
    return n


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("accdb", type=Path)
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("--tables", nargs="*", help="only export these tables")
    args = ap.parse_args()

    args.out_dir.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    tables = args.tables or list_tables(args.accdb)
    failed = []
    with tempfile.TemporaryDirectory() as tmp:
        for t in tables:
            t0 = time.time()
            try:
                n = export_table(con, args.accdb, t, args.out_dir, Path(tmp))
                print(f"{t:32s} {n:>10,d} rows  {time.time() - t0:6.1f}s", flush=True)
            except Exception as e:  # keep going, report at the end
                failed.append(t)
                print(f"{t:32s} FAILED: {e}", file=sys.stderr, flush=True)
    if failed:
        print(f"\n{len(failed)} table(s) failed: {', '.join(failed)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

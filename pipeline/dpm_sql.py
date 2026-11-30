#!/usr/bin/env python3
"""Run SQL against an exported DPM release (directory of Parquet files).

Every Parquet file is registered as a view named after the Access table, so
queries can use the original table names (quote reserved words: "Table").

    python pipeline/dpm_sql.py data/parquet/4.2 < docs/explore.sql
    python pipeline/dpm_sql.py data/parquet/4.2 -c "select * from Release"
    python pipeline/dpm_sql.py data/parquet/4.2 --db dpm.duckdb   # persist views for the duckdb CLI / DBeaver

Helper macros:
    tvid('F_01.01')  -> TableVID of the version valid in the current release
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import duckdb


def connect(parquet_dir: Path, db: str = ":memory:") -> duckdb.DuckDBPyConnection:
    con = duckdb.connect(db)
    for f in sorted(parquet_dir.glob("*.parquet")):
        con.execute(f"CREATE OR REPLACE VIEW \"{f.stem}\" AS SELECT * FROM read_parquet('{f.resolve()}')")
    con.execute("""
        CREATE OR REPLACE MACRO current_release() AS
            (SELECT ReleaseID FROM Release WHERE IsCurrent <> 0);
        CREATE OR REPLACE MACRO valid_in(start_id, end_id, rel) AS
            start_id <= rel AND (end_id IS NULL OR end_id > rel);
        CREATE OR REPLACE MACRO tvid(table_code) AS
            (SELECT TableVID FROM TableVersion
             WHERE Code = table_code AND valid_in(StartReleaseID, EndReleaseID, current_release()));
    """)
    return con


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("parquet_dir", type=Path)
    ap.add_argument("-c", "--command", help="SQL to run (default: read from stdin)")
    ap.add_argument("--db", default=":memory:", help="DuckDB file to create views in")
    ap.add_argument("--max-rows", type=int, default=60)
    args = ap.parse_args()

    con = connect(args.parquet_dir, args.db)
    sql = args.command if args.command is not None else ("" if sys.stdin.isatty() else sys.stdin.read())
    for stmt in con.extract_statements(sql):
        rel = con.sql(stmt.query)
        if rel is not None and stmt.type == duckdb.StatementType.SELECT:
            rel.show(max_width=250, max_rows=args.max_rows)
    return 0


if __name__ == "__main__":
    sys.exit(main())

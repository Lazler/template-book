"""Small helpers shared by the build scripts."""
from __future__ import annotations


def rows(con, sql: str, params: list | None = None) -> list[dict]:
    cur = con.execute(sql, params or [])
    names = [d[0] for d in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]


def flag(v) -> bool:
    """Access booleans are 0 / -1."""
    return bool(v) and v != 0


def clean(v: str | None) -> str | None:
    """Trim text; empty text becomes None."""
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v

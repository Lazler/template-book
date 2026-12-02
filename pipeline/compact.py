"""Compact on-disk format of templates/<CODE>.json (issue #13).

The builder produces a readable structure (see web/src/types.ts: Template). Written as is, rule texts store
every referenced label twice (de + en) and once per rule, and every cell repeats default values. `encode`
shrinks that without losing information; `decode` restores the readable structure exactly. The browser
does the same as `decode` in web/src/compact.ts.

Format (marked by "fmt": 2):
* "L": shared list of labels (ref/item/dim/iter labels); segments point into it by index.
* rule "x" instead of "text": one segment list for both languages. Strings that differ between languages
  are stored as [de, en]; runs of strings between two non-string segments are kept per language.
  Non-string segments are short dicts: {"t": "R"|"I"|"D"|"V"|"X", ...} with null fields left out and the
  table left out when it is the template itself. If de and en do not share the same non-string segments
  (never seen so far), "text" is kept unchanged.
* cells: default values are left out (void/excluded false, nullable true, sign null, rules []).
  The data point is an array [v, metric, metric source, *pairs]; each pair is P-index * 8 + source, where
  "P" lists "<dimension>|<member>" once per template and sources are SRC (null, row, col, sheet, table).
"""
from __future__ import annotations

LANGS = ("de", "en")
SRC = [None, "row", "col", "sheet", "table"]
CELL_DEFAULTS = {"void": False, "excluded": False, "nullable": True, "sign": None, "rules": []}


class _Labels:
    def __init__(self) -> None:
        self.idx: dict[str, int] = {}

    def __call__(self, s: str | None):
        if s is None:
            return None
        return self.idx.setdefault(s, len(self.idx))


def _enc_seg(s: dict, table: str, lab: _Labels) -> dict:
    t = s["t"]
    if t == "ref":
        o = {"t": "R"}
        if s["table"] != table:
            o["T"] = s["table"]
        for k, kk in (("row", "r"), ("col", "c"), ("sheet", "s")):
            if s.get(k) is not None:
                o[kk] = s[k]
        if s.get("label") is not None:
            o["l"] = lab(s["label"])
        for k, kk in (("vary", "v"), ("count", "n"), ("codes", "k")):
            if k in s:
                o[kk] = s[k]
        return o
    if t in ("item", "dim"):
        o = {"t": "I" if t == "item" else "D"}
        if s.get("code") is not None:
            o["c"] = s["code"]
        if s.get("label") is not None:
            o["l"] = lab(s["label"])
        return o
    if t == "val":
        return {"t": "V", "v": s["v"]}
    if t == "iter":
        return {"t": "X", "a": s["axis"], "k": s["codes"], "l": [lab(x) for x in s["labels"]]}
    raise ValueError(f"unknown segment {t}")


def _dec_seg(o: dict, table: str, L: list[str]) -> dict:
    t = o["t"]
    lab = lambda i: None if i is None else L[i]  # noqa: E731
    if t == "R":
        s = {"t": "ref", "table": o.get("T", table), "row": o.get("r"), "col": o.get("c"), "sheet": o.get("s"),
             "label": lab(o.get("l"))}
        for k, kk in (("vary", "v"), ("count", "n"), ("codes", "k")):
            if kk in o:
                s[k] = o[kk]
        return s
    if t in ("I", "D"):
        return {"t": "item" if t == "I" else "dim", "code": o.get("c"), "label": lab(o.get("l"))}
    if t == "V":
        return {"t": "val", "v": o["v"]}
    if t == "X":
        return {"t": "iter", "axis": o["a"], "codes": o["k"], "labels": [lab(x) for x in o["l"]]}
    raise ValueError(f"unknown segment {t}")


def _runs(segs: list) -> tuple[list[list[str]], list[dict]]:
    """Split a segment list into string runs and the non-string segments between them."""
    runs: list[list[str]] = [[]]
    objs: list[dict] = []
    for s in segs:
        if isinstance(s, str):
            runs[-1].append(s)
        else:
            objs.append(s)
            runs.append([])
    return runs, objs


def _enc_text(text: dict, table: str, lab: _Labels):
    if not isinstance(text, dict) or set(text) != set(LANGS):
        return None
    split = {lg: _runs(text[lg]) for lg in LANGS}
    if split["de"][1] != split["en"][1]:
        return None
    out: list = []
    runs_de, objs = split["de"]
    runs_en = split["en"][0]
    for i, (rd, re_) in enumerate(zip(runs_de, runs_en)):
        if rd == re_:
            out.extend(rd)
        else:
            out.append([rd, re_])
        if i < len(objs):
            out.append(_enc_seg(objs[i], table, lab))
    return out


def _dec_text(x: list, table: str, L: list[str]) -> dict:
    res: dict[str, list] = {lg: [] for lg in LANGS}
    for s in x:
        if isinstance(s, str):
            for lg in LANGS:
                res[lg].append(s)
        elif isinstance(s, list):
            for lg, run in zip(LANGS, s):
                res[lg].extend(run)
        else:
            seg = _dec_seg(s, table, L)
            for lg in LANGS:
                res[lg].append(dict(seg))
    return res


def encode(t: dict) -> dict:
    lab = _Labels()
    out = {k: v for k, v in t.items() if k not in ("cells", "rules")}
    out["fmt"] = 2
    pairs: dict[str, int] = {}
    cells = {}
    for key, c in t["cells"].items():
        cc = {k: v for k, v in c.items() if not (k in CELL_DEFAULTS and v == CELL_DEFAULTS[k])}
        dp = c.get("dp")
        if dp:
            cc["dp"] = [dp["v"], dp["m"], SRC.index(dp["mFrom"]),
                        *(pairs.setdefault(f"{d}|{m}", len(pairs)) * 8 + SRC.index(src) for d, m, src in dp["d"])]
        cells[key] = cc
    out["cells"] = cells
    rules = []
    for r in t["rules"]:
        x = _enc_text(r.get("text"), t["code"], lab)
        rr = {k: v for k, v in r.items() if k != "text" or x is None}
        if x is not None:
            rr["x"] = x
        rules.append(rr)
    out["rules"] = rules
    out["L"] = list(lab.idx)
    out["P"] = list(pairs)
    return out


def decode(d: dict) -> dict:
    if d.get("fmt") != 2:
        return d
    L = d["L"]
    P = [p.split("|", 1) for p in d["P"]]
    t = {k: v for k, v in d.items() if k not in ("fmt", "L", "P", "cells", "rules")}
    cells = {}
    for key, c in d["cells"].items():
        cell = {**{k: (list(v) if isinstance(v, list) else v) for k, v in CELL_DEFAULTS.items()}, **c}
        dp = c.get("dp")
        if dp:
            cell["dp"] = {"v": dp[0], "m": dp[1], "mFrom": SRC[dp[2]],
                          "d": [[*P[x >> 3], SRC[x & 7]] for x in dp[3:]]}
        cells[key] = cell
    t["cells"] = cells
    rules = []
    for r in d["rules"]:
        rr = {k: v for k, v in r.items() if k != "x"}
        if "x" in r:
            rr["text"] = _dec_text(r["x"], d["code"], L)
        rules.append(rr)
    t["rules"] = rules
    return t


def encode_dp_shard(sh: dict) -> dict:
    """dp/NN.json: dimension/member pairs ("P") and templates ("T") listed once per shard."""
    pairs: dict[str, int] = {}
    tpls: dict[str, int] = {}
    dps = {}
    for v, e in sh["dps"].items():
        dps[v] = {"m": e["m"], "d": [pairs.setdefault(f"{d}|{m}", len(pairs)) for d, m in e["d"]],
                  "c": [[tpls.setdefault(t, len(tpls)), k] for t, k in e["cells"]], "r": e["rules"]}
    return {"fmt": 2, "dict": sh["dict"], "P": list(pairs), "T": list(tpls), "dps": dps}


def decode_dp_shard(d: dict) -> dict:
    if d.get("fmt") != 2:
        return d
    P = [p.split("|", 1) for p in d["P"]]
    return {"dict": d["dict"], "dps": {v: {"m": e["m"], "d": [list(P[i]) for i in e["d"]],
                                           "cells": [[d["T"][t], k] for t, k in e["c"]], "rules": e["r"]}
                                       for v, e in d["dps"].items()}}

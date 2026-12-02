#!/usr/bin/env python3
"""Compare two built releases and write what changed per template.

    python pipeline/build_diff.py web/public/data 4.1 4.2
    python pipeline/build_diff.py web/public/data --consecutive      # every pair of neighbouring releases
    python pipeline/build_diff.py web/public/data --all              # every release against every older one

Cells are matched by template code and row/column/sheet codes. A cell whose data point id
(VariableID) differs counts as "changed meaning"; renamed codes with the same id do not count.

Writes under <out>/<to>/changes/
    <from>.json           summary: every template with counts
    <from>/<CODE>.json    details for one template (cells, headers, rules)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compact import decode  # noqa: E402


def load(p: Path):
    return json.loads(p.read_text())


def write(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))


def norm(expr: str | None) -> str:
    return re.sub(r"\s+", "", expr or "")


def cell_label(t: dict, key: str) -> str:
    r, c, s = key.split("|")
    lab = {("Y", h["code"]): h["label"] for h in t["axes"]["Y"]} | {("X", h["code"]): h["label"] for h in t["axes"]["X"]}
    return " · ".join(x for x in (lab.get(("Y", r)), lab.get(("X", c))) if x)


def diff_template(old: dict | None, new: dict | None) -> dict:
    code = (new or old)["code"]
    if old is None:
        return {"code": code, "status": "added"}
    if new is None:
        return {"code": code, "status": "removed"}

    cells: dict[str, dict] = {}
    for key, nc in new["cells"].items():
        oc = old["cells"].get(key)
        if oc is None:
            cells[key] = {"s": "added", "to": (nc["dp"] or {}).get("v")}
            continue
        ov, nv = (oc["dp"] or {}).get("v"), (nc["dp"] or {}).get("v")
        if ov != nv:
            cells[key] = {"s": "dp", "from": ov, "to": nv}
        elif bool(oc["void"] or oc["excluded"]) != bool(nc["void"] or nc["excluded"]):
            cells[key] = {"s": "void" if nc["void"] or nc["excluded"] else "unvoid"}
    removed = [{"key": k, "label": cell_label(old, k), "v": (oc["dp"] or {}).get("v")}
               for k, oc in old["cells"].items() if k not in new["cells"]]

    headers = []
    letter = {"Y": "r", "X": "c", "Z": "s"}
    for axis in ("Y", "X", "Z"):
        o = {h["code"]: h["label"] for h in old["axes"][axis]}
        n = {h["code"]: h["label"] for h in new["axes"][axis]}
        for c in n:
            if c not in o:
                headers.append({"axis": letter[axis], "code": c, "s": "added", "new": n[c]})
            elif (o[c] or "").strip() != (n[c] or "").strip():
                headers.append({"axis": letter[axis], "code": c, "s": "changed", "old": o[c], "new": n[c]})
        for c in o:
            if c not in n:
                headers.append({"axis": letter[axis], "code": c, "s": "removed", "old": o[c]})

    def formula(r: dict) -> tuple:
        return (norm(r["expression"]), norm((r.get("precondition") or {}).get("expression")))
    orules = {r["code"]: r for r in old["rules"]}
    nrules = {r["code"]: r for r in new["rules"]}
    both = [c for c in nrules if c in orules]
    rules = {
        "added": sorted(c for c in nrules if c not in orules),
        "removed": sorted(c for c in orules if c not in nrules),
        "changed": sorted(c for c in both if formula(nrules[c]) != formula(orules[c])),       # formula or precondition
        "severity": sorted(c for c in both if nrules[c]["severity"] != orules[c]["severity"]),
        "activation": sorted(c for c in both if nrules[c]["active"] != orules[c]["active"]),
    }
    removed_rules = [{"code": c, "expression": orules[c]["expression"]} for c in rules["removed"]]
    changed = bool(cells or removed or headers or any(rules.values()))
    return {
        "code": code, "status": "changed" if changed else "same",
        "cells": cells, "removedCells": removed, "headers": headers, "rules": rules, "removedRules": removed_rules,
        "oldRules": {c: {"expression": orules[c]["expression"], "severity": orules[c]["severity"], "active": orules[c]["active"]}
                     for c in sorted(set(rules["changed"]) | set(rules["severity"]) | set(rules["activation"]))},
    }


def counts(d: dict) -> dict:
    if d["status"] in ("added", "removed"):
        return {}
    cs = [c["s"] for c in d["cells"].values()]
    return {
        "added": cs.count("added"), "removed": len(d["removedCells"]), "dp": cs.count("dp"),
        "void": cs.count("void") + cs.count("unvoid"), "headers": len(d["headers"]),
        "rulesAdded": len(d["rules"]["added"]), "rulesRemoved": len(d["rules"]["removed"]), "rulesChanged": len(d["rules"]["changed"]),
        "rulesSeverity": len(d["rules"]["severity"]), "rulesActivation": len(d["rules"]["activation"]),
    }


def build(out: Path, frm: str, to: str) -> None:
    oi, ni = load(out / frm / "index.json"), load(out / to / "index.json")
    # only frameworks built in both releases (newer releases may carry more frameworks)
    common = set(oi["frameworks"]) & set(ni["frameworks"])
    old_codes = {t["code"]: t for t in oi["templates"] if common & set(t["frameworks"])}
    new_codes = {t["code"]: t for t in ni["templates"] if common & set(t["frameworks"])}
    summary = []
    for code in sorted(set(old_codes) | set(new_codes)):
        old = decode(load(out / frm / "templates" / f"{code}.json")) if code in old_codes else None
        new = decode(load(out / to / "templates" / f"{code}.json")) if code in new_codes else None
        d = diff_template(old, new)
        write(out / to / "changes" / frm / f"{code}.json", {"from": frm, "to": to, **d})
        entry = new_codes.get(code) or old_codes[code]
        summary.append({"code": code, "name": entry["name"], "frameworks": entry["frameworks"], "status": d["status"], **counts(d)})
    totals = {k: sum(s.get(k, 0) for s in summary) for k in ("added", "removed", "dp", "void", "headers", "rulesAdded", "rulesRemoved", "rulesChanged", "rulesSeverity", "rulesActivation")}
    totals |= {f"templates_{st}": sum(1 for s in summary if s["status"] == st) for st in ("added", "removed", "changed", "same")}
    write(out / to / "changes" / f"{frm}.json", {"from": frm, "to": to, "totals": totals, "templates": summary})
    print(f"{frm} -> {to}: " + ", ".join(f"{k} {v}" for k, v in totals.items()))


def release_order(out: Path) -> list[str]:
    codes = [p.name for p in out.iterdir() if (p / "index.json").exists()]
    return sorted(codes, key=lambda c: [int(x) if x.isdigit() else x for x in c.split(".")])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("releases", nargs="*", help="FROM TO")
    ap.add_argument("--consecutive", action="store_true", help="each release against its predecessor")
    ap.add_argument("--all", action="store_true", help="each release against every older release")
    args = ap.parse_args()
    if args.all:
        order = release_order(args.out_dir)
        pairs = [(a, b) for i, b in enumerate(order) for a in order[:i]]
    elif args.consecutive:
        order = release_order(args.out_dir)
        pairs = list(zip(order, order[1:]))
    elif len(args.releases) == 2:
        pairs = [tuple(args.releases)]
    else:
        ap.error("give FROM TO, --consecutive or --all")
    for frm, to in pairs:
        build(args.out_dir, frm, to)
    # make the available comparisons known to the frontend
    rp = args.out_dir / "releases.json"
    if rp.exists():
        r = load(rp)
        for info in r["releases"]:
            info["compare"] = sorted((p.stem for p in (args.out_dir / info["code"] / "changes").glob("*.json")),
                                     key=lambda c: [int(x) if x.isdigit() else x for x in c.split(".")]) \
                if (args.out_dir / info["code"] / "changes").exists() else []
        rp.write_text(json.dumps(r, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

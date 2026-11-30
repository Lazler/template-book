#!/usr/bin/env python3
"""Build the static site data (JSON per template) from an exported DPM release.

    python pipeline/build_site.py data/parquet/4.2 web/public/data --tables F_01.01

Writes
    <out>/<release>/templates/<CODE>.json   layout, data points and rules of one template
    <out>/<release>/index.json              templates built for this release
    <out>/releases.json                     all releases found in <out>
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from dpm_sql import connect  # noqa: E402
import rule_text  # noqa: E402


def rows(con, sql: str, params: list | None = None) -> list[dict]:
    cur = con.execute(sql, params or [])
    names = [d[0] for d in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]


def flag(v) -> bool:
    return bool(v) and v != 0


def clean(v: str | None) -> str | None:
    return v.strip() if isinstance(v, str) else v


# --------------------------------------------------------------------------- layout

def build_axes(headers: list[dict]) -> dict:
    """Group headers by direction, add depth and order, keep parent links."""
    axes: dict[str, list] = {"X": [], "Y": [], "Z": []}
    by_id = {h["HeaderID"]: h for h in headers}

    def depth(h, seen=()):
        p = h["ParentHeaderID"]
        return 0 if p is None or p not in by_id or p in seen else 1 + depth(by_id[p], seen + (p,))

    for h in sorted(headers, key=lambda h: (h["Direction"], h["Order"] or 0)):
        axes.setdefault(h["Direction"], []).append({
            "id": h["HeaderID"],
            "code": h["Code"],
            "label": clean(h["Label"]),
            "parent": h["ParentHeaderID"],
            "depth": depth(h),
            "abstract": flag(h["IsAbstract"]),
            "key": flag(h["IsKey"]),
        })
    return axes


# --------------------------------------------------------------------------- data points

def build_datapoints(con, variable_vids: list[int], rel: int) -> dict:
    if not variable_vids:
        return {}
    metrics = rows(con, """
        SELECT vv.VariableVID, vv.VariableID, i.Name AS label, ic.Code AS code, dt.Name AS datatype, p.PeriodType AS period
        FROM VariableVersion vv
        LEFT JOIN Item i ON i.ItemID = vv.PropertyID
        LEFT JOIN Property p ON p.PropertyID = vv.PropertyID
        LEFT JOIN DataType dt ON dt.DataTypeID = p.DataTypeID
        LEFT JOIN ItemCategory ic ON ic.ItemID = vv.PropertyID AND valid_in(ic.StartReleaseID, ic.EndReleaseID, ?)
        WHERE vv.VariableVID IN (SELECT unnest(?::INT[]))
    """, [rel, variable_vids])
    dims = rows(con, """
        SELECT vv.VariableVID, pi.Name AS dim_label, pc.Code AS dim_code,
               mi.Name AS mem_label, mc.Signature AS mem_code, cat.Code AS domain_code, cat.Name AS domain_label
        FROM VariableVersion vv
        JOIN ContextComposition cc ON cc.ContextID = vv.ContextID
        JOIN Item pi ON pi.ItemID = cc.PropertyID
        JOIN Item mi ON mi.ItemID = cc.ItemID
        LEFT JOIN ItemCategory pc ON pc.ItemID = cc.PropertyID AND valid_in(pc.StartReleaseID, pc.EndReleaseID, ?)
        LEFT JOIN ItemCategory mc ON mc.ItemID = cc.ItemID AND valid_in(mc.StartReleaseID, mc.EndReleaseID, ?)
        LEFT JOIN Category cat ON cat.CategoryID = mc.CategoryID
        WHERE vv.VariableVID IN (SELECT unnest(?::INT[]))
        ORDER BY vv.VariableVID, pc.Code
    """, [rel, rel, variable_vids])
    out = {}
    for m in metrics:
        out[m["VariableVID"]] = {
            "variable": m["VariableID"],
            "metric": {"code": m["code"], "label": clean(m["label"]), "datatype": m["datatype"], "period": m["period"]},
            "dims": [],
        }
    for d in dims:
        out[d["VariableVID"]]["dims"].append({
            "code": d["dim_code"], "label": clean(d["dim_label"]),
            "member": d["mem_code"], "memberLabel": clean(d["mem_label"]),
            "domain": d["domain_code"], "domainLabel": clean(d["domain_label"]),
        })
    return out


# --------------------------------------------------------------------------- rules

def norm_severity(s: str | None) -> str | None:
    return s.strip().lower() if s else None


def precondition_text(expr: str | None) -> str | None:
    """'{v_F_01.01} and {v_F_20.01}' -> 'F 01.01 und F 20.01 werden gemeldet'."""
    if not expr:
        return None
    tables = re.findall(r"\{v_([^}]+)\}", expr)
    rest = re.sub(r"\{v_[^}]+\}|\band\b|\s|\(|\)", "", expr)
    if not tables or rest:
        return None
    names = [t.replace("_", " ") for t in tables]
    if len(names) == 1:
        return f"Nur prüfen, wenn {names[0]} gemeldet wird."
    return f"Nur prüfen, wenn {', '.join(names[:-1])} und {names[-1]} gemeldet werden."


def build_rules(con, table_vid: int, rel: int) -> tuple[list[dict], dict[int, list[str]]]:
    vids = [r["OperationVID"] for r in rows(con, """
        SELECT DISTINCT n.OperationVID
        FROM TableVersionCell tvc
        JOIN OperandReferenceLocation l USING (CellID)
        JOIN OperandReference r USING (OperandReferenceID)
        JOIN OperationNode n USING (NodeID)
        JOIN OperationVersion ov ON ov.OperationVID = n.OperationVID
        WHERE tvc.TableVID = ? AND valid_in(ov.StartReleaseID, ov.EndReleaseID, ?)
    """, [table_vid, rel])]
    if not vids:
        return [], {}
    con.execute("CREATE OR REPLACE TEMP TABLE _vids AS SELECT unnest(?::INT[]) AS OperationVID", [vids])

    ops = rows(con, """
        SELECT ov.OperationVID, op.Code, op.Type, op.Source, ov.Expression, ov.Description, ov.Endorsement,
               d.Error, pre.Expression AS pre_expr, preop.Code AS pre_code
        FROM _vids JOIN OperationVersion ov USING (OperationVID)
        JOIN Operation op USING (OperationID)
        LEFT JOIN OperationVersionData d USING (OperationVID)
        LEFT JOIN OperationVersion pre ON pre.OperationVID = ov.PreconditionOperationVID
        LEFT JOIN Operation preop ON preop.OperationID = pre.OperationID
    """)
    scopes = rows(con, """
        SELECT os.OperationVID, os.Severity, os.FromSubmissionDate, mv.Code AS module, mv.VersionNumber
        FROM _vids JOIN OperationScope os USING (OperationVID)
        JOIN OperationScopeComposition osc USING (OperationScopeID)
        JOIN ModuleVersion mv USING (ModuleVID)
        WHERE os.IsActive <> 0 AND valid_in(mv.StartReleaseID, mv.EndReleaseID, ?)
        ORDER BY mv.Code
    """, [rel])
    nodes = rows(con, """
        SELECT n.OperationVID, n.NodeID, n.ParentNodeID, o.Symbol AS op, coalesce(a."Order", 0) AS arg_order,
               n.IsLeaf, n.Scalar, n.FallbackValue, n.UseIntervalArithmetics, n.AbsoluteTolerance
        FROM _vids JOIN OperationNode n USING (OperationVID)
        LEFT JOIN Operator o USING (OperatorID)
        LEFT JOIN OperatorArgument a USING (ArgumentID)
    """)
    # one row per referenced cell, with row/column/sheet labels from the current version of that table
    refs = rows(con, """
        WITH loc AS (
            SELECT n.NodeID, r.OperandReference AS kind, r.ItemID, l.CellID, l."Table" AS tbl, l.Row, l."Column", l.Sheet
            FROM _vids JOIN OperationNode n USING (OperationVID)
            JOIN OperandReference r USING (NodeID)
            LEFT JOIN OperandReferenceLocation l USING (OperandReferenceID)
        ),
        cur AS (
            SELECT TableID, TableVID FROM TableVersion WHERE valid_in(StartReleaseID, EndReleaseID, ?)
        ),
        lbl AS (SELECT * FROM header_labels),
        dims AS (  -- an axis with a single member carries no information in a cell label
            SELECT tvc.TableVID, count(DISTINCT c.RowID) AS nrows, count(DISTINCT c.ColumnID) AS ncols
            FROM TableVersionCell tvc JOIN Cell c USING (CellID) GROUP BY ALL
        )
        SELECT loc.*, tv.TableVID AS this_tvid,
               CASE WHEN dims.nrows > 1 THEN lr.Label END AS row_label,
               CASE WHEN dims.ncols > 1 THEN lc.Label END AS col_label,
               ls.Label AS sheet_label,
               it.Name AS item_label, ic.Signature AS item_code
        FROM loc
        LEFT JOIN Cell c ON c.CellID = loc.CellID
        LEFT JOIN cur tv ON tv.TableID = c.TableID
        LEFT JOIN lbl lr ON lr.TableVID = tv.TableVID AND lr.HeaderID = c.RowID
        LEFT JOIN lbl lc ON lc.TableVID = tv.TableVID AND lc.HeaderID = c.ColumnID
        LEFT JOIN lbl ls ON ls.TableVID = tv.TableVID AND ls.HeaderID = c.SheetID
        LEFT JOIN dims ON dims.TableVID = tv.TableVID
        LEFT JOIN Item it ON it.ItemID = loc.ItemID
        LEFT JOIN ItemCategory ic ON ic.ItemID = loc.ItemID AND valid_in(ic.StartReleaseID, ic.EndReleaseID, ?)
    """, [rel, rel])

    refs_by_node: dict[int, list[rule_text.Ref]] = defaultdict(list)
    cells_by_vid: dict[int, set[int]] = defaultdict(set)
    node_vid = {n["NodeID"]: n["OperationVID"] for n in nodes}
    for r in refs:
        refs_by_node[r["NodeID"]].append(rule_text.Ref(
            kind=r["kind"], table=r["tbl"], row=r["Row"], col=r["Column"], sheet=r["Sheet"],
            row_label=r["row_label"], col_label=r["col_label"], sheet_label=r["sheet_label"],
            item_code=r["item_code"], item_label=clean(r["item_label"]),
        ))
        if r["this_tvid"] == table_vid and r["CellID"] is not None:
            cells_by_vid[node_vid[r["NodeID"]]].add(r["CellID"])

    nodes_by_vid: dict[int, list[rule_text.Node]] = defaultdict(list)
    for n in nodes:
        nodes_by_vid[n["OperationVID"]].append(rule_text.Node(
            id=n["NodeID"], parent=n["ParentNodeID"], op=n["op"], arg_order=n["arg_order"],
            is_leaf=flag(n["IsLeaf"]), scalar=n["Scalar"], fallback=n["FallbackValue"],
            interval=flag(n["UseIntervalArithmetics"]),
            tolerance=float(n["AbsoluteTolerance"]) if n["AbsoluteTolerance"] is not None else None,
            refs=refs_by_node.get(n["NodeID"], []),
        ))
    scopes_by_vid: dict[int, list[dict]] = defaultdict(list)
    for s in scopes:
        scopes_by_vid[s["OperationVID"]].append({
            "module": s["module"], "version": s["VersionNumber"],
            "severity": norm_severity(s["Severity"]), "from": s["FromSubmissionDate"],
        })

    # The same formula is sometimes published under two codes -> one entry with aliases.
    groups: dict[tuple, dict] = {}
    for o in sorted(ops, key=lambda o: o["Code"]):
        vid = o["OperationVID"]
        key = (re.sub(r"\s+", "", o["Expression"] or ""), o["pre_expr"] or "")
        if key in groups:
            g = groups[key]
            g["aliases"].append(o["Code"])
            g["_vids"].append(vid)
            for s in scopes_by_vid.get(vid, []):
                if s not in g["scopes"]:
                    g["scopes"].append(s)
            continue
        rendered = rule_text.render(rule_text.build_tree(nodes_by_vid.get(vid, [])))
        sev = [s["severity"] for s in scopes_by_vid.get(vid, []) if s["severity"]]
        groups[key] = {
            "code": o["Code"],
            "aliases": [],
            "type": o["Type"],
            "source": o["Source"],
            "expression": o["Expression"],
            "text": rendered.segments,
            "notes": rendered.notes,
            "complete": rendered.complete,
            "precondition": ({"code": o["pre_code"], "expression": o["pre_expr"],
                              "text": precondition_text(o["pre_expr"])} if o["pre_expr"] else None),
            "error": o["Error"],
            "scopes": list(scopes_by_vid.get(vid, [])),
            "severity": "error" if "error" in sev else ("warning" if sev else None),
            "_vids": [vid],
        }

    rules = []
    rules_by_cell: dict[int, list[str]] = defaultdict(list)
    for g in groups.values():
        sev = {s["severity"] for s in g["scopes"] if s["severity"]}
        g["severity"] = "error" if "error" in sev else ("warning" if sev else None)
        g["active"] = bool(g["scopes"])
        cells = set().union(*(cells_by_vid.get(v, set()) for v in g.pop("_vids")))
        for c in cells:
            rules_by_cell[c].append(g["code"])
        rules.append(g)
    rules.sort(key=lambda r: r["code"])
    return rules, rules_by_cell


# --------------------------------------------------------------------------- template

def build_template(con, code: str, rel: int) -> dict | None:
    tv = rows(con, """
        SELECT tv.*, t.IsAbstract, t.HasOpenColumns, t.HasOpenRows, t.HasOpenSheets, t.IsNormalised, t.IsFlat
        FROM TableVersion tv JOIN "Table" t USING (TableID)
        WHERE tv.Code = ? AND valid_in(tv.StartReleaseID, tv.EndReleaseID, ?)
    """, [code, rel])
    if not tv:
        return None
    tv = tv[0]
    vid = tv["TableVID"]

    modules = rows(con, """
        SELECT f.Code AS framework, f.Name AS framework_name, mv.Code AS module, mv.Name AS module_name,
               mv.VersionNumber AS version, mv.FromReferenceDate AS "from", mv.ToReferenceDate AS "to"
        FROM ModuleVersionComposition mvc
        JOIN ModuleVersion mv USING (ModuleVID) JOIN Module m USING (ModuleID) JOIN Framework f USING (FrameworkID)
        WHERE mvc.TableVID = ? ORDER BY mv.Code
    """, [vid])
    headers = rows(con, """
        SELECT h.Direction, tvh."Order", hv.Code, hv.Label, tvh.HeaderID, tvh.ParentHeaderID, tvh.IsAbstract, h.IsKey
        FROM TableVersionHeader tvh JOIN HeaderVersion hv USING (HeaderVID) JOIN Header h ON h.HeaderID = tvh.HeaderID
        WHERE tvh.TableVID = ?
    """, [vid])
    cells = rows(con, """
        SELECT c.CellID, c.RowID, c.ColumnID, c.SheetID, tvc.IsVoid, tvc.IsExcluded, tvc.IsNullable, tvc.Sign, tvc.VariableVID
        FROM TableVersionCell tvc JOIN Cell c USING (CellID) WHERE tvc.TableVID = ?
    """, [vid])

    datapoints = build_datapoints(con, [c["VariableVID"] for c in cells if c["VariableVID"] is not None], rel)
    rules, rules_by_cell = build_rules(con, vid, rel)

    code_of = {h["HeaderID"]: h["Code"] for h in headers}
    cell_out = {}
    for c in cells:
        key = "|".join(code_of.get(h, "") if h is not None else "" for h in (c["RowID"], c["ColumnID"], c["SheetID"]))
        dp = datapoints.get(c["VariableVID"])
        cell_out[key] = {
            "id": c["CellID"],
            "void": flag(c["IsVoid"]),
            "excluded": flag(c["IsExcluded"]),
            "nullable": flag(c["IsNullable"]),
            "sign": c["Sign"],
            "dp": dp,
            "rules": sorted(rules_by_cell.get(c["CellID"], [])),
        }

    return {
        "code": tv["Code"],
        "name": tv["Name"],
        "description": tv["Description"],
        "flags": {k: flag(tv[k]) for k in ("IsAbstract", "HasOpenColumns", "HasOpenRows", "HasOpenSheets", "IsNormalised", "IsFlat")},
        "modules": modules,
        "axes": build_axes(headers),
        "cells": cell_out,
        "rules": rules,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("parquet_dir", type=Path)
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("--tables", nargs="+", default=["F_01.01"])
    args = ap.parse_args()

    con = connect(args.parquet_dir)
    # Header labels per table version. Labels that repeat on the same axis ("Derivatives"
    # under several parents) get their parent's label as a qualifier.
    con.execute("""
        CREATE TEMP TABLE header_labels AS
        WITH h AS (
            SELECT tvh.TableVID, tvh.HeaderID, tvh.ParentHeaderID, hd.Direction, trim(hv.Label) AS Label
            FROM TableVersionHeader tvh JOIN HeaderVersion hv USING (HeaderVID) JOIN Header hd ON hd.HeaderID = tvh.HeaderID
        )
        SELECT h.TableVID, h.HeaderID, h.Direction,
               CASE WHEN count(*) OVER (PARTITION BY h.TableVID, h.Direction, h.Label) > 1 AND p.Label IS NOT NULL
                    THEN p.Label || ' › ' || h.Label ELSE h.Label END AS Label
        FROM h LEFT JOIN h p ON p.TableVID = h.TableVID AND p.HeaderID = h.ParentHeaderID
    """)
    release = rows(con, "SELECT ReleaseID, Code, Date, Status FROM Release WHERE IsCurrent <> 0")[0]
    rel, rel_code = release["ReleaseID"], release["Code"]
    out = args.out_dir / rel_code
    (out / "templates").mkdir(parents=True, exist_ok=True)

    index = []
    for code in args.tables:
        t = build_template(con, code, rel)
        if t is None:
            print(f"{code}: not found in release {rel_code}", file=sys.stderr)
            continue
        (out / "templates" / f"{code}.json").write_text(json.dumps(t, ensure_ascii=False, separators=(",", ":")))
        incomplete = sum(not r["complete"] for r in t["rules"])
        print(f"{code}: {len(t['cells'])} cells, {len(t['rules'])} rules ({incomplete} without full text)")
        index.append({"code": t["code"], "name": t["name"],
                      "frameworks": sorted({m["framework"] for m in t["modules"]}),
                      "modules": sorted({m["module"] for m in t["modules"]})})

    (out / "index.json").write_text(json.dumps(
        {"release": rel_code, "date": release["Date"], "status": release["Status"], "templates": index},
        ensure_ascii=False, indent=1))
    releases = sorted(p.name for p in args.out_dir.iterdir() if (p / "index.json").exists())
    (args.out_dir / "releases.json").write_text(json.dumps({"current": rel_code, "releases": releases}))
    return 0


if __name__ == "__main__":
    sys.exit(main())

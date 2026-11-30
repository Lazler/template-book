"""Validation rules touching a template, with readable text (see rule_text.py)."""
from __future__ import annotations

import re
from collections import defaultdict

import rule_text
from common import clean, flag, rows

# Needs the temp tables header_labels and table_dims (see prepare_rule_tables).


def prepare_rule_tables(con) -> None:
    # Header labels per table version. Labels that repeat on the same axis ("Derivatives"
    # under several parents) get their parent's label as a qualifier.
    con.execute("""
        CREATE OR REPLACE TEMP TABLE header_labels AS
        WITH h AS (
            SELECT tvh.TableVID, tvh.HeaderID, tvh.ParentHeaderID, hd.Direction, trim(hv.Label) AS Label
            FROM TableVersionHeader tvh JOIN HeaderVersion hv USING (HeaderVID) JOIN Header hd ON hd.HeaderID = tvh.HeaderID
        )
        SELECT h.TableVID, h.HeaderID, h.Direction,
               CASE WHEN count(*) OVER (PARTITION BY h.TableVID, h.Direction, h.Label) > 1 AND p.Label IS NOT NULL
                    THEN p.Label || ' › ' || h.Label ELSE h.Label END AS Label
        FROM h LEFT JOIN h p ON p.TableVID = h.TableVID AND p.HeaderID = h.ParentHeaderID
    """)
    # an axis with a single member carries no information in a cell label
    con.execute("""
        CREATE OR REPLACE TEMP TABLE table_dims AS
        SELECT tvc.TableVID, count(DISTINCT c.RowID) AS nrows, count(DISTINCT c.ColumnID) AS ncols
        FROM TableVersionCell tvc JOIN Cell c USING (CellID) GROUP BY ALL
    """)


def norm_severity(s: str | None) -> str | None:
    return s.strip().lower() if s else None


def precondition_text(expr: str | None) -> dict | None:
    """'{v_F_01.01} and {v_F_20.01}' -> 'Nur prüfen, wenn F 01.01 und F 20.01 gemeldet werden.' (de + en)"""
    if not expr:
        return None
    tables = re.findall(r"\{v_([^}]+)\}", expr)
    rest = re.sub(r"\{v_[^}]+\}|\band\b|\s|\(|\)", "", expr)
    if not tables or rest:
        return None
    names = [t.replace("_", " ") for t in tables]
    if len(names) == 1:
        return {"de": f"Nur prüfen, wenn {names[0]} gemeldet wird.", "en": f"Only checked if {names[0]} is reported."}
    listed = ", ".join(names[:-1])
    return {"de": f"Nur prüfen, wenn {listed} und {names[-1]} gemeldet werden.",
            "en": f"Only checked if {listed} and {names[-1]} are reported."}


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
            SELECT n.NodeID, r.OperandReference AS kind, coalesce(r.ItemID, r.PropertyID) AS ItemID, l.CellID, l."Table" AS tbl, l.Row, l."Column", l.Sheet
            FROM _vids JOIN OperationNode n USING (OperationVID)
            JOIN OperandReference r USING (NodeID)
            LEFT JOIN OperandReferenceLocation l USING (OperandReferenceID)
        ),
        cur AS (
            SELECT TableID, TableVID FROM TableVersion WHERE valid_in(StartReleaseID, EndReleaseID, ?)
        ),
        lbl AS (SELECT * FROM header_labels),
        dims AS (SELECT * FROM table_dims)
        SELECT loc.*, tv.TableVID AS this_tvid,
               CASE WHEN dims.nrows > 1 THEN lr.Label END AS row_label,
               CASE WHEN dims.ncols > 1 THEN lc.Label END AS col_label,
               ls.Label AS sheet_label,
               it.Name AS item_label, CASE WHEN loc.kind = 'property' THEN ic.Code ELSE ic.Signature END AS item_code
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
        tree_nodes = nodes_by_vid.get(vid, [])
        rendered = {}
        for lang in rule_text.LANGS:  # the tree is rebuilt per language (children lists are filled in place)
            fresh = [rule_text.Node(**{**n.__dict__, "children": []}) for n in tree_nodes]
            rendered[lang] = rule_text.render(rule_text.build_tree(fresh), lang)
        sev = [s["severity"] for s in scopes_by_vid.get(vid, []) if s["severity"]]
        groups[key] = {
            "code": o["Code"],
            "aliases": [],
            "type": o["Type"],
            "source": o["Source"],
            "expression": o["Expression"],
            "text": {lang: r.segments for lang, r in rendered.items()},
            "notes": {lang: r.notes for lang, r in rendered.items()},
            "complete": rendered["de"].complete,
            "precondition": ({"code": o["pre_code"], "expression": o["pre_expr"],
                              "text": precondition_text(o["pre_expr"])} if o["pre_expr"] else None),
            "error": o["Error"],
            # most EBA descriptions just repeat the formula; keep the ones written as prose
            "description": clean(o["Description"]) if o["Description"] and "{" not in o["Description"] else None,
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

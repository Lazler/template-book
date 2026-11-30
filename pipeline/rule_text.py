"""Turn a DPM 2.0 validation rule (the OperationNode tree) into readable German text.

The EBA database stores every rule twice: as DPM-XL source (OperationVersion.Expression)
and as a parsed tree (OperationNode + OperandReference + OperandReferenceLocation).
We render the tree, so we never have to parse DPM-XL ourselves.

Output is a list of *segments* so the frontend can render cell references as
clickable chips:

    "text"                                     plain text
    {"t": "ref", "table", "row", "col", "sheet", "label", ...}   one cell or a cell pattern
    {"t": "item", "code", "label"}             a dictionary member, e.g. [eba_qAS:qx2004]
    {"t": "dim", "code", "label"}              a dimension, e.g. qEBB in a where/sub clause
    {"t": "val", "v"}                          a literal value

Unknown operators do not fail: the rule gets ``complete = False`` and the
frontend shows the DPM-XL expression instead.
"""
from __future__ import annotations

from dataclasses import dataclass, field

AGGREGATES = {"sum": "Summe aus", "count": "Anzahl von", "max_aggr": "Maximum von", "min_aggr": "Minimum von"}

# comparison -> (wording when the rule asserts it, wording inside an if-condition)
COMPARISONS = {
    "=": ("muss gleich {R} sein", "gleich {R} ist"),
    "!=": ("darf nicht gleich {R} sein", "ungleich {R} ist"),
    "<=": ("darf nicht größer sein als {R}", "kleiner oder gleich {R} ist"),
    ">=": ("darf nicht kleiner sein als {R}", "größer oder gleich {R} ist"),
    "<": ("muss kleiner sein als {R}", "kleiner als {R} ist"),
    ">": ("muss größer sein als {R}", "größer als {R} ist"),
    "in": ("muss einer der Werte {R} sein", "einer der Werte {R} ist"),
    "match": ("muss dem Muster {R} entsprechen", "dem Muster {R} entspricht"),
}
ARITH = {"+": " + ", "-": " − ", "*": " × ", "/": " ÷ "}
AXIS_DE = {"row": ("Zeile", "Zeilen"), "col": ("Spalte", "Spalten"), "sheet": ("Blatt", "Blätter")}
MAX_LISTED_CELLS = 12


@dataclass
class Ref:
    kind: str                 # 'variable' | 'item' | ...
    table: str | None = None
    row: str | None = None
    col: str | None = None
    sheet: str | None = None
    row_label: str | None = None
    col_label: str | None = None
    sheet_label: str | None = None
    item_code: str | None = None
    item_label: str | None = None


@dataclass
class Node:
    id: int
    parent: int | None
    op: str | None            # operator symbol, None for leaves
    arg_order: int
    is_leaf: bool
    scalar: str | None = None
    fallback: str | None = None
    interval: bool = False
    tolerance: float | None = None
    refs: list[Ref] = field(default_factory=list)
    children: list["Node"] = field(default_factory=list)


@dataclass
class Rendered:
    segments: list
    notes: list[str]
    complete: bool


def build_tree(nodes: list[Node]) -> Node | None:
    by_id = {n.id: n for n in nodes}
    root = None
    for n in nodes:
        if n.parent is None or n.parent not in by_id:
            root = n
        else:
            by_id[n.parent].children.append(n)
    for n in nodes:
        n.children.sort(key=lambda c: (c.arg_order, c.id))
    return root


class _Renderer:
    def __init__(self) -> None:
        self.complete = True
        self.iterations: dict[str, list[tuple[str, str | None]]] = {}  # axis -> [(code, label)]
        self.fallbacks: set[str] = set()
        self.interval = False
        self.tolerances: set[float] = set()

    # -- leaves --------------------------------------------------------------
    def cell_label(self, r: Ref, axes=("row", "col", "sheet")) -> str:
        parts = [getattr(r, f"{a}_label") for a in axes if getattr(r, a) and getattr(r, f"{a}_label")]
        return " · ".join(dict.fromkeys(parts))

    def ref_seg(self, r: Ref, fixed=("row", "col", "sheet"), extra: dict | None = None) -> dict:
        seg = {"t": "ref", "table": r.table}
        for a in ("row", "col", "sheet"):
            seg[a] = getattr(r, a) if a in fixed else None
        seg["label"] = self.cell_label(r, fixed)
        if extra:
            seg.update(extra)
        return seg

    def leaf(self, n: Node, aggregated: bool) -> list:
        if n.fallback is not None:
            self.fallbacks.add(n.fallback)
        self.interval |= n.interval
        if n.scalar is not None:
            return [self.value(n.scalar)]
        refs = [r for r in n.refs if r.kind == "variable"]
        items = [r for r in n.refs if r.kind == "item"]
        props = [r for r in n.refs if r.kind == "property"]
        if props:  # a dimension, e.g. in "where qEBB in {...}"
            return [{"t": "dim", "code": r.item_code, "label": r.item_label} for r in props[:1]]
        if items:
            segs = [{"t": "item", "code": r.item_code, "label": r.item_label} for r in items]
            return self.join(segs, ", ")
        if not refs:
            self.complete = False
            return ["…"]
        if len(refs) == 1:
            return [self.ref_seg(refs[0])]

        varying = [a for a in ("row", "col", "sheet") if len({getattr(r, a) for r in refs}) > 1]
        fixed = tuple(a for a in ("row", "col", "sheet") if a not in varying)
        tables = {r.table for r in refs}

        if aggregated:
            refs = sorted(refs, key=lambda r: (r.table or "", r.sheet or "", r.row or "", r.col or ""))
            if len(refs) <= MAX_LISTED_CELLS:
                return self.join([self.ref_seg(r) for r in refs], ", ", last=" und ")
            seg = self.ref_seg(refs[0], fixed, {"count": len(refs), "vary": varying,
                                                 "codes": {a: sorted({getattr(r, a) for r in refs}) for a in varying}})
            return [seg]

        # Not aggregated: the rule is checked once per varying coordinate ("for each row ...").
        if len(tables) == 1:
            for a in varying:
                seen = self.iterations.setdefault(a, [])
                known = {c for c, _ in seen}
                for r in sorted(refs, key=lambda r: getattr(r, a)):
                    code = getattr(r, a)
                    if code not in known:
                        seen.append((code, getattr(r, f"{a}_label")))
                        known.add(code)
            return [self.ref_seg(refs[0], fixed, {"vary": varying})]
        self.complete = False
        return self.join([self.ref_seg(r) for r in refs], ", ")

    @staticmethod
    def value(v: str) -> dict:
        s = v.strip()
        if s.lower() in ("true", "false"):
            s = "wahr" if s.lower() == "true" else "falsch"
        elif s in ('""', "''"):
            s = "leer"
        return {"t": "val", "v": s}

    @staticmethod
    def join(parts: list, sep, last=None) -> list:
        out: list = []
        for i, p in enumerate(parts):
            if i:
                out.append(last if (last and i == len(parts) - 1) else sep)
            out.extend(p if isinstance(p, list) else [p])
        return out

    # -- inner nodes ----------------------------------------------------------
    def expr(self, n: Node, mode: str = "value", aggregated: bool = False) -> list:
        """mode: 'assert' (top-level statement), 'cond' (inside if), 'value' (operand)."""
        if n.tolerance is not None:
            self.tolerances.add(n.tolerance)
        if n.is_leaf:
            return self.leaf(n, aggregated)
        op, ch = n.op, n.children

        if op == "()":
            inner = self.expr(ch[0], mode, aggregated) if ch else []
            return ["(", *inner, ")"] if mode == "value" and ch and ch[0].op in ARITH else inner
        if op == "if-then-else":
            out = ["Wenn ", *self.expr(ch[0], "cond"), ", dann gilt: ", *self.expr(ch[1], "assert")]
            if len(ch) > 2:
                out += ["; sonst gilt: ", *self.expr(ch[2], "assert")]
            return out
        if op in ("and", "or"):
            word = " und " if op == "and" else " oder "
            return self.join([self.expr(c, mode) for c in ch], word)
        if op == "xor":
            return ["entweder ", *self.expr(ch[0], mode), " oder ", *self.expr(ch[1], mode)]
        if op == "not":
            inner = ch[0]
            while inner.op == "()" and inner.children:
                inner = inner.children[0]
            if inner.op == "isnull" and inner.children:  # not(isnull(x)): "x must not be empty"
                return [*self.expr(inner.children[0]), " darf nicht leer sein" if mode == "assert" else " nicht leer ist"]
            return ["nicht (", *self.expr(ch[0], mode), ")"]
        if op == "isnull":
            return [*self.expr(ch[0]), " muss leer sein" if mode == "assert" else " leer ist"]
        if op in COMPARISONS and len(ch) == 2:
            left, right = self.expr(ch[0]), self.expr(ch[1])
            tmpl = COMPARISONS[op][0 if mode == "assert" else 1]
            before, after = tmpl.split("{R}")
            return [*left, " " + before, *right, after] if mode != "value" else [*left, f" {op} ", *right]
        if op in ("where", "filter") and len(ch) == 2:
            return [*self.expr(ch[0], mode, aggregated), " (soweit ", *self.expr(ch[1], "cond"), ")"]
        if op == "sub" and len(ch) == 2:
            return [*self.expr(ch[0], mode, aggregated), " (mit ", *self.expr(ch[1], "value"), ")"]
        if op == "time_shift" and ch:
            # time_shift(operand, period indicator, shift number, dimension) -> value of an earlier period
            unit = {"A": ("Jahr", "Jahre"), "S": ("Halbjahr", "Halbjahre"), "Q": ("Quartal", "Quartale"),
                    "M": ("Monat", "Monate")}.get((ch[1].scalar or "").strip() if len(ch) > 1 else "", ("Periode", "Perioden"))
            try:
                n_shift = int((ch[2].scalar or "1").strip()) if len(ch) > 2 else 1
            except ValueError:
                n_shift = 1
            when = f"{abs(n_shift)} {unit[0] if abs(n_shift) == 1 else unit[1]} {'zuvor' if n_shift > 0 else 'später'}"
            return [*self.expr(ch[0], mode, aggregated), f" (Wert von vor {when.replace(' zuvor', '')})" if n_shift > 0 else f" (Wert {when})"]
        if op in AGGREGATES and ch:
            return [AGGREGATES[op] + " ", *self.expr(ch[0], "value", aggregated=True)]
        if op in ARITH and len(ch) == 2:
            parts = []
            for i, c in enumerate(ch):
                seg = self.expr(c, "value", aggregated)
                if op in ("*", "/", "-") and c.op in ("+", "-") and not (op == "-" and i == 0):
                    seg = ["(", *seg, ")"]
                parts.append(seg)
            return self.join(parts, ARITH[op])
        if op in ("+", "-") and len(ch) == 1:  # unary
            return (["−"] if op == "-" else []) + self.expr(ch[0], "value", aggregated)
        if op == "abs" and ch:
            return ["|", *self.expr(ch[0]), "|"]
        if op in ("min", "max") and ch:
            return ["Minimum(" if op == "min" else "Maximum(", *self.join([self.expr(c) for c in ch], ", "), ")"]
        self.complete = False
        return [f"[{op}]"]


def render(root: Node | None) -> Rendered:
    if root is None:
        return Rendered(["…"], [], False)
    r = _Renderer()
    while root.op == "()" and len(root.children) == 1:  # "(a >= b)" at the top level
        root = root.children[0]
    segs = r.expr(root, "assert")
    if root.op not in COMPARISONS and root.op not in ("if-then-else", "and", "or", "isnull", "not", "xor"):
        r.complete = False

    if r.iterations:
        prefix = []
        for axis, members in r.iterations.items():
            one, many = AXIS_DE[axis]
            codes = [c for c, _ in members]
            prefix.append({"t": "iter", "axis": axis, "codes": codes, "labels": [lbl for _, lbl in members]})
            prefix.append(f" ({len(codes)} {many if len(codes) > 1 else one})" if len(codes) > 3 else "")
        segs = ["Für jede ", *[p for p in prefix if p != ""], " gilt: ", *segs]

    notes = []
    fb = {f.strip() for f in r.fallbacks}
    if "0" in fb:
        notes.append("Leere Zellen zählen als 0.")
    if fb & {'""', "''"}:
        notes.append("Leere Textfelder zählen als leerer Text.")
    if r.interval:
        notes.append("Geprüft mit Rundungstoleranz (Intervallarithmetik).")
    for t in sorted(r.tolerances):
        notes.append(f"Absolute Toleranz: {t:g}.")
    return Rendered(_merge_text(segs) + ["."], notes, r.complete)


def _merge_text(segs: list) -> list:
    out: list = []
    for s in segs:
        if isinstance(s, str) and out and isinstance(out[-1], str):
            out[-1] += s
        elif s != "":
            out.append(s)
    return out

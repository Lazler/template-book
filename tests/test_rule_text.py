import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
from rule_text import Node, Ref, build_tree, render  # noqa: E402


def cell(table, row, col, label=None):
    return Ref("variable", table=table, row=row, col=col, row_label=label)


def text(segs):
    out = ""
    for s in segs:
        if isinstance(s, str):
            out += s
        elif s["t"] == "ref":
            out += "<" + "/".join(x for x in (s["row"], s["col"]) if x) + ">"
        elif s["t"] == "iter":
            out += f"{s['axis']}[{','.join(s['codes'])}]"
        elif s["t"] in ("item", "dim"):
            out += f"[{s['label']}]"
        else:
            out += s["v"]
    return out


class RuleTextTest(unittest.TestCase):
    def test_sum_of_rows(self):
        # {r0010} = {r0020} + {r0030}
        nodes = [
            Node(1, None, "=", 0, False),
            Node(2, 1, None, 1, True, fallback="0", interval=True, refs=[cell("F_01.01", "0010", "0010", "Total")]),
            Node(3, 1, "+", 2, False),
            Node(4, 3, None, 1, True, refs=[cell("F_01.01", "0020", "0010")]),
            Node(5, 3, None, 2, True, refs=[cell("F_01.01", "0030", "0010")]),
        ]
        r = render(build_tree(nodes))
        self.assertTrue(r.complete)
        self.assertEqual(text(r.segments), "<0010/0010> muss gleich <0020/0010> + <0030/0010> sein.")
        self.assertIn("Leere Zellen zählen als 0.", r.notes)
        self.assertEqual(r.segments[0]["label"], "Total")

    def test_rule_repeated_per_row(self):
        # {(r0010, r0020), c0010} >= 0  -> "for each row"
        nodes = [
            Node(1, None, ">=", 0, False),
            Node(2, 1, None, 1, True, refs=[cell("F_01.01", "0020", "0010"), cell("F_01.01", "0010", "0010")]),
            Node(3, 1, None, 2, True, scalar="0"),
        ]
        r = render(build_tree(nodes))
        self.assertEqual(text(r.segments), "Für jede row[0010,0020] gilt: <0010> darf nicht kleiner sein als 0.")

    def test_if_then_with_item_and_aggregate(self):
        nodes = [
            Node(1, None, "if-then-else", 0, False),
            Node(2, 1, "=", 1, False),
            Node(3, 2, None, 1, True, refs=[cell("F_00.01", "0010", "0010")]),
            Node(4, 2, None, 2, True, refs=[Ref("item", item_code="eba_qAS:qx2004", item_label="IFRS")]),
            Node(5, 1, ">", 2, False),
            Node(6, 5, "sum", 1, False),
            Node(7, 6, None, 1, True, refs=[cell("F_14.00", "0140", c) for c in ("0010", "0020")]),
            Node(8, 5, None, 2, True, scalar="0"),
        ]
        r = render(build_tree(nodes))
        self.assertEqual(text(r.segments),
                         "Wenn <0010/0010> gleich [IFRS] ist, dann gilt: "
                         "Summe aus <0140/0010> und <0140/0020> muss größer sein als 0.")

    def test_where_filter_on_dimension(self):
        # isnull({tC_07.00.a, r0190, c0010} [where qEBB in {[eba_qEC:qx16]}])
        nodes = [
            Node(1, None, "isnull", 0, False),
            Node(2, 1, "where", 1, False),
            Node(3, 2, None, 1, True, refs=[cell("C_07.00.a", "0190", "0010")]),
            Node(4, 2, "in", 2, False),
            Node(5, 4, None, 1, True, refs=[Ref("property", item_code="qEBB", item_label="Exposure class")]),
            Node(6, 4, None, 2, True, refs=[Ref("item", item_code="eba_qEC:qx16", item_label="Central governments")]),
        ]
        r = render(build_tree(nodes))
        self.assertTrue(r.complete)
        self.assertEqual(text(r.segments),
                         "<0190/0010> (soweit [Exposure class] einer der Werte [Central governments] ist) muss leer sein.")

    def test_time_shift_previous_quarter(self):
        nodes = [
            Node(1, None, "=", 0, False),
            Node(2, 1, None, 1, True, refs=[cell("F_46.00", "0010", "0010")]),
            Node(3, 1, "time_shift", 2, False),
            Node(4, 3, None, 1, True, refs=[cell("F_46.00", "0210", "0010")]),
            Node(5, 3, None, 2, True, scalar="Q"),
            Node(6, 3, None, 3, True, scalar="1"),
        ]
        self.assertEqual(text(render(build_tree(nodes)).segments),
                         "<0010/0010> muss gleich <0210/0010> (Wert von vor 1 Quartal) sein.")

    def test_not_isnull_reads_naturally(self):
        # if not(isnull(c040)) then not(isnull(c021))
        nodes = [
            Node(1, None, "if-then-else", 0, False),
            Node(2, 1, "not", 1, False),
            Node(3, 2, "()", 1, False),
            Node(4, 3, "isnull", 1, False),
            Node(5, 4, None, 1, True, refs=[cell("C_27.00", None, "040")]),
            Node(6, 1, "not", 2, False),
            Node(7, 6, "isnull", 1, False),
            Node(8, 7, None, 1, True, refs=[cell("C_27.00", None, "021")]),
        ]
        self.assertEqual(text(render(build_tree(nodes)).segments),
                         "Wenn <040> nicht leer ist, dann gilt: <021> darf nicht leer sein.")

    def test_english(self):
        sum_rule = [
            Node(1, None, "=", 0, False),
            Node(2, 1, None, 1, True, fallback="0", refs=[cell("F_01.01", "0010", "0010")]),
            Node(3, 1, "sum", 2, False),
            Node(4, 3, None, 1, True, refs=[cell("F_01.01", r, "0010") for r in ("0020", "0030")]),
        ]
        r = render(build_tree(sum_rule), "en")
        self.assertEqual(text(r.segments), "<0010/0010> must equal the sum of <0020/0010> and <0030/0010>.")
        self.assertEqual(r.notes, ["Empty cells count as 0."])
        cond = [
            Node(1, None, "if-then-else", 0, False),
            Node(2, 1, "not", 1, False),
            Node(3, 2, "isnull", 1, False),
            Node(4, 3, None, 1, True, refs=[cell("C_27.00", None, "040")]),
            Node(5, 1, ">=", 2, False),
            Node(6, 5, None, 1, True, refs=[cell("C_27.00", "0010", "021"), cell("C_27.00", "0020", "021")]),
            Node(7, 5, None, 2, True, scalar="0"),
        ]
        self.assertEqual(text(render(build_tree(cond), "en").segments),
                         "For each row[0010,0020]: If <040> is not empty, then <021> must not be less than 0.")

    def test_sentence_case(self):
        nodes = [
            Node(1, None, "=", 0, False),
            Node(2, 1, "sum", 1, False),
            Node(3, 2, None, 1, True, refs=[cell("F_01.01", r, "0010") for r in ("0020", "0030")]),
            Node(4, 1, None, 2, True, refs=[cell("F_01.01", "0010", "0010")]),
        ]
        self.assertTrue(text(render(build_tree(nodes), "en").segments).startswith("The sum of"))

    def test_unknown_operator_marks_incomplete(self):
        nodes = [Node(1, None, "get", 0, False), Node(2, 1, None, 1, True, refs=[cell("X_01", "0010", "0010")])]
        self.assertFalse(render(build_tree(nodes)).complete)


if __name__ == "__main__":
    unittest.main()

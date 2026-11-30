import { href } from "./data";
import { h } from "./dom";
import type { Axis, RefSeg, Rule, Segment } from "./types";

export const AXIS_PREFIX: Record<Axis, string> = { row: "r", col: "c", sheet: "s" };
const AXIS_DE: Record<Axis, [string, string]> = { row: ["Zeile", "Zeilen"], col: ["Spalte", "Spalten"], sheet: ["Blatt", "Blätter"] };

const SOURCE_DE: Record<string, string> = {
  user_defined: "Rechenregel",
  hierarchy: "Hierarchie",
  sign: "Vorzeichen",
  existence: "Existenz",
};

export function refCode(r: { table: string; row: string | null; col: string | null; sheet: string | null }): string {
  const parts = [r.table.replace("_", " ")];
  if (r.row) parts.push("r" + r.row);
  if (r.col) parts.push("c" + r.col);
  if (r.sheet) parts.push("s" + r.sheet);
  return parts.join(", ");
}

/** Cells of `table` a rule touches, as "<row>|<col>|<sheet>" keys (rows/cols may be "*"). */
export function ruleCells(rule: Rule, table: string): string[] {
  const iter: Partial<Record<Axis, string[]>> = {};
  for (const s of rule.text) if (typeof s !== "string" && s.t === "iter") iter[s.axis] = s.codes;
  const keys: string[] = [];
  for (const s of rule.text) {
    if (typeof s === "string" || s.t !== "ref" || s.table !== table) continue;
    const pick = (a: Axis): (string | null)[] => {
      const fixed = s[a];
      if (fixed) return [fixed];
      const codes = s.codes?.[a] ?? (s.vary?.includes(a) ? iter[a] : undefined);
      return codes ?? [null];
    };
    for (const r of pick("row")) for (const c of pick("col")) for (const z of pick("sheet")) keys.push(`${r ?? "*"}|${c ?? "*"}|${z ?? ""}`);
  }
  return keys;
}

export interface RuleHandlers {
  release: string;
  currentTable: string;
  onRef: (ref: RefSeg) => void;
  onHover: (rule: Rule | null) => void;
}

function renderSegment(s: Segment, hd: RuleHandlers): Node {
  if (typeof s === "string") return document.createTextNode(s);
  switch (s.t) {
    case "ref": {
      const local = s.table === hd.currentTable;
      let code = refCode(s);
      if (s.count) code += ` (${s.count} Zellen)`;
      const varying = (s.vary ?? []).filter((a) => !s[a]);
      const label = s.label || (varying.length ? `jeweilige ${varying.map((a) => AXIS_DE[a][0]).join("/")}` : "");
      return h("button", { class: `chip ref${local ? " local" : ""}`, type: "button", title: `${code}${label ? " – " + label : ""}`, onclick: () => hd.onRef(s) },
        label ? h("span", { class: "chip-label" }, label) : null,
        h("span", { class: "chip-code" }, code));
    }
    case "item":
      return h("span", { class: "chip item", title: s.code ?? "" }, h("span", { class: "chip-label" }, s.label ?? s.code ?? "?"), s.code ? h("span", { class: "chip-code" }, s.code) : null);
    case "dim":
      return h("a", { class: "chip dim", href: href({ release: hd.release, page: "dim", id: s.code ?? "" }), title: "Dimension" },
        h("span", { class: "chip-label" }, s.label ?? s.code ?? "?"), s.code ? h("span", { class: "chip-code" }, s.code) : null);
    case "val":
      return h("span", { class: "chip val" }, s.v);
    case "iter": {
      // the build already appends "(n Zeilen)" for long lists
      const shown = s.codes.slice(0, 6).map((c) => AXIS_PREFIX[s.axis] + c).join(", ");
      const title = s.codes.map((c, i) => `${AXIS_PREFIX[s.axis]}${c}  ${s.labels[i] ?? ""}`).join("\n");
      return h("span", { class: "iter", title }, `${AXIS_DE[s.axis][0]} ${shown}${s.codes.length > 6 ? ", …" : ""}`);
    }
  }
}

export function severityBadge(rule: Rule): HTMLElement {
  if (!rule.active) return h("span", { class: "badge inactive", title: "In keinem Modul dieses Releases aktiv" }, "inaktiv");
  if (rule.severity === "error") return h("span", { class: "badge error" }, "Fehler");
  return h("span", { class: "badge warning" }, "Warnung");
}

export function renderRule(rule: Rule, hd: RuleHandlers): HTMLElement {
  const modules = rule.scopes.map((s) => `${s.module} ${s.version}: ${s.severity ?? "–"}${s.from ? ` (ab ${s.from})` : ""}`);
  return h("article", { class: "rule", onmouseenter: () => hd.onHover(rule), onmouseleave: () => hd.onHover(null) },
    h("header", {},
      severityBadge(rule),
      h("strong", { class: "rule-code" }, rule.code),
      rule.aliases.length ? h("span", { class: "muted", title: "Gleiche Formel unter weiterem Code" }, `= ${rule.aliases.join(", ")}`) : null,
      h("span", { class: "rule-kind" }, rule.type === "precondition" ? "Vorbedingung" : (SOURCE_DE[rule.source] ?? rule.source)),
    ),
    rule.precondition?.text ? h("p", { class: "precondition" }, rule.precondition.text) : null,
    h("p", { class: "rule-text" }, rule.complete ? rule.text.map((s) => renderSegment(s, hd)) : h("em", {}, "Für diese Regel gibt es noch keinen Klartext – siehe DPM-XL.")),
    rule.description ? h("p", { class: "rule-desc" }, h("span", { class: "muted" }, "EBA-Beschreibung: "), rule.description) : null,
    rule.notes.length ? h("ul", { class: "notes" }, rule.notes.map((n) => h("li", {}, n))) : null,
    rule.error ? h("p", { class: "muted" }, "Fehlermeldung: ", rule.error) : null,
    h("details", {},
      h("summary", {}, "DPM-XL und Module"),
      h("pre", { class: "expr" }, rule.expression),
      rule.precondition && !rule.precondition.text ? h("pre", { class: "expr" }, `Vorbedingung ${rule.precondition.code}: ${rule.precondition.expression}`) : null,
      modules.length ? h("ul", { class: "modules" }, modules.map((m) => h("li", {}, m))) : h("p", { class: "muted" }, "Keinem Modul zugeordnet."),
    ),
  );
}

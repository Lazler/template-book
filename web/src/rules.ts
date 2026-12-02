import { href } from "./data";
import { h } from "./dom";
import { lang, num, t } from "./i18n";
import { noteWidget } from "./notes";
import type { Axis, RefSeg, Rule, Segment } from "./types";

export const AXIS_PREFIX: Record<Axis, string> = { row: "r", col: "c", sheet: "s" };
const axisWord = (a: Axis) => t(a === "row" ? "axis.row" : a === "col" ? "axis.col" : "axis.sheet");
const PAGE = 25;

export function refCode(r: { table: string; row: string | null; col: string | null; sheet: string | null }): string {
  const parts = [r.table.replace("_", " ")];
  if (r.row) parts.push("r" + r.row);
  if (r.col) parts.push("c" + r.col);
  if (r.sheet) parts.push("s" + r.sheet);
  return parts.join(", ");
}

export function ruleKind(r: Rule): string {
  if (r.type === "precondition") return t("r.kind.precondition");
  const k = `r.kind.${r.source}` as Parameters<typeof t>[0];
  const s = t(k);
  return s === k ? r.source : s;
}

/** Text segments, notes and precondition in the UI language.
 *  Older data (e.g. a cached file from before the bilingual build) has plain arrays/strings: use them as they are. */
const pick = <T,>(v: Record<string, T> | T | null | undefined): T | undefined =>
  v === null || v === undefined ? undefined : Array.isArray(v) || typeof v === "string" ? (v as T) : ((v as Record<string, T>)[lang()] ?? (v as Record<string, T>).de);
export const ruleText = (r: Rule): Segment[] => pick<Segment[]>(r.text) ?? [];
export const ruleNotes = (r: Rule): string[] => pick<string[]>(r.notes) ?? [];
export const rulePre = (r: Rule): string | null => pick<string>(r.precondition?.text) ?? null;

/** Templates a rule refers to. */
export function ruleTables(rule: Rule): Set<string> {
  return new Set(ruleText(rule).filter((s): s is RefSeg => typeof s !== "string" && s.t === "ref").map((s) => s.table));
}

/** Cells of `table` a rule touches, as "<row>|<col>|<sheet>" keys (rows/cols may be "*"). */
export function ruleCells(rule: Rule, table: string): string[] {
  const segs = ruleText(rule);
  const iter: Partial<Record<Axis, string[]>> = {};
  for (const s of segs) if (typeof s !== "string" && s.t === "iter") iter[s.axis] = s.codes;
  const keys: string[] = [];
  for (const s of segs) {
    if (typeof s === "string" || s.t !== "ref" || s.table !== table) continue;
    const pick = (a: Axis): (string | null)[] => {
      const fixed = s[a];
      if (fixed) return [fixed];
      return s.codes?.[a] ?? (s.vary?.includes(a) ? iter[a] : undefined) ?? [null];
    };
    for (const r of pick("row")) for (const c of pick("col")) for (const z of pick("sheet")) keys.push(`${r ?? "*"}|${c ?? "*"}|${z ?? ""}`);
  }
  return keys;
}

/** One-line plain text of a rule, for the compact list. */
export function rulePlain(rule: Rule): string {
  return ruleText(rule).map((s) => {
    if (typeof s === "string") return s;
    switch (s.t) {
      case "ref": return s.label || refCode(s);
      case "item": case "dim": return s.label ?? s.code ?? "";
      case "val": return s.v;
      case "iter": return `${axisWord(s.axis)} ${s.codes.slice(0, 3).map((c) => AXIS_PREFIX[s.axis] + c).join(", ")}${s.codes.length > 3 ? " …" : ""}`;
    }
  }).join("").replace(/\s+/g, " ").trim();
}

export interface RuleHandlers {
  release: string;
  currentTable: string;
  pinned: string | undefined;
  onRef: (ref: RefSeg) => void;
  onHover: (rule: Rule | null) => void;
  onPin: (rule: Rule) => void;
  onCopyLink: (rule: Rule) => void;
}

function segment(s: Segment, hd: RuleHandlers): Node {
  if (typeof s === "string") return document.createTextNode(s);
  switch (s.t) {
    case "ref": {
      let code = refCode(s);
      if (s.count) code += ` · ${t("r.cells", { n: s.count })}`;
      const varying = (s.vary ?? []).filter((a) => !s[a]);
      const label = s.label || (varying.length ? t("r.each", { a: varying.map(axisWord).join("/") }) : "");
      return h("button", { type: "button", class: `chip${s.table === hd.currentTable ? " local" : ""}`, title: `${code}${label ? " – " + label : ""}`, onclick: () => hd.onRef(s) },
        label || code, label ? h("span", { class: "cc" }, code) : null);
    }
    case "item":
      return h("span", { class: "chip", title: s.code ?? "" }, s.label ?? s.code ?? "?", s.code ? h("span", { class: "cc" }, s.code) : null);
    case "dim":
      return h("a", { class: "chip", href: href({ release: hd.release, page: "dim", id: s.code ?? "" }), title: t("r.opendim") },
        s.label ?? s.code ?? "?", s.code ? h("span", { class: "cc" }, s.code) : null);
    case "val":
      return h("span", { class: "chip val" }, s.v);
    case "iter": {
      const shown = s.codes.slice(0, 6).map((c) => AXIS_PREFIX[s.axis] + c).join(", ");
      const title = s.codes.map((c, i) => `${AXIS_PREFIX[s.axis]}${c}  ${s.labels[i] ?? ""}`).join("\n");
      return h("span", { class: "iter", title }, `${axisWord(s.axis)} ${shown}${s.codes.length > 6 ? ", …" : ""}`);
    }
  }
}

export function sevClass(rule: Rule): string {
  return !rule.active ? "inactive" : rule.severity === "error" ? "error" : "warning";
}
export function severityBadge(rule: Rule): HTMLElement {
  if (!rule.active) return h("span", { class: "badge inactive", title: t("r.inactive.tip") }, t("r.inactive"));
  return rule.severity === "error" ? h("span", { class: "badge error" }, t("r.error")) : h("span", { class: "badge warning" }, t("r.warning"));
}

function ruleDetail(rule: Rule, hd: RuleHandlers): HTMLElement {
  const modules = rule.scopes.map((s) => `${s.module} ${s.version}: ${s.severity ?? "–"}${s.from ? ` (${t("t.from", { d: s.from })})` : ""}`);
  const pinned = hd.pinned === rule.code;
  const pre = rulePre(rule);
  const notes = ruleNotes(rule);
  return h("div", { class: "rule-detail" },
    h("p", {}, severityBadge(rule), " ", h("span", { class: "muted" }, ruleKind(rule)),
      rule.aliases.length ? h("span", { class: "muted", title: t("r.alias.tip") }, t("r.also", { c: rule.aliases.join(", ") })) : null),
    pre ? h("p", { class: "precondition" }, pre) : null,
    h("p", { class: "rule-text" }, rule.complete ? ruleText(rule).map((s) => segment(s, hd)) : h("em", {}, t("r.notext"))),
    notes.length ? h("ul", { class: "notes" }, notes.map((n) => h("li", {}, n))) : null,
    rule.description ? h("p", { class: "hint" }, t("r.desc"), rule.description) : null,
    rule.error ? h("p", { class: "hint" }, t("r.err"), rule.error) : null,
    h("div", { class: "rule-actions" },
      h("button", { type: "button", class: `btn small${pinned ? " on" : ""}`, "aria-pressed": String(pinned), onclick: () => hd.onPin(rule), title: t("r.pin.tip") },
        pinned ? t("r.unpin") : t("r.pin"), h("kbd", {}, "m")),
      h("button", { type: "button", class: "btn small", onclick: () => hd.onCopyLink(rule) }, t("r.copylink")),
    ),
    noteWidget("rule", rule.code, hd.release, rulePlain(rule).slice(0, 140)),
    h("details", {},
      h("summary", {}, t("r.xl")),
      h("pre", { class: "expr" }, rule.expression),
      rule.precondition && !pre ? h("pre", { class: "expr" }, t("r.pre", { c: rule.precondition.code, e: rule.precondition.expression })) : null,
      modules.length ? h("ul", { class: "notes" }, modules.map((m) => h("li", {}, m))) : h("p", { class: "hint" }, t("r.nomodule"))),
  );
}

// ---------------------------------------------------------------- compact, filterable list

type Sev = "all" | "error" | "warning";
type Scope = "all" | "local" | "cross";
const state = { sev: "all" as Sev, scope: "all" as Scope, inactive: false, open: new Set<string>(), shown: PAGE };

export function resetRuleListPaging(): void { state.shown = PAGE; }

/** Keyboard support: currently focused rule index in the visible list. */
let kbIndex = -1;
let visible: Rule[] = [];
let rerender: (() => void) | null = null;

export function ruleListKey(key: "next" | "prev" | "toggle" | "pin", hd: RuleHandlers): boolean {
  if (!visible.length || !rerender) return false;
  if (key === "next") kbIndex = Math.min(visible.length - 1, kbIndex + 1);
  else if (key === "prev") kbIndex = Math.max(0, kbIndex - 1);
  else if (kbIndex < 0) kbIndex = 0;
  const rule = visible[kbIndex];
  if (key === "toggle") { if (state.open.has(rule.code)) state.open.delete(rule.code); else state.open.add(rule.code); }
  if (key === "pin") { hd.onPin(rule); return true; }
  rerender();
  document.querySelector(`[data-rule="${CSS.escape(rule.code)}"]`)?.scrollIntoView({ block: "nearest" });
  hd.onHover(rule);
  return true;
}

export function ruleList(rules: Rule[], hd: RuleHandlers): HTMLElement {
  const host = h("div", { class: "rule-list" });
  const scopeOf = (r: Rule) => { const ts = ruleTables(r); return ts.size === 1 && ts.has(hd.currentTable) ? "local" : "cross"; };
  const count = (f: (r: Rule) => boolean) => rules.filter(f).length;

  const render = () => {
    const base = rules.filter((r) => state.inactive || r.active);
    visible = base.filter((r) => (state.sev === "all" || (r.active && (r.severity ?? "warning") === state.sev)) && (state.scope === "all" || scopeOf(r) === state.scope))
      .sort((a, b) => Number(b.code === hd.pinned) - Number(a.code === hd.pinned) || Number(b.active) - Number(a.active)
        || (a.severity === "error" ? 0 : 1) - (b.severity === "error" ? 0 : 1) || a.code.localeCompare(b.code));
    if (kbIndex >= visible.length) kbIndex = visible.length - 1;
    const seg = <T extends string>(cur: T, opts: [T, string][], set: (v: T) => void, label: string) =>
      h("div", { class: "seg", role: "group", "aria-label": label }, opts.map(([v, text]) =>
        h("button", { type: "button", "aria-pressed": String(cur === v), onclick: () => { set(v); state.shown = PAGE; render(); } }, text)));
    const inactiveN = count((r) => !r.active);
    host.replaceChildren(
      h("div", { class: "rule-filters" },
        seg(state.sev, [["all", t("r.all")], ["error", t("r.errors", { n: count((r) => r.active && r.severity === "error") })], ["warning", t("r.warnings", { n: count((r) => r.active && r.severity !== "error") })]], (v) => { state.sev = v; }, t("r.sev")),
        seg(state.scope, [["all", t("r.all")], ["local", t("r.local")], ["cross", t("r.cross")]], (v) => { state.scope = v; }, t("r.scope")),
        inactiveN ? h("label", { class: "check" }, h("input", { type: "checkbox", checked: state.inactive, onchange: (e: Event) => { state.inactive = (e.target as HTMLInputElement).checked; render(); } }), t("r.showinactive", { n: inactiveN })) : null,
      ),
      visible.length ? h("ul", { class: "rules" }, visible.slice(0, state.shown).map((r, i) => {
        const open = state.open.has(r.code);
        return h("li", { class: `${r.code === hd.pinned ? "pinned" : ""}${i === kbIndex ? " kb" : ""}`, "data-rule": r.code,
          onmouseenter: () => hd.onHover(r), onmouseleave: () => hd.onHover(null) },
          h("button", { type: "button", class: "rule-sum", "aria-expanded": String(open), onclick: () => { kbIndex = i; if (open) state.open.delete(r.code); else state.open.add(r.code); render(); } },
            h("span", { class: `sev ${sevClass(r)}`, title: !r.active ? t("r.inactive") : r.severity === "error" ? t("r.error") : t("r.warning") }),
            h("span", {}, h("span", { class: "code" }, r.code), r.aliases.length ? h("span", { class: "kind" }, ` +${r.aliases.length}`) : null),
            h("span", { class: "kind" }, ruleKind(r)),
            open ? null : h("span", { class: "preview" }, rulePlain(r))),
          open ? ruleDetail(r, hd) : null);
      })) : h("p", { class: "hint" }, t("r.none")),
      visible.length > state.shown ? h("button", { type: "button", class: "btn small more", onclick: () => { state.shown += PAGE * 2; render(); } }, t("r.more", { n: num(visible.length - state.shown) })) : "",
    );
  };
  rerender = render;
  render();
  return host;
}

export function openRule(code: string): void { state.open.add(code); }

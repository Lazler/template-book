import { decodeDpShard, decodeTemplate } from "./compact";
import { lang, LANGS, setLang, type Lang } from "./i18n";
import type { ChangesSummary, Descriptions, DpShard, Hierarchy, ReleaseIndex, RuleIndexEntry, Template, TemplateChanges } from "./types";

// ---------------------------------------------------------------- fetching

const cache = new Map<string, Promise<unknown>>();

export function getJSON<T>(path: string, transform?: (d: Record<string, unknown>) => T): Promise<T> {
  if (!cache.has(path)) {
    const p = fetch(`data/${path}`).then((r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
      return r.json();
    }).then((d) => (transform ? transform(d) : d));
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path) as Promise<T>;
}

export const loadIndex = (rel: string) => getJSON<ReleaseIndex>(`${rel}/index.json`);
export const loadTemplate = (rel: string, code: string) => getJSON<Template>(`${rel}/templates/${code}.json`, decodeTemplate);
export const loadDescriptions = (rel: string) => getJSON<Descriptions>(`${rel}/dictionary/descriptions.json`);
export const loadRuleIndex = (rel: string) => getJSON<RuleIndexEntry[]>(`${rel}/rules.json`);
export const loadDpShard = (rel: string, v: number) => getJSON<DpShard>(`${rel}/dp/${String(v % 100).padStart(2, "0")}.json`, decodeDpShard);
export const loadHierarchies = (rel: string, domain: string) => getJSON<Hierarchy[]>(`${rel}/dictionary/hier/${domain}.json`);
export const loadChanges = (rel: string, from: string) => getJSON<ChangesSummary>(`${rel}/changes/${from}.json`);
export const loadTemplateChanges = (rel: string, from: string, code: string) => getJSON<TemplateChanges>(`${rel}/changes/${from}/${code}.json`);

// ---------------------------------------------------------------- routing
//   #/<rel>                         overview
//   #/<rel>/modell                  data model explainer
//   #/<rel>/dimensionen | metriken  dictionary lists
//   #/<rel>/dim/<code> | metrik/<code>
//   #/<rel>/<TEMPLATE>[/r<row>/c<col>][/s<sheet>][/h<axis><code>]
//   (open rows: r*)

export type Page = "home" | "model" | "dims" | "dim" | "metrics" | "metric" | "template" | "rules" | "changes" | "dp" | "search" | "notes" | "desk";

export interface Route {
  release?: string;
  page: Page;
  id?: string;
  row?: string;
  col?: string;
  sheet?: string;
  /** selected header: axis letter (r|c|s) + code */
  hdr?: string;
  /** query: highlighted ("pinned") rule on a template page */
  rule?: string;
  /** query: overview filters */
  fw?: string;
  mod?: string;
  /** query: compare with this earlier release (template and changes pages) */
  vs?: string;
  /** query: template filter on the rules page */
  tpl?: string;
}

export interface ReleaseInfo { code: string; date: string; status: string; from: string | null; compare?: string[] }
export const loadReleases = () => getJSON<{ current: string; releases: ReleaseInfo[] }>("releases.json");

// path words are language-neutral; the older German ones are still understood
const KEYWORDS: Record<string, Page> = {
  model: "model", dimensions: "dims", dim: "dim", metrics: "metrics", metric: "metric", rules: "rules", changes: "changes", dp: "dp", search: "search", notes: "notes", desk: "desk",
  modell: "model", dimensionen: "dims", metriken: "metrics", metrik: "metric",
};

/** Parses "#/<lang>/<release>/…"; a missing language keeps the current one. */
export function parseRoute(hash: string): Route & { lang?: Lang } {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  let parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  let l: Lang | undefined;
  if (LANGS.includes(parts[0] as Lang)) { l = parts[0] as Lang; parts = parts.slice(1); }
  const q = new URLSearchParams(query);
  const r: Route & { lang?: Lang } = {
    lang: l, release: parts[0], page: "home",
    rule: (q.get("rule") ?? q.get("regel")) ?? undefined, fw: (q.get("framework") ?? q.get("rahmenwerk")) ?? undefined,
    mod: (q.get("module") ?? q.get("modul")) ?? undefined, vs: q.get("vs") ?? undefined, tpl: q.get("template") ?? undefined,
  };
  const second = parts[1];
  if (!second) return r;
  if (second in KEYWORDS) {
    r.page = KEYWORDS[second];
    r.id = parts[2];
    return r;
  }
  r.page = "template";
  r.id = second;
  for (const p of parts.slice(2)) {
    if (p.startsWith("h")) r.hdr = p.slice(1);
    else if (p.startsWith("r")) r.row = p.slice(1) === "*" ? "" : p.slice(1);
    else if (p.startsWith("c")) r.col = p.slice(1);
    else if (p.startsWith("s")) r.sheet = p.slice(1);
  }
  return r;
}

export function href(r: Route, l: Lang = lang()): string {
  const parts: string[] = [l, r.release ?? ""];
  switch (r.page) {
    case "home": break;
    case "model": parts.push("model"); break;
    case "dims": parts.push("dimensions"); break;
    case "metrics": parts.push("metrics"); break;
    case "dim": parts.push("dim", r.id ?? ""); break;
    case "metric": parts.push("metric", r.id ?? ""); break;
    case "rules": parts.push("rules"); if (r.id) parts.push(r.id); break;
    case "changes": parts.push("changes"); break;
    case "dp": parts.push("dp", r.id ?? ""); break;
    case "search": parts.push("search", r.id ?? ""); break;
    case "notes": parts.push("notes"); break;
    case "desk": parts.push("desk"); break;
    case "template":
      parts.push(r.id ?? "");
      if (r.row !== undefined && r.col !== undefined) parts.push("r" + (r.row === "" ? "*" : r.row), "c" + r.col);
      if (r.sheet) parts.push("s" + r.sheet);
      if (r.hdr) parts.push("h" + r.hdr);
      break;
  }
  const q = new URLSearchParams();
  if (r.page === "template" && r.rule) q.set("rule", r.rule);
  if (r.page === "home" && r.fw) q.set("framework", r.fw);
  if (r.page === "home" && r.mod) q.set("module", r.mod);
  if ((r.page === "template" || r.page === "changes") && r.vs) q.set("vs", r.vs);
  if (r.page === "rules" && r.tpl) q.set("template", r.tpl);
  const qs = q.toString();
  return "#/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}

/** Link to a cell given as "<row>|<col>|<sheet>". */
export function cellHref(release: string, table: string, key: string): string {
  const [row, col, sheet] = key.split("|");
  return href({ release, page: "template", id: table, row, col, sheet: sheet || undefined });
}

export const tcode = (code: string) => code.replace("_", " ");

export { setLang };

import type { Descriptions, ReleaseIndex, Template } from "./types";

// ---------------------------------------------------------------- fetching

const cache = new Map<string, Promise<unknown>>();

export function getJSON<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    const p = fetch(`data/${path}`).then((r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path) as Promise<T>;
}

export const loadIndex = (rel: string) => getJSON<ReleaseIndex>(`${rel}/index.json`);
export const loadTemplate = (rel: string, code: string) => getJSON<Template>(`${rel}/templates/${code}.json`);
export const loadDescriptions = (rel: string) => getJSON<Descriptions>(`${rel}/dictionary/descriptions.json`);

// ---------------------------------------------------------------- routing
//   #/<rel>                         overview
//   #/<rel>/modell                  data model explainer
//   #/<rel>/dimensionen | metriken  dictionary lists
//   #/<rel>/dim/<code> | metrik/<code>
//   #/<rel>/<TEMPLATE>[/r<row>/c<col>][/s<sheet>][/h<axis><code>]
//   (open rows: r*)

export type Page = "home" | "model" | "dims" | "dim" | "metrics" | "metric" | "template";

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
}

export interface ReleaseInfo { code: string; date: string; status: string; from: string | null }
export const loadReleases = () => getJSON<{ current: string; releases: ReleaseInfo[] }>("releases.json");

const KEYWORDS: Record<string, Page> = { modell: "model", dimensionen: "dims", dim: "dim", metriken: "metrics", metrik: "metric" };

export function parseRoute(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const q = new URLSearchParams(query);
  const r: Route = { release: parts[0], page: "home", rule: q.get("regel") ?? undefined, fw: q.get("rahmenwerk") ?? undefined, mod: q.get("modul") ?? undefined };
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

export function href(r: Route): string {
  const parts: string[] = [r.release ?? ""];
  switch (r.page) {
    case "home": break;
    case "model": parts.push("modell"); break;
    case "dims": parts.push("dimensionen"); break;
    case "metrics": parts.push("metriken"); break;
    case "dim": parts.push("dim", r.id ?? ""); break;
    case "metric": parts.push("metrik", r.id ?? ""); break;
    case "template":
      parts.push(r.id ?? "");
      if (r.row !== undefined && r.col !== undefined) parts.push("r" + (r.row === "" ? "*" : r.row), "c" + r.col);
      if (r.sheet) parts.push("s" + r.sheet);
      if (r.hdr) parts.push("h" + r.hdr);
      break;
  }
  const q = new URLSearchParams();
  if (r.page === "template" && r.rule) q.set("regel", r.rule);
  if (r.page === "home" && r.fw) q.set("rahmenwerk", r.fw);
  if (r.page === "home" && r.mod) q.set("modul", r.mod);
  const qs = q.toString();
  return "#/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}

/** Link to a cell given as "<row>|<col>|<sheet>". */
export function cellHref(release: string, table: string, key: string): string {
  const [row, col, sheet] = key.split("|");
  return href({ release, page: "template", id: table, row, col, sheet: sheet || undefined });
}

export const tcode = (code: string) => code.replace("_", " ");

export const STATUS_DE: Record<string, string> = { released: "final", validation: "in Abnahme" };

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return d && m ? `${d}.${m}.${y}` : iso;
}

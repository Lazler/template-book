// Restores the readable structure from the compact files (see pipeline/compact.py, "fmt": 2).
import type { DpShard, Segment, Source, Template } from "./types";

const LANGS = ["de", "en"] as const;
const SRC: Source[] = [null, "row", "col", "sheet", "table"];

type Obj = Record<string, unknown>;

function seg(o: Obj, table: string, L: string[]): Segment {
  const lab = (i: unknown) => (i === undefined || i === null ? null : L[i as number]);
  switch (o.t) {
    case "R": {
      const s: Obj = { t: "ref", table: o.T ?? table, row: o.r ?? null, col: o.c ?? null, sheet: o.s ?? null, label: lab(o.l) };
      if ("v" in o) s.vary = o.v;
      if ("n" in o) s.count = o.n;
      if ("k" in o) s.codes = o.k;
      return s as unknown as Segment;
    }
    case "I": case "D":
      return { t: o.t === "I" ? "item" : "dim", code: (o.c as string) ?? null, label: lab(o.l) } as Segment;
    case "V":
      return { t: "val", v: o.v as string };
    case "X":
      return { t: "iter", axis: o.a, codes: o.k, labels: (o.l as unknown[]).map(lab) } as Segment;
  }
  throw new Error(`unknown segment ${String(o.t)}`);
}

function text(x: unknown[], table: string, L: string[]): Record<string, Segment[]> {
  const res: Record<string, Segment[]> = { de: [], en: [] };
  for (const s of x) {
    if (typeof s === "string") for (const lg of LANGS) res[lg].push(s);
    else if (Array.isArray(s)) LANGS.forEach((lg, i) => res[lg].push(...(s[i] as string[])));
    else { const d = seg(s as Obj, table, L); for (const lg of LANGS) res[lg].push(d); }
  }
  return res;
}

export function decodeTemplate(d: Obj): Template {
  if (d.fmt !== 2) return d as unknown as Template;
  const L = d.L as string[];
  const P = (d.P as string[]).map((p) => { const i = p.indexOf("|"); return [p.slice(0, i), p.slice(i + 1)]; });
  const code = d.code as string;
  const cells: Obj = {};
  for (const [key, c] of Object.entries(d.cells as Record<string, Obj>)) {
    const dp = c.dp as number[] | null | undefined;
    cells[key] = {
      void: false, excluded: false, nullable: true, sign: null, rules: [], ...c,
      dp: dp ? { v: dp[0], m: dp[1], mFrom: SRC[dp[2]], d: dp.slice(3).map((x) => [...P[x >> 3], SRC[x & 7]]) } : null,
    };
  }
  const rules = (d.rules as Obj[]).map((r) => {
    if (!("x" in r)) return r;
    const { x, ...rest } = r;
    return { ...rest, text: text(x as unknown[], code, L) };
  });
  const { fmt: _f, L: _l, P: _p, ...t } = d;
  return { ...t, cells, rules } as unknown as Template;
}

export function decodeDpShard(d: Obj): DpShard {
  if (d.fmt !== 2) return d as unknown as DpShard;
  const P = (d.P as string[]).map((p) => { const i = p.indexOf("|"); return [p.slice(0, i), p.slice(i + 1)] as [string, string]; });
  const T = d.T as string[];
  const dps: DpShard["dps"] = {};
  for (const [v, e] of Object.entries(d.dps as Record<string, { m: string | null; d: number[]; c: [number, string][]; r: string[] }>))
    dps[v] = { m: e.m, d: e.d.map((i) => P[i]), cells: e.c.map(([t, k]) => [T[t], k]), rules: e.r };
  // older builds stored the whole metric entry instead of its label
  const dict = d.dict as DpShard["dict"];
  for (const [k, v] of Object.entries(dict.metrics)) if (v && typeof v === "object") dict.metrics[k] = (v as { label: string | null }).label;
  return { dict, dps };
}

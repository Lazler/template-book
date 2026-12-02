// Business-term search over cells: every cell is described by its metric, its members and its
// row/column labels. A cell matches if every search word occurs somewhere in that description,
// so "non-performing loans households" finds cells although no single label contains all three words.
import { getJSON } from "./data";

interface CellsFile { t: string[]; m: string[]; e: string[]; c: [number, string, number, number[]][] }
interface HeaderIndex { h: [string, "r" | "c" | "s", string, string][] }

export interface CellHit {
  template: string;
  key: string;
  row: string;
  col: string;
  rowLabel: string;
  colLabel: string;
  metric: string;
  members: string[];
  /** lower-case text searched */
  text: string;
  dpVariant: boolean;
}

const cache = new Map<string, Promise<CellHit[]>>();

const norm = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/\s+/g, " ");

export function loadCellIndex(rel: string): Promise<CellHit[]> {
  if (!cache.has(rel)) {
    cache.set(rel, Promise.all([getJSON<CellsFile>(`${rel}/cells.json`), getJSON<HeaderIndex>(`${rel}/search.json`)]).then(([f, s]) => {
      const lab = new Map<string, string>();
      for (const [t, ax, code, label] of s.h) lab.set(`${t}|${ax}|${code}`, label);
      return f.c.map(([ti, key, mi, mems]) => {
        const template = f.t[ti];
        const [row, col] = key.split("|");
        const rowLabel = lab.get(`${template}|r|${row}`) ?? "";
        const colLabel = lab.get(`${template}|c|${col}`) ?? "";
        const metric = mi >= 0 ? f.m[mi] : "";
        const members = mems.map((i) => f.e[i]);
        return {
          template, key, row, col, rowLabel, colLabel, metric, members,
          text: norm([metric, ...members, rowLabel, colLabel].join(" | ")),
          dpVariant: template.endsWith(".dp"),
        };
      });
    }));
    cache.get(rel)!.catch(() => cache.delete(rel));
  }
  return cache.get(rel)!;
}

/** Cells whose description contains every term; regular templates first, then the most general (fewest members). */
export function searchCells(cells: CellHit[], query: string): CellHit[] {
  const terms = norm(query).split(" ").filter((x) => x.length > 1);
  if (!terms.length) return [];
  const hits = cells.filter((c) => terms.every((term) => c.text.includes(term)));
  return hits.sort((a, b) => Number(a.dpVariant) - Number(b.dpVariant) || a.members.length - b.members.length
    || a.template.localeCompare(b.template) || a.key.localeCompare(b.key));
}

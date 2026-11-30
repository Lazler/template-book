// Shapes of the JSON written by pipeline/build_site.py

export interface ReleaseIndex {
  release: string;
  date: string;
  status: string;
  templates: { code: string; name: string; frameworks: string[]; modules: string[] }[];
}

export interface Header {
  id: number;
  code: string;
  label: string;
  parent: number | null;
  depth: number;
  abstract: boolean;
  key: boolean;
}

export interface Dim {
  code: string;
  label: string;
  member: string;
  memberLabel: string;
  domain: string | null;
  domainLabel: string | null;
}

export interface DataPoint {
  variable: number;
  metric: { code: string | null; label: string | null; datatype: string | null; period: string | null };
  dims: Dim[];
}

export interface CellInfo {
  id: number;
  void: boolean;
  excluded: boolean;
  nullable: boolean;
  sign: string | null;
  dp: DataPoint | null;
  rules: string[];
}

export type Axis = "row" | "col" | "sheet";

export interface RefSeg {
  t: "ref";
  table: string;
  row: string | null;
  col: string | null;
  sheet: string | null;
  label: string;
  vary?: Axis[];
  count?: number;
  codes?: Partial<Record<Axis, string[]>>;
}
export interface ItemSeg { t: "item"; code: string | null; label: string | null }
export interface ValSeg { t: "val"; v: string }
export interface IterSeg { t: "iter"; axis: Axis; codes: string[]; labels: (string | null)[] }
export type Segment = string | RefSeg | ItemSeg | ValSeg | IterSeg;

export interface Rule {
  code: string;
  aliases: string[];
  type: string;
  source: string;
  expression: string;
  text: Segment[];
  notes: string[];
  complete: boolean;
  precondition: { code: string; expression: string; text: string | null } | null;
  error: string | null;
  scopes: { module: string; version: string; severity: string | null; from: string | null }[];
  severity: "error" | "warning" | null;
  active: boolean;
}

export interface Template {
  code: string;
  name: string;
  description: string | null;
  flags: Record<string, boolean>;
  modules: { framework: string; framework_name: string; module: string; module_name: string; version: string; from: string | null; to: string | null }[];
  axes: { X: Header[]; Y: Header[]; Z: Header[] };
  /** key: "<row>|<col>|<sheet>" header codes */
  cells: Record<string, CellInfo>;
  rules: Rule[];
}

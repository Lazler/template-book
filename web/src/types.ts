// Shapes of the JSON written by pipeline/build_site.py

export interface ModuleInfo {
  framework: string;
  framework_name: string;
  module: string;
  module_name: string;
  version: string;
  from: string | null;
  to: string | null;
}

export interface TemplateEntry {
  code: string;
  name: string;
  frameworks: string[];
  modules: string[];
  parent: string | null;
  abstract: boolean;
  open: ("rows" | "cols" | "sheets")[];
  cells: number;
  rules: number;
}

export interface ReleaseIndex {
  release: string;
  date: string;
  status: string;
  frameworks: string[];
  modules: ModuleInfo[];
  templates: TemplateEntry[];
  dimensions: number;
  metrics: number;
  rules?: number;
  datapoints?: number;
  /** EBA template groups (TableGroup) */
  groups?: { code: string; name: string; templates: string[] }[];
}

/** [dimension code, member code] */
export type Pair = [string, string];
export type Source = "row" | "col" | "sheet" | "table" | null;

export interface KeyProp {
  code: string;
  label: string | null;
  datatype: string | null;
  domain: string | null;
  values: { code: string | null; label: string | null }[];
}

export interface Header {
  id: number;
  code: string;
  label: string;
  parent: number | null;
  depth: number;
  abstract: boolean;
  key: boolean;
  adds: Pair[];
  metric: string | null;
  keyProp?: KeyProp;
}

export interface DataPoint {
  v: number;
  m: string | null;
  mFrom: Source;
  /** [dimension, member, source] */
  d: [string, string, Source][];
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
export interface DimSeg { t: "dim"; code: string | null; label: string | null }
export interface ValSeg { t: "val"; v: string }
export interface IterSeg { t: "iter"; axis: Axis; codes: string[]; labels: (string | null)[] }
export type Segment = string | RefSeg | ItemSeg | DimSeg | ValSeg | IterSeg;

export interface Rule {
  code: string;
  aliases: string[];
  type: string;
  source: string;
  expression: string;
  description: string | null;
  /** per UI language ("de", "en") */
  text: Record<string, Segment[]>;
  notes: Record<string, string[]>;
  complete: boolean;
  precondition: { code: string; expression: string; text: Record<string, string> | null } | null;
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
  modules: ModuleInfo[];
  parent: string | null;
  children: { code: string; name: string }[];
  tableContext: { metric: string | null; adds: Pair[] };
  axes: { X: Header[]; Y: Header[]; Z: Header[] };
  dict: {
    dims: Record<string, string | null>;
    members: Record<string, string | null>;
    metrics: Record<string, { label: string | null; datatype: string | null; period: string | null }>;
  };
  /** key: "<row>|<col>|<sheet>" header codes, empty for open axes */
  cells: Record<string, CellInfo>;
  rules: Rule[];
}

export interface Usage {
  template: string;
  name: string | null;
  frameworks: string[];
  count: number;
  /** [cell key, member code | null] */
  cells: [string, string | null][];
}

export interface DimIndexEntry {
  code: string;
  label: string | null;
  domain: string | null;
  domainLabel: string | null;
  domainSize: number;
  usedMembers: number;
  templates: number;
  cells: number;
  frameworks: string[];
}

export interface MetricIndexEntry {
  code: string;
  label: string | null;
  datatype: string | null;
  period: string | null;
  templates: number;
  cells: number;
  frameworks: string[];
}

export interface DimDetail {
  /** number of hierarchies of the domain (details in dictionary/hier/<domain>.json) */
  hierarchies?: number;
  code: string;
  label: string | null;
  description: string | null;
  domain: { code: string | null; label: string | null; description: string | null };
  members: { code: string; label: string | null; used: number }[];
  usage: Usage[];
}

export interface MetricDetail {
  code: string;
  label: string | null;
  description: string | null;
  datatype: string | null;
  period: string | null;
  usage: Usage[];
}

export interface Descriptions {
  members: Record<string, string>;
  dims: Record<string, string>;
  metrics: Record<string, string>;
  domains: Record<string, string>;
}

export interface RuleIndexEntry {
  code: string;
  aliases: string[];
  type: string;
  source: string;
  severity: "error" | "warning" | null;
  active: boolean;
  modules: string[];
  tables: string[];
  plain: Record<string, string>;
  /** EBA description of the rule, if any */
  desc?: string;
}

export interface DpShard {
  dict: { dims: Record<string, string | null>; members: Record<string, string | null>; metrics: Record<string, string | null> };
  dps: Record<string, { m: string | null; d: [string, string][]; cells: [string, string][]; rules: string[] }>;
}

export interface HierarchyItem { code: string; label: string | null; parent: string | null; op: string | null; cmp: string | null }
export interface Hierarchy { code: string | null; name: string | null; description: string | null; tree: boolean; items: HierarchyItem[] }

export interface ChangeCounts {
  added?: number; removed?: number; dp?: number; void?: number; headers?: number;
  rulesAdded?: number; rulesRemoved?: number; rulesChanged?: number; rulesSeverity?: number; rulesActivation?: number;
}
export interface ChangesSummary {
  from: string;
  to: string;
  totals: Record<string, number>;
  templates: ({ code: string; name: string; frameworks: string[]; status: "added" | "removed" | "changed" | "same" } & ChangeCounts)[];
}
export interface TemplateChanges {
  from: string;
  to: string;
  code: string;
  status: "added" | "removed" | "changed" | "same";
  cells?: Record<string, { s: "added" | "dp" | "void" | "unvoid"; from?: number | null; to?: number | null }>;
  removedCells?: { key: string; label: string; v: number | null }[];
  headers?: { axis: string; code: string; s: "added" | "changed" | "removed"; old?: string; new?: string }[];
  rules?: { added: string[]; removed: string[]; changed: string[]; severity: string[]; activation: string[] };
  removedRules?: { code: string; expression: string }[];
  oldRules?: Record<string, { expression: string; severity: string | null; active: boolean }>;
}

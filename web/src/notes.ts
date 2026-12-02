// Bookmarks and notes (issue #12). There are no user accounts: everything lives in this browser's
// localStorage. Export/import as a JSON file is the way to back up, move or share it in a team.
import { h } from "./dom";
import { t } from "./i18n";

export type NoteKind = "cell" | "dp" | "rule" | "template";
export interface Note {
  kind: NoteKind;
  /** cell: "F_01.01|0330|0010|", dp: "32244", rule: "v0052_h", template: "F_01.01" */
  ref: string;
  /** release in which it was saved */
  release: string;
  label: string;
  note: string;
  created: string;
  updated: string;
}
interface Store { app: "template-book"; version: 1; notes: Note[] }

const KEY = "tb-notes";
const id = (kind: NoteKind, ref: string) => `${kind}:${ref}`;
const listeners = new Set<() => void>();

function read(): Note[] {
  try {
    const raw = localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as Store) : null;
    return Array.isArray(s?.notes) ? s!.notes : [];
  } catch { return []; }
}
function write(notes: Note[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ app: "template-book", version: 1, notes } satisfies Store));
    listeners.forEach((f) => f());
    return true;
  } catch { return false; }
}

export const allNotes = (): Note[] => read();
export const onNotesChange = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
export const getNote = (kind: NoteKind, ref: string): Note | undefined => read().find((n) => id(n.kind, n.ref) === id(kind, ref));
export const hasNote = (kind: NoteKind, ref: string): boolean => !!getNote(kind, ref);

/** Keys of noted cells of one template ("<row>|<col>|<sheet>"). */
export function notedCells(template: string): Set<string> {
  const pre = template + "|";
  return new Set(read().filter((n) => n.kind === "cell" && n.ref.startsWith(pre)).map((n) => n.ref.slice(pre.length)));
}

export function saveNote(kind: NoteKind, ref: string, release: string, label: string, note?: string): void {
  const notes = read();
  const now = new Date().toISOString();
  const i = notes.findIndex((n) => id(n.kind, n.ref) === id(kind, ref));
  if (i >= 0) notes[i] = { ...notes[i], label: label || notes[i].label, note: note ?? notes[i].note, updated: now };
  else notes.push({ kind, ref, release, label, note: note ?? "", created: now, updated: now });
  write(notes);
}

export function removeNote(kind: NoteKind, ref: string): void {
  write(read().filter((n) => id(n.kind, n.ref) !== id(kind, ref)));
}

export function clearNotes(): void { write([]); }

export function exportNotes(): void {
  const blob = new Blob([JSON.stringify({ app: "template-book", version: 1, notes: read() } satisfies Store, null, 1)], { type: "application/json" });
  const a = h("a", { href: URL.createObjectURL(blob), download: `template-book-merkliste-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

/** Merge notes from a file: newer entries win; returns the number of entries read. */
export async function importNotes(file: File): Promise<number> {
  const data = JSON.parse(await file.text()) as Partial<Store>;
  if (data.app !== "template-book" || !Array.isArray(data.notes)) throw new Error(t("nt.badfile"));
  const kinds: NoteKind[] = ["cell", "dp", "rule", "template"];
  const incoming = data.notes.filter((n): n is Note => !!n && kinds.includes(n.kind) && typeof n.ref === "string")
    .map((n) => ({ kind: n.kind, ref: n.ref, release: String(n.release ?? ""), label: String(n.label ?? ""), note: String(n.note ?? ""),
      created: String(n.created ?? ""), updated: String(n.updated ?? "") }));
  const byId = new Map(read().map((n) => [id(n.kind, n.ref), n]));
  for (const n of incoming) {
    const old = byId.get(id(n.kind, n.ref));
    if (!old || n.updated > old.updated) byId.set(id(n.kind, n.ref), n);
  }
  if (!write([...byId.values()])) throw new Error(t("nt.nostorage"));
  return incoming.length;
}

/** Bookmark toggle plus note field, used in the cell panel, on rules and on data point pages. */
export function noteWidget(kind: NoteKind, ref: string, release: string, label: string): HTMLElement {
  const host = h("div", { class: "note-widget" });
  const render = () => {
    const n = getNote(kind, ref);
    const btn = h("button", { type: "button", class: `btn small${n ? " on" : ""}`, "aria-pressed": String(!!n), title: t("nt.tip"),
      onclick: () => { if (n) { if (!n.note || confirm(t("nt.confirm"))) removeNote(kind, ref); } else saveNote(kind, ref, release, label); render(); } },
      n ? `★ ${t("nt.saved")}` : `☆ ${t("nt.save")}`);
    let timer = 0;
    const area = n ? h("textarea", { class: "note-text", rows: "2", placeholder: t("nt.placeholder"), "aria-label": t("nt.note"),
      oninput: (e: Event) => { const v = (e.target as HTMLTextAreaElement).value; clearTimeout(timer); timer = window.setTimeout(() => saveNote(kind, ref, release, label, v), 300); },
      onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === "Escape") { e.stopPropagation(); (e.target as HTMLElement).blur(); } } }) as HTMLTextAreaElement : null;
    if (area) area.value = n!.note;
    host.replaceChildren(btn, area ?? "");
  };
  render();
  return host;
}

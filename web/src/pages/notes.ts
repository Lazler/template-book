import { href, tcode } from "../data";
import { h } from "../dom";
import { fmtDate, num, t } from "../i18n";
import { allNotes, clearNotes, exportNotes, importNotes, removeNote, saveNote, type Note, type NoteKind } from "../notes";
import { toast } from "../prefs";
import type { ReleaseIndex } from "../types";

type K = Parameters<typeof t>[0];
const KINDS: NoteKind[] = ["cell", "dp", "rule", "template"];

/** "Meine Merkliste": every bookmarked cell, data point and rule of this browser, with notes. */
export function notesPage(index: ReleaseIndex): HTMLElement {
  const rel = index.release;
  document.title = `${t("nt.title")} · template-book`;
  const list = h("div");
  let query = "";

  const link = (n: Note): string => {
    if (n.kind === "cell") {
      const [tpl, row, col, sheet] = n.ref.split("|");
      return href({ release: rel, page: "template", id: tpl, row, col, sheet: sheet || undefined });
    }
    if (n.kind === "dp") return href({ release: rel, page: "dp", id: n.ref });
    if (n.kind === "rule") return href({ release: rel, page: "rules", id: n.ref });
    return href({ release: rel, page: "template", id: n.ref });
  };
  const title = (n: Note): string => {
    if (n.kind === "cell") { const [tpl, row, col, sheet] = n.ref.split("|"); return `${tcode(tpl)} r${row || "*"} c${col}${sheet ? ` s${sheet}` : ""}`; }
    if (n.kind === "dp") return t("dpp.title", { v: n.ref });
    if (n.kind === "rule") return n.ref;
    return tcode(n.ref);
  };

  const render = () => {
    const q = query.trim().toLowerCase();
    const notes = allNotes().filter((n) => !q || `${n.ref} ${n.label} ${n.note}`.toLowerCase().includes(q))
      .sort((a, b) => b.updated.localeCompare(a.updated));
    if (!allNotes().length) { list.replaceChildren(h("p", { class: "notice info" }, t("nt.empty"))); return; }
    list.replaceChildren(...KINDS.map((k) => {
      const items = notes.filter((n) => n.kind === k);
      if (!items.length) return null;
      return h("section", { class: "fw" },
        h("div", { class: "fw-head" }, h("h2", {}, t(`nt.kind.${k}` as K)), h("span", { class: "count" }, num(items.length))),
        h("ul", { class: "note-list" }, items.map((n) => {
          let timer = 0;
          const area = h("textarea", { rows: "2", placeholder: t("nt.placeholder"), "aria-label": `${t("nt.note")} ${title(n)}`,
            oninput: (e: Event) => { const v = (e.target as HTMLTextAreaElement).value; clearTimeout(timer); timer = window.setTimeout(() => saveNote(n.kind, n.ref, n.release, n.label, v), 300); } }) as HTMLTextAreaElement;
          area.value = n.note;
          return h("li", {},
            h("div", { class: "note-head" },
              h("a", { href: link(n), class: "tcode" }, title(n)),
              h("span", { class: "note-label" }, n.label),
              h("span", { class: "hint" }, t("nt.meta", { r: n.release, d: fmtDate(n.updated.slice(0, 10)) })),
              h("button", { type: "button", class: "ghost", "aria-label": `${t("nt.remove")} ${title(n)}`, title: t("nt.remove"),
                onclick: () => { if (!n.note || confirm(t("nt.confirm"))) { removeNote(n.kind, n.ref); render(); } } }, "✕")),
            area);
        })));
    }).filter((x): x is HTMLElement => !!x));
  };

  const file = h("input", { type: "file", accept: "application/json,.json", hidden: true,
    onchange: async (e: Event) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try { toast(t("nt.imported", { n: await importNotes(f) })); render(); } catch (err) { toast(String((err as Error).message || err)); }
      (e.target as HTMLInputElement).value = "";
    } }) as HTMLInputElement;
  render();
  return h("main", { class: "page" },
    h("h1", {}, t("nt.title")),
    h("p", { class: "lead" }, t("nt.lead")),
    h("p", { class: "notice info" }, t("nt.local")),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: t("nt.filter"), "aria-label": t("nt.filter"), oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; render(); } }),
      h("button", { type: "button", class: "btn small", onclick: () => exportNotes() }, t("nt.export")),
      h("button", { type: "button", class: "btn small", onclick: () => file.click() }, t("nt.import")), file,
      h("button", { type: "button", class: "btn small", onclick: () => { if (allNotes().length && confirm(t("nt.clear.confirm"))) { clearNotes(); render(); } } }, t("nt.clear"))),
    list,
  );
}

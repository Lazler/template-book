// Desk: several templates side by side as windows that can be moved, resized, maximized and closed.
// The layout lives in this browser (localStorage), like pins and bookmarks.
import { href, tcode, type Route } from "../data";
import { h } from "../dom";
import { t } from "../i18n";
import { toast } from "../prefs";
import type { ReleaseIndex } from "../types";
import { TemplateView } from "./template";

interface Win { id: number; code: string; x: number; y: number; w: number; h: number; z: number; max?: boolean; row?: string; col?: string; sheet?: string }
interface Layout { wins: Win[]; next: number }

const KEY = "tb-desk";
const MIN_W = 360, MIN_H = 220;

function load(): Layout {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? "null") as Layout | null;
    if (l && Array.isArray(l.wins)) return l;
  } catch { /* ignore */ }
  return { wins: [], next: 1 };
}
function save(l: Layout): void {
  try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* ignore */ }
}

/** Put a template on the desk (from the template page or the palette); opened the next time the desk is shown. */
export function addToDesk(code: string, at?: { row?: string; col?: string; sheet?: string }): void {
  const l = load();
  const existing = l.wins.find((w) => w.code === code);
  const top = Math.max(0, ...l.wins.map((w) => w.z)) + 1;
  if (existing) { existing.z = top; Object.assign(existing, at ?? {}); }
  else {
    const n = l.wins.length;
    l.wins.push({ id: l.next++, code, x: 24 + (n % 8) * 32, y: 16 + (n % 8) * 28, w: 760, h: 460, z: top, ...at });
  }
  save(l);
}

let active: TemplateView | null = null;
/** The view of the focused window (keyboard shortcuts act on it). */
export const deskActiveView = (): TemplateView | null => (active && active.el.isConnected ? active : null);

export function deskPage(index: ReleaseIndex, compare: string[], navigate: (r: Route) => void): HTMLElement {
  const rel = index.release;
  document.title = `${t("desk.title")} · Template Book`;
  const layout = load();
  const area = h("div", { class: "desk-area" });
  const views = new Map<number, TemplateView>();
  const els = new Map<number, HTMLElement>();
  const empty = h("div", { class: "desk-empty" }, h("p", {}, t("desk.empty")));
  const topZ = () => Math.max(0, ...layout.wins.map((w) => w.z));
  const mobile = () => window.matchMedia("(max-width: 900px)").matches;

  const place = (w: Win, el: HTMLElement) => {
    el.classList.toggle("max", !!w.max);
    if (w.max || mobile()) { el.style.cssText = `z-index:${w.z}`; return; }
    el.style.cssText = `left:${w.x}px;top:${w.y}px;width:${w.w}px;height:${w.h}px;z-index:${w.z}`;
  };
  const focus = (w: Win) => {
    if (w.z !== topZ() || layout.wins.filter((x) => x.z === w.z).length > 1) { w.z = topZ() + 1; save(layout); }
    for (const [id, el] of els) { el.classList.toggle("active", id === w.id); if (id === w.id) el.style.zIndex = String(w.z); }
    active = views.get(w.id) ?? null;
  };
  const close = (w: Win) => {
    layout.wins = layout.wins.filter((x) => x.id !== w.id);
    save(layout);
    els.get(w.id)?.remove();
    els.delete(w.id); views.delete(w.id);
    if (!layout.wins.length) area.replaceChildren(empty);
  };

  /** Drag the title bar to move, the corner to resize (pointer events, so it works with touch and pen too). */
  const dragger = (w: Win, el: HTMLElement, mode: "move" | "size") => (e: PointerEvent) => {
    if (e.button !== 0 || w.max || mobile() || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const start = { px: e.clientX, py: e.clientY, x: w.x, y: w.y, w: w.w, h: w.h };
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    el.classList.add("dragging");
    const bounds = area.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.px, dy = ev.clientY - start.py;
      if (mode === "move") {
        w.x = Math.min(Math.max(0, start.x + dx), Math.max(0, bounds.width - 120));
        w.y = Math.min(Math.max(0, start.y + dy), Math.max(0, bounds.height - 40));
      } else {
        w.w = Math.max(MIN_W, start.w + dx);
        w.h = Math.max(MIN_H, start.h + dy);
      }
      place(w, el);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      el.classList.remove("dragging");
      save(layout);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  /** Navigation inside a window: same template stays in the window, another template opens a window. */
  const windowGo = (w: Win) => (r: Route) => {
    if (r.page === "template" && r.id && (r.release ?? rel) === rel) {
      if (r.id === w.code) {
        views.get(w.id)?.update({ ...r, release: rel });
        Object.assign(w, { row: r.row, col: r.col, sheet: r.sheet });
        save(layout);
      } else void open(r.id, { row: r.row, col: r.col, sheet: r.sheet });
      return;
    }
    navigate(r);   // other pages (dimension, data point, rule explorer …) leave the desk; the layout stays
  };

  const mount = async (w: Win) => {
    const body = h("div", { class: "win-body" }, h("div", { class: "loading" }, h("span", { class: "spinner" }), t("loading.t", { t: tcode(w.code) })));
    const name = index.templates.find((x) => x.code === w.code)?.name ?? "";
    const el = h("section", { class: "win", "aria-label": `${tcode(w.code)} ${name}`, onpointerdown: () => focus(w) },
      h("header", { class: "win-bar", ondblclick: (e: Event) => { if (!(e.target as HTMLElement).closest("button")) toggleMax(w); } },
        h("span", { class: "tcode" }, tcode(w.code)), h("span", { class: "win-name", title: name }, name),
        h("span", { class: "win-actions" },
          h("button", { type: "button", class: "icon-btn", title: t("desk.page"), "aria-label": t("desk.page"),
            onclick: () => navigate({ release: rel, page: "template", id: w.code, row: w.row, col: w.col, sheet: w.sheet }) }, "↗"),
          h("button", { type: "button", class: "icon-btn", title: t("desk.max"), "aria-label": t("desk.max"), onclick: () => toggleMax(w) }, "▢"),
          h("button", { type: "button", class: "icon-btn", title: t("desk.close"), "aria-label": `${t("desk.close")} ${tcode(w.code)}`, onclick: () => close(w) }, "✕"))),
      body,
      h("div", { class: "win-resize", "aria-hidden": "true" }));
    el.querySelector<HTMLElement>(".win-bar")!.addEventListener("pointerdown", dragger(w, el, "move"));
    el.querySelector<HTMLElement>(".win-resize")!.addEventListener("pointerdown", dragger(w, el, "size"));
    els.set(w.id, el);
    place(w, el);
    if (empty.isConnected) empty.remove();
    area.append(el);
    if (!index.templates.some((x) => x.code === w.code)) {
      body.replaceChildren(h("p", { class: "notice info" }, t("missing.template", { t: tcode(w.code), r: rel })));
      return;
    }
    try {
      const v = await TemplateView.create({ release: rel, page: "template", id: w.code, row: w.row, col: w.col, sheet: w.sheet }, index, windowGo(w), compare, true);
      views.set(w.id, v);
      body.replaceChildren(v.el);
      if (el.classList.contains("active")) active = v;
    } catch (e) {
      body.replaceChildren(h("p", { class: "notice" }, String((e as Error).message)));
    }
  };

  const toggleMax = (w: Win) => { w.max = !w.max; save(layout); place(w, els.get(w.id)!); focus(w); };

  const open = async (code: string, at?: { row?: string; col?: string; sheet?: string }) => {
    const existing = layout.wins.find((w) => w.code === code);
    if (existing) {
      focus(existing);
      if (at?.row !== undefined || at?.col !== undefined) windowGo(existing)({ release: rel, page: "template", id: code, ...at });
      return;
    }
    addToDesk(code, at);
    const fresh = load().wins.find((w) => w.code === code)!;
    layout.wins.push(fresh);
    layout.next = Math.max(layout.next, fresh.id + 1);
    await mount(fresh);
    focus(fresh);
  };

  /** Arrange all windows in a grid filling the desk. */
  const tile = () => {
    const ws = layout.wins.filter((w) => els.has(w.id));
    if (!ws.length) return;
    const { width, height } = area.getBoundingClientRect();
    const cols = Math.ceil(Math.sqrt(ws.length)), rows = Math.ceil(ws.length / cols);
    const gap = 8, cw = (width - gap * (cols + 1)) / cols, ch = (height - gap * (rows + 1)) / rows;
    ws.forEach((w, i) => {
      Object.assign(w, { max: false, x: Math.round(gap + (i % cols) * (cw + gap)), y: Math.round(gap + Math.floor(i / cols) * (ch + gap)),
        w: Math.max(MIN_W, Math.round(cw)), h: Math.max(MIN_H, Math.round(ch)) });
      place(w, els.get(w.id)!);
    });
    save(layout);
  };

  // Own combobox instead of <input list>/<datalist>: the native popup cannot be styled and clashes with the page.
  const input = h("input", { type: "text", class: "desk-open", role: "combobox", autocomplete: "off", spellcheck: "false", "aria-expanded": "false",
    "aria-autocomplete": "list", "aria-controls": "desk-templates", placeholder: t("desk.open.ph"), "aria-label": t("desk.open") }) as HTMLInputElement;
  const list = h("div", { class: "combo-list", id: "desk-templates", role: "listbox", hidden: true });
  type Tpl = (typeof index.templates)[number];
  const MAX = 60;
  let shown: Tpl[] = [], hi = -1;
  const label = (x: Tpl) => `${tcode(x.code)} ${x.name}`;
  const setActive = (i: number) => {
    hi = i;
    [...list.children].forEach((c, k) => { c.classList.toggle("active", k === i); c.setAttribute("aria-selected", String(k === i)); });
    (list.children[i] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  };
  const closeList = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); hi = -1; };
  const choose = (x: Tpl) => { input.value = ""; closeList(); void open(x.code); };
  const refresh = () => {
    const q = input.value.trim().toLowerCase().replace(/_/g, " ");
    const all = q ? index.templates.filter((x) => label(x).toLowerCase().includes(q) || x.code.toLowerCase().includes(q)) : index.templates;
    shown = all.slice(0, MAX);
    list.replaceChildren(...shown.map((x, i) => h("div", { class: "combo-opt", role: "option", "aria-selected": "false",
      onmousedown: (e: Event) => { e.preventDefault(); choose(x); }, onmousemove: () => { if (hi !== i) setActive(i); } },
      h("span", { class: "code" }, tcode(x.code)), h("span", { class: "name" }, x.name))));
    if (all.length > MAX) list.append(h("div", { class: "combo-more" }, `+${all.length - MAX}`));
    if (!shown.length) list.append(h("div", { class: "combo-more" }, t("desk.notfound", { q: input.value })));
    list.hidden = false; input.setAttribute("aria-expanded", "true"); hi = -1;
  };
  input.addEventListener("focus", refresh);
  input.addEventListener("click", () => { if (list.hidden) refresh(); });
  input.addEventListener("input", refresh);
  input.addEventListener("blur", closeList);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (list.hidden) refresh();
      if (shown.length) setActive((hi + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === "Escape" && !list.hidden) { e.stopPropagation(); closeList(); }
    else if (e.key === "Enter" && hi >= 0 && shown[hi]) { e.preventDefault(); choose(shown[hi]!); }
  });
  const submit = (e: Event) => {
    e.preventDefault();
    const q = input.value.trim().toLowerCase().replace(/_/g, " ");
    const hit = index.templates.find((x) => tcode(x.code).toLowerCase() === q || x.code.toLowerCase() === q)
      ?? index.templates.find((x) => label(x).toLowerCase().includes(q));
    if (!hit) { toast(t("desk.notfound", { q: input.value })); return; }
    choose(hit);
  };

  if (!layout.wins.length) area.append(empty);
  const ordered = [...layout.wins].sort((a, b) => a.z - b.z);
  void Promise.all(ordered.map(mount)).then(() => { const top = ordered[ordered.length - 1]; if (top) focus(top); });

  return h("main", { class: "desk" },
    h("div", { class: "desk-toolbar" },
      h("h1", {}, t("desk.title")),
      h("form", { class: "desk-form", onsubmit: submit },
        h("div", { class: "combo" }, input, list),
        h("button", { type: "submit", class: "btn small primary" }, t("desk.open.btn"))),
      h("span", { style: "flex:1" }),
      h("button", { type: "button", class: "btn small", onclick: tile, title: t("desk.tile.tip") }, "▦ ", t("desk.tile")),
      h("button", { type: "button", class: "btn small", onclick: () => { for (const w of [...layout.wins]) close(w); } }, t("desk.closeall")),
      h("a", { class: "hint", href: href({ release: rel, page: "home" }) }, t("desk.back"))),
    area);
}

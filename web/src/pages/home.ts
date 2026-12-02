import { href, tcode, type Route } from "../data";
import { h } from "../dom";
import { num, t as tx } from "../i18n";
import { clearRecent, homeView, setTipSeen, tipSeen, pinnedTemplates, recentTemplates, setHomeView, togglePin, type HomeView } from "../prefs";
import type { ReleaseIndex, TemplateEntry } from "../types";

const openName = (o: string) => tx(o === "rows" ? "open.rows" : o === "cols" ? "open.cols" : "open.sheets");
let query = "";

/** "F_04.02.1" -> "F_04": templates with the same number belong to one family. */
const family = (code: string) => code.split(".")[0];

/** Shared beginning of the names of a family ("Breakdown of financial assets by instrument …"). */
function familyTitle(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  const words = names.map((n) => n.split(/\s+/));
  const out: string[] = [];
  for (let i = 0; i < words[0].length; i++) {
    const w = words[0][i];
    if (words.every((ws) => ws[i] === w)) out.push(w); else break;
  }
  // do not end on a connecting word ("… performing and")
  while (out.length && /^(and|or|of|by|on|the|for|to|in|with|a|an|-|–)$/i.test(out[out.length - 1])) out.pop();
  const title = out.join(" ").replace(/[\s:,–-]+$/, "");
  return title.length >= 12 ? title : names[0];
}

export function homePage(index: ReleaseIndex, route: Route): HTMLElement {
  const rel = index.release;
  const fwFilter = route.fw && index.frameworks.includes(route.fw) ? route.fw : "";
  const modFilter = route.mod && index.modules.some((m) => m.module === route.mod) ? route.mod : "";
  let view: HomeView = homeView();
  const list = h("div");
  const quick = h("div");
  const byCode = new Map(index.templates.map((x) => [x.code, x]));
  const children = new Map<string, TemplateEntry[]>();
  for (const x of index.templates) if (x.parent && byCode.has(x.parent)) children.set(x.parent, [...(children.get(x.parent) ?? []), x]);

  const matches = (x: TemplateEntry): boolean => {
    const q = query.trim().toLowerCase().replace(/_/g, " ");
    return (!q || x.code.toLowerCase().replace(/_/g, " ").includes(q) || x.name.toLowerCase().includes(q))
      && (!modFilter || x.modules.includes(modFilter)) && (!fwFilter || x.frameworks.includes(fwFilter));
  };

  const tags = (mods: string[]) => [mods.slice(0, 2).map((m) => h("span", { class: "tag" }, m)),
    mods.length > 2 ? h("span", { class: "tag", title: mods.slice(2).join(", ") }, `+${mods.length - 2}`) : null];
  const pinBtn = (x: TemplateEntry) => {
    const on = pinnedTemplates().includes(x.code);
    return h("button", { type: "button", class: `pin${on ? " on" : ""}`, "aria-pressed": String(on), title: tx("t.pin.tip"), "aria-label": `${tx("t.pin")} ${tcode(x.code)}`,
      onclick: () => { togglePin(x.code); renderQuick(); render(); } }, on ? "★" : "☆");
  };
  const row = (x: TemplateEntry, nested = false): HTMLElement => h("li", { class: nested ? "nested" : "" },
    pinBtn(x),
    h("a", { class: "tl", href: href({ release: rel, page: "template", id: x.code }) }, h("span", { class: "tcode" }, tcode(x.code)), h("span", { class: "tname" }, x.name)),
    h("span", { class: "meta" },
      x.abstract ? h("span", {}, tx("home.sub", { n: children.get(x.code)?.length ?? 0 })) : h("span", {}, tx("home.cellsrules", { c: num(x.cells), r: num(x.rules) })),
      x.open.map((o) => h("span", { class: "pill neutral" }, openName(o))),
      tags(x.modules)));

  /** Template rows with sub-templates nested under their parent (only those passing the filter). */
  const rows = (codes: string[]): HTMLElement[] => {
    const out: HTMLElement[] = [];
    const shown = new Set<string>();
    for (const code of codes) {
      const x = byCode.get(code);
      if (!x || shown.has(code) || (x.parent && codes.includes(x.parent))) continue;
      const kids = (children.get(code) ?? []).filter(matches);
      if (!matches(x) && !kids.length) continue;
      out.push(row(x)); shown.add(code);
      for (const k of kids) { out.push(row(k, true)); shown.add(k.code); }
    }
    return out;
  };

  const renderQuick = () => {
    const pins = pinnedTemplates().filter((c) => byCode.has(c));
    const recent = recentTemplates().filter((c) => byCode.has(c) && !pins.includes(c)).slice(0, 6);
    const card = (title: string, codes: string[], extra?: Node) => h("section", { class: "quick card" },
      h("h2", {}, title, extra ?? null),
      h("ul", { class: "quick-list" }, codes.map((c) => h("li", {},
        h("a", { href: href({ release: rel, page: "template", id: c }) }, h("span", { class: "tcode" }, tcode(c)), h("span", { class: "tname" }, byCode.get(c)!.name))))));
    quick.replaceChildren(...[
      pins.length ? card(tx("home.pinned"), pins) : null,
      recent.length ? card(tx("home.recent"), recent, h("button", { type: "button", class: "ghost", onclick: () => { clearRecent(); renderQuick(); } }, tx("home.clearRecent"))) : null,
    ].filter((x): x is HTMLElement => !!x));
    quick.className = quick.childElementCount ? "quick-grid" : "";
  };

  const renderList = () => index.frameworks.filter((fw) => !fwFilter || fw === fwFilter).map((fw) => {
    const fwName = index.modules.find((m) => m.framework === fw)?.framework_name ?? fw;
    const items = rows(index.templates.filter((x) => x.frameworks.includes(fw)).map((x) => x.code));
    return h("section", { class: "fw" },
      h("div", { class: "fw-head" }, h("h2", {}, fw), h("span", { class: "muted" }, fwName), h("span", { class: "count" }, tx("home.count", { n: items.length }))),
      items.length ? h("ul", { class: "tlist" }, items) : h("p", { class: "hint" }, tx("home.none")));
  });

  const renderThemes = () => {
    const grouped = new Set<string>();
    const groups = (index.groups ?? []).map((g) => {
      for (const c of g.templates) { grouped.add(c); for (const k of children.get(c) ?? []) grouped.add(k.code); }
      return g;
    });
    const others = index.templates.filter((x) => !grouped.has(x.code)).map((x) => x.code);
    const fwOf = (codes: string[]) => index.frameworks.find((fw) => codes.some((c) => byCode.get(c)?.frameworks.includes(fw))) ?? "";
    const sections = [...groups.map((g) => ({ name: g.name, codes: g.templates })), ...(others.length ? [{ name: tx("home.others"), codes: others }] : [])]
      .map((g) => ({ ...g, fw: fwOf(g.codes), dpOnly: g.codes.every((c) => c.endsWith(".dp")) }))
      // framework order; within it the EBA order, groups of data-point variants (.dp) last
      .sort((a, b) => index.frameworks.indexOf(a.fw) - index.frameworks.indexOf(b.fw) || Number(a.dpOnly) - Number(b.dpOnly));
    const out: HTMLElement[] = [];
    for (const fw of index.frameworks.filter((f) => !fwFilter || f === fwFilter)) {
      const mine = sections.filter((sct) => sct.fw === fw);
      const blocks = mine.map((sct) => {
        // families inside a group: one collapsible block per template number with ≥ 2 templates
        const fams = new Map<string, string[]>();
        for (const c of sct.codes) fams.set(family(c), [...(fams.get(family(c)) ?? []), c]);
        const parts: HTMLElement[] = [];
        let n = 0;
        for (const [fam, codes] of fams) {
          const r = rows(codes);
          if (!r.length) continue;
          n += r.length;
          if (codes.length < 2) { parts.push(h("ul", { class: "tlist" }, r)); continue; }
          parts.push(h("details", { class: "family", open: !!query || codes.length <= 4 },
            h("summary", {}, h("span", { class: "tcode" }, tcode(fam)), h("span", {}, familyTitle(codes.map((c) => byCode.get(c)?.name ?? ""))), h("span", { class: "hint" }, tx("home.group.n", { n: r.length }))),
            h("ul", { class: "tlist" }, r)));
        }
        return n ? h("section", { class: "theme" }, h("div", { class: "theme-head" }, h("h3", {}, sct.name.replace(/_/g, " ")), h("span", { class: "hint" }, tx("home.group.n", { n }))), parts) : null;
      }).filter((b): b is HTMLElement => !!b);
      if (!blocks.length) continue;
      const fwName = index.modules.find((m) => m.framework === fw)?.framework_name ?? fw;
      out.push(h("section", { class: "fw" }, h("div", { class: "fw-head" }, h("h2", {}, fw), h("span", { class: "muted" }, fwName)), blocks));
    }
    return out.length ? out : [h("p", { class: "hint" }, tx("home.none"))];
  };

  const render = () => list.replaceChildren(...(view === "themes" ? renderThemes() : renderList()));
  const setFilter = (over: Partial<Route>) => { location.hash = href({ release: rel, page: "home", fw: fwFilter || undefined, mod: modFilter || undefined, ...over }); };
  const viewSeg = h("div", { class: "seg", role: "group", "aria-label": tx("home.view") }, (["themes", "list"] as HomeView[]).map((v) =>
    h("button", { type: "button", "aria-pressed": String(view === v), onclick: (e: Event) => {
      view = v; setHomeView(v);
      (e.currentTarget as HTMLElement).parentElement!.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(["themes", "list"][i] === v)));
      render();
    } }, tx(v === "themes" ? "home.view.themes" : "home.view.list"))));
  renderQuick();
  render();
  return h("main", { class: "page" },
    h("h1", {}, index.frameworks.length <= 3 ? tx("home.title", { f: index.frameworks.join(tx("and")) }) : tx("home.title.n", { n: index.frameworks.length })),
    h("p", { class: "lead" }, tx("home.lead", { r: index.release, t: num(index.templates.length), d: num(index.dimensions), m: num(index.metrics) }),
      tx("home.new"), h("a", { href: href({ release: rel, page: "model" }) }, tx("home.newlink")), "."),
    tipSeen() ? null : h("div", { class: "notice info first-tip", role: "note" },
      h("p", {}, ...tx("tip.text").split(/(\{k\}|\{q\})/).map((part) => part === "{k}" ? h("kbd", {}, `${tx("k.ctrl")} K`) : part === "{q}" ? h("kbd", {}, "?") : part)),
      h("button", { type: "button", class: "btn small", onclick: (e: Event) => { setTipSeen(); (e.currentTarget as HTMLElement).closest(".first-tip")?.remove(); } }, tx("tip.ok"))),
    quick,
    index.frameworks.length > 3 ? h("nav", { class: "fw-chips", "aria-label": tx("framework") },
      [h("a", { href: href({ release: rel, page: "home" }), class: fwFilter ? "" : "on", "aria-current": fwFilter ? null : "page" }, tx("home.allfw")),
        ...index.frameworks.map((f) => h("a", { href: href({ release: rel, page: "home", fw: f }), class: f === fwFilter ? "on" : "", "aria-current": f === fwFilter ? "page" : null,
          title: index.modules.find((m) => m.framework === f)?.framework_name ?? f },
          f, h("span", { class: "n" }, String(index.templates.filter((x) => x.frameworks.includes(f)).length))))]) : null,
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: tx("home.filter"), value: query, "aria-label": tx("home.filter.label"),
        oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; render(); } }),
      h("select", { "aria-label": tx("framework"), onchange: (e: Event) => setFilter({ fw: (e.target as HTMLSelectElement).value || undefined, mod: undefined }) },
        h("option", { value: "" }, tx("home.allfw")), index.frameworks.map((f) => h("option", { value: f, selected: f === fwFilter }, f))),
      h("select", { "aria-label": tx("module"), onchange: (e: Event) => setFilter({ mod: (e.target as HTMLSelectElement).value || undefined }) },
        h("option", { value: "" }, tx("home.allmod")),
        index.modules.filter((m) => !fwFilter || m.framework === fwFilter).map((m) => h("option", { value: m.module, selected: m.module === modFilter }, `${m.module} – ${m.module_name}`))),
      fwFilter || modFilter ? h("button", { type: "button", class: "btn small", onclick: () => setFilter({ fw: undefined, mod: undefined }) }, tx("home.reset")) : null,
      viewSeg,
      h("span", { class: "hint" }, tx("home.global"), h("kbd", {}, `${tx("k.ctrl")} K`)),
    ),
    list,
  );
}

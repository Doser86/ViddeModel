// Oversetter-lag for ViddeModel.
// De porterte komponentene fra portalen har hardkodet norsk tekst. For å slippe å
// endre dem (de skal være identiske med hovedkoden) oversetter vi teksten i DOM-en
// live, basert på aktivt språk. Kildene er:
//   1) ekstra-sprak.json  – norsk -> { en, sv, da, de, pl, ... }  (fylles på)
//   2) portalens ordbok.json – norsk -> [en, de, pl]
// Norsk er kilde og oversettes ikke. Tekst som ikke finnes i ordbøkene står igjen
// på norsk (trygt – ingen henger seg på manglende oversettelse).

import ordbokRaw from "./ordbok.json";
import ekstraRaw from "./ekstra-sprak.json";
import { hentSprak, SPRAK_HENDELSE, type SprakKode } from "./sprak";

const ORDBOK = ordbokRaw as unknown as Record<string, [string, string, string]>; // [en, de, pl]
const EKSTRA = ekstraRaw as Record<string, Record<string, string>>;
const ORDBOK_IDX: Partial<Record<SprakKode, number>> = { "en-GB": 0, "en-US": 0, de: 1, pl: 2 };

function slaOppDirekte(norsk: string, kode: SprakKode): string | undefined {
  const e = EKSTRA[norsk];
  if (e) {
    if (e[kode]) return e[kode];
    if ((kode === "en-GB" || kode === "en-US") && e.en) return e.en;
  }
  const i = ORDBOK_IDX[kode];
  if (i != null) {
    const a = ORDBOK[norsk];
    if (a && a[i]) return a[i];
  }
  return undefined;
}

// Ledende emoji/piler/symboler og etterfølgende kolon/mellomrom er ofte med i
// samme tekstnode som etiketten (f.eks. "📐 Planlegger", "← Prosjekter", "Slutt: ").
// Vi slår opp kjernen og setter prefiks/suffiks tilbake rundt oversettelsen.
const PRE = /^([\s+＋↑↓←→▶◀»«·•←-⇿⌀-➿⬀-⯿\u{1F000}-\u{1FAFF}☀-⛿]+)/u;
const POST = /((?:[\s:：·…]+)|(?:\s*\(\d+\)))$/u;

const UKE: Partial<Record<SprakKode, string>> = { "en-GB": "Week", "en-US": "Week", sv: "Vecka", da: "Uge", de: "Woche", pl: "Tydzień" };

function slaOpp(norsk: string, kode: SprakKode): string | undefined {
  const direkte = slaOppDirekte(norsk, kode);
  if (direkte != null) return direkte;
  const uke = norsk.match(/^Uke (\d+)$/);
  if (uke && UKE[kode]) return `${UKE[kode]} ${uke[1]}`;
  const pre = (norsk.match(PRE)?.[1]) ?? "";
  const post = (norsk.match(POST)?.[1]) ?? "";
  if (!pre && !post) return undefined;
  const kjerne = norsk.slice(pre.length, norsk.length - post.length);
  if (kjerne.length < 2) return undefined;
  const over = slaOppDirekte(kjerne, kode);
  return over != null ? pre + over + post : undefined;
}

const originalTekst = new WeakMap<Text, string>();
const originalAttr = new WeakMap<Element, Record<string, string>>();
const ATTR = ["placeholder", "title", "aria-label"];

let bruker = false; // hindrer at vår egen DOM-endring trigger observeren i loop

function oversettTekstnode(n: Text, kode: SprakKode) {
  const original = originalTekst.get(n) ?? n.nodeValue ?? "";
  const nokkel = original.trim();
  if (!nokkel) return;
  if (kode === "nb") {
    if (originalTekst.has(n) && n.nodeValue !== original) n.nodeValue = original;
    return;
  }
  const over = slaOpp(nokkel, kode);
  if (over != null) {
    if (!originalTekst.has(n)) originalTekst.set(n, original);
    const ny = original.replace(nokkel, over);
    if (n.nodeValue !== ny) n.nodeValue = ny;
  } else if (originalTekst.has(n) && n.nodeValue !== original) {
    n.nodeValue = original; // byttet bort fra et språk som hadde oversettelse
  }
}

function oversettAttr(el: Element, kode: SprakKode) {
  let lager = originalAttr.get(el);
  for (const a of ATTR) {
    if (!el.hasAttribute(a)) continue;
    const naa = el.getAttribute(a) ?? "";
    const original = lager?.[a] ?? naa;
    const nokkel = original.trim();
    if (!nokkel) continue;
    if (kode === "nb") {
      if (lager?.[a] != null && naa !== original) el.setAttribute(a, original);
      continue;
    }
    const over = slaOpp(nokkel, kode);
    if (over != null) {
      if (!lager) { lager = {}; originalAttr.set(el, lager); }
      if (lager[a] == null) lager[a] = original;
      const ny = original.replace(nokkel, over);
      if (naa !== ny) el.setAttribute(a, ny);
    } else if (lager?.[a] != null && naa !== original) {
      el.setAttribute(a, original);
    }
  }
}

function gaaGjennom(rot: Node, kode: SprakKode) {
  const w = document.createTreeWalker(rot, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(n) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        const tag = (n as Element).tagName;
        if (tag === "SCRIPT" || tag === "STYLE") return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  // elementer for attributter
  const elementer: Element[] = [];
  if (rot instanceof Element) elementer.push(rot);
  rot instanceof Element && rot.querySelectorAll(ATTR.map((a) => `[${a}]`).join(",")).forEach((e) => elementer.push(e));
  for (const el of elementer) oversettAttr(el, kode);
  let node = w.nextNode();
  while (node) {
    oversettTekstnode(node as Text, kode);
    node = w.nextNode();
  }
}

let planlagt = false;
function planleggHele() {
  if (planlagt) return;
  planlagt = true;
  requestAnimationFrame(() => {
    planlagt = false;
    const rot = document.getElementById("root");
    if (!rot) return;
    bruker = true;
    gaaGjennom(rot, hentSprak());
    bruker = false;
  });
}

export function startOversetter() {
  const rot = document.getElementById("root");
  if (!rot) return;
  planleggHele();
  const obs = new MutationObserver((muts) => {
    if (bruker) return;
    const kode = hentSprak();
    if (kode === "nb") { planleggHele(); return; }
    bruker = true;
    for (const m of muts) {
      if (m.type === "characterData" && m.target.nodeType === Node.TEXT_NODE) {
        oversettTekstnode(m.target as Text, kode);
      } else if (m.type === "childList") {
        m.addedNodes.forEach((n) => {
          if (n.nodeType === Node.TEXT_NODE) oversettTekstnode(n as Text, kode);
          else if (n.nodeType === Node.ELEMENT_NODE) gaaGjennom(n, kode);
        });
      } else if (m.type === "attributes" && m.target instanceof Element) {
        oversettAttr(m.target, kode);
      }
    }
    bruker = false;
  });
  obs.observe(rot, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
  window.addEventListener(SPRAK_HENDELSE, planleggHele);
}

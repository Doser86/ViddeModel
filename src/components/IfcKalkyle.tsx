// Ny kalkyle fra IFC – satt opp som en kalkulatør gjør (SmartKalk-oppsettet), men automatisk fra modellen:
// bygningsdel (NS 3451 fra modellen, ellers fra IFC-klassen) → etasje → element (typen i modellen, med riktig mengde) → poster.
// Postene kommer fra elementmalen i prisbiblioteket (samme type før), ellers oppskriften, ellers lagene i vegg/dekke.
// Hver post får håndverkerfag (tømrer, betong, maler …). Felleskostnader, rigg, VVS og elektro legges inn øverst/nederst. Modellen lagres med kalkylen.
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { bibUrl } from "../prisbok"; // prisboken kalkylen bruker
import { hentStartpakke, flettStart } from "../startbibliotek";
import { type Element, type KData, MENGDE_ETTER_KLASSE, ENH, lagSum, tilleggVegg, knyttModell, prop } from "./IfcTabeller";
import { type KalkyleData, type Post, type Bibliotek, type Oppskrift, type ElementMal, nyId, perEnhet, co2PerEnhet, rettFag, normNokkel, tomKalkyle, medMengder, typeNavnAv, arealSoner, btaFraSoner, yttervegger, btaBeregnet, BTA_UTENOM, romMaalAv, ROM_MAAL_NAVN } from "../kalkyleMotor";

const DEL_NAVN: Record<string, string> = { "10": "Felleskostnader generelt", "11": "Rigging og drift", "21": "Grunn og fundamenter", "22": "Bæresystemer", "23": "Yttervegger", "24": "Innervegger", "25": "Dekker", "26": "Yttertak", "27": "Fast inventar",
  "28": "Trapper, balkonger m.m.", "29": "Andre bygningsmessige deler", "30": "VVS-installasjoner", "31": "Sanitær", "32": "Varme", "33": "Brannslukking", "36": "Luftbehandling", "37": "Komfortkjøling", "39": "Andre VVS-installasjoner",
  "40": "Elkraft", "41": "Basisinstallasjoner for elkraft", "43": "Lavspent forsyning", "44": "Lys", "45": "Elvarme", "49": "Andre elkraftinstallasjoner", "50": "Tele og automatisering", "54": "Alarm- og signalsystemer", "55": "Lyd- og bildesystemer", "56": "Automatisering",
  "60": "Andre installasjoner", "62": "Person- og varetransport", "70": "Utendørs", "71": "Bearbeidet terreng", "72": "Utendørs konstruksjoner", "76": "Veier og plasser", "77": "Parker og hager" };
const ja = (x: unknown) => /^(ja|true|t|yes|1)$/i.test(String(x ?? "").trim());
// NS 3451 (tre siffer når modellen har det) – fra egenskapen eller bygningsdelen; mangler den, fra IFC-klassen og om delen er utvendig
function nsKode(e: Element): { kode: string; fraModell: boolean } {
  for (const [k, x] of Object.entries(e.felt)) { if (!/ns\s*-?\s*3451/i.test(k.split(" › ").pop() ?? k)) continue; const m = /^\s*(\d{2,3})/.exec(String(x ?? "")); if (m && /^[2-7]/.test(m[1])) return { kode: m[1], fraModell: true }; }
  const b = /^(\d{2})/.exec(e.bygningsdel); if (b) return { kode: b[1], fraModell: true };
  const k = e.klasse; const ute = ja(prop(e, ["IsExternal", "Utvendig"]));
  if (e.delAv) return { kode: "23", fraModell: false }; // rammer og felt i en glassfasade
  if (/FOOTING|PILE/.test(k)) return { kode: "21", fraModell: false };
  if (/COLUMN|BEAM/.test(k)) return { kode: "22", fraModell: false };
  if (/CURTAINWALL|WINDOW/.test(k)) return { kode: ute || /WINDOW/.test(k) ? "23" : "24", fraModell: false };
  if (/WALL|DOOR/.test(k)) return { kode: ute ? "23" : "24", fraModell: false };
  if (/ROOF/.test(k)) return { kode: "26", fraModell: false };
  if (/SLAB|COVERING/.test(k)) return { kode: "25", fraModell: false };
  if (/STAIR|RAMP|RAILING/.test(k)) return { kode: "28", fraModell: false };
  if (/FURNISH/.test(k)) return { kode: "27", fraModell: false };
  if (/^IFC(FLOW|PIPE|DUCT|AIRTERMINAL|SANITARY|VALVE|PUMP|FAN|TANK|SPACEHEATER|WASTETERMINAL)/.test(k)) return { kode: /DUCT|AIRTERMINAL|FAN/.test(k) ? "36" : "31", fraModell: false };
  if (/^IFC(CABLE|LIGHTFIXTURE|LAMP|ELECTRIC|OUTLET|SWITCHINGDEVICE|PROTECTIVEDEVICE|JUNCTIONBOX)/.test(k)) return { kode: /LIGHT|LAMP/.test(k) ? "44" : "43", fraModell: false };
  if (/^IFC(ALARM|SENSOR|ACTUATOR|CONTROLLER|COMMUNICATIONSAPPLIANCE|AUDIOVISUAL)/.test(k)) return { kode: "54", fraModell: false };
  return { kode: "29", fraModell: false };
}
// Øverste gruppe i kalkylen: 21–29 som de er; installasjoner samles under 30 VVS, 40 Elkraft, 50 Tele …, utendørs under 70
const toppAv = (kode2: string) => (/^[2]/.test(kode2) ? kode2 : `${kode2[0]}0`);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const tomP = (): Omit<Post, "id" | "niva" | "kode" | "tekst" | "enhet" | "mengde"> => ({ svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0 });
const gruppe = (niva: number, kode: string, tekst: string, sone?: string | null): Post => ({ id: nyId(), niva, gruppe: true, kode, tekst, enhet: "", mengde: null, ...tomP(), sone: sone ?? null });

// Arealsoner i modellen (BRA, BTA, TBA, boenhet, utestue-areal …) er ikke rom – de får ikke gulv, himling og vegger
const erArealsone = (e: Element) => /\b(BRA|BTA|TBA|BYA|NTA|GUA)\b|^boenhet|areal/i.test(`${e.navn} ${e.merke}`);
export type IfcValg = { etasjeGrupper: boolean; felles: boolean; rom: boolean; brutto: boolean; fasteFraBib?: boolean };
export type IfcResultat = { poster: Post[]; elementer: number; poster_: number; fraMal: number; fraOppskrift: number; utenKode: number; utenMengde: string[]; deler: number; faste: number; hjelpeObj: string[] };

// Faste poster fra en malkalkyle: alt som ikke er koblet til modellen (felleskostnader, rigg, VVS, elektro, kjøkken, romoverflater …) – merket så mengdene kontrolleres
function fastePoster(m: KalkyleData, navn: string): Post[] {
  const P = m.poster; const ut: Post[] = []; let hopp = -1;
  for (const p of P) {
    if (hopp >= 0) { if (p.niva > hopp) continue; hopp = -1; }
    if (p.gruppe && p.element && p.ifc?.guider?.length) { hopp = p.niva; continue; } // elementet kommer fra modellen
    if (!p.gruppe && p.kilde3d) continue;
    ut.push({ ...p, id: nyId(), fraMal: p.gruppe ? null : navn, kilde3d: null, linjer: p.linjer?.map((l) => ({ ...l, id: nyId() })) });
  }
  return ut.filter((p, i) => { if (!p.gruppe) return true; for (let j = i + 1; j < ut.length && ut[j].niva > p.niva; j++) if (!ut[j].gruppe) return true; return false; });
}
// Blokkene per bygningsdel (nivå 0) slås sammen: de faste postene legges sist i samme bygningsdel, nye bygningsdeler sorteres inn etter koden
function slaaSammen(a: Post[], b: Post[]): Post[] {
  const blokker = (l: Post[]) => { const ut: { kode: string; l: Post[] }[] = []; for (const p of l) { if (p.niva === 0 || !ut.length) ut.push({ kode: String(p.kode ?? ""), l: [] }); ut[ut.length - 1].l.push(p); } return ut; };
  const A = blokker(a); for (const x of blokker(b)) { const y = A.find((z) => z.kode && z.kode === x.kode && z.l[0]?.gruppe && x.l[0]?.gruppe); if (y) y.l.push(...x.l.slice(1)); else A.push(x); }
  const orden = (k: string) => { const n = Number(String(k).replace(/\D/g, "").slice(0, 2)); return isFinite(n) && n ? n : 999; };
  return A.sort((x, y) => orden(x.kode) - orden(y.kode)).flatMap((x) => x.l);
}

export function byggFraIfc(d: KData, bib: Bibliotek, kilde: string, valg: IfcValg, mal?: { navn: string; data: KalkyleData } | null): IfcResultat {
  const maler = bib.elementer ?? []; const ops = bib.oppskrifter ?? []; const kobl = bib.koblinger ?? {};
  // Samme skrivemåte som koblingene i kalkylen («Husk koblingen»)
  const normNavn = (t: string) => (t || "").toLowerCase().replace(/^\d{2,3}\s*[–-]\s*/, "").replace(/\(\d+ lag\)|×\d+/g, "").replace(/[–\-_/,]/g, " ").replace(/\s+/g, " ").trim();
  const opsFor = (navn: string): Oppskrift | null => { const k = normNavn(navn); if (!k) return null; return ops.find((o) => o.id === kobl[k]) ?? ops.find((o) => normNavn(o.navn) === k) ?? null; };
  // Stikkord: posttekst → oppskriftsnavn (samme enhet). Brukes når ingen oppskrift har samme navn – f.eks. lagene i veggen mot startbiblioteket.
  const ORD: [RegExp, RegExp][] = [[/maling av himling/, /maling.*himling|himling.*maling/], [/maling av vegg|sparkling og maling/, /maling.*vegg|sparkling/], [/utvendig maling|beis/, /utvendig maling|beis/], [/gips/, /gips/], [/bindingsverk|stenderverk/, /bindingsverk|stålstender/], [/kledning|panel/, /kledning/], [/lufting|lekt|sløyfe/, /utlekting|lekter|sløyfer/],
    [/vindsperre|vindtett/, /vindsperre/], [/dampsperre/, /dampsperre/], [/utforing/, /utlekting|lekter/], [/\beps\b|\bxps\b|trykkfast/, /eps|xps/], [/isolasjon|isolert|mineralull|glava|rockwool/, /mineralull/], [/åpninger i/, /åpninger i (veggen|innervegg)/], [/gerikt|listverk/, /gerikt|listverk/],
    [/takstein/, /takstein/], [/undertak/, /undertak/], [/takrenne/, /takrenner/], [/nedløp/, /nedløp/], [/parkett/, /parkett/], [/laminat/, /laminat/], [/flis/, /flis/], [/membran/, /membran/], [/sponplate|gulvspon/, /sponplate/],
    [/radonsperre/, /radonsperre/], [/drens/, /drens/], [/terrassebord/, /terrassebord/], [/rekkverk/, /rekkverk/], [/takstol/, /takstoler/]];
  const enhK = (e: string) => { const x = String(e ?? "").toLowerCase().replace(/\s|\./g, ""); return /^(m2|m²|kvm)$/.test(x) ? "m2" : /^(m|lm|m1)$/.test(x) ? "m" : /^(stk|st|pcs)$/.test(x) ? "stk" : x; };
  const opsOrd = (tekst: string, enhet: string): Oppskrift | null => { const t = String(tekst ?? "").toLowerCase(); const ordT = t.split(/[^a-zæøå0-9]+/).filter((w) => w.length > 3 || /^\d{2,}$/.test(w)); const har = (navn: string, w: string) => (/^\d+$/.test(w) ? new RegExp(`(^|[^0-9])${w}([^0-9]|$)`).test(navn) : navn.includes(w)); // tall som hele tall (98 ≠ 198)
    for (const [a, b] of ORD) { if (!a.test(t)) continue; const kand = ops.filter((o) => b.test(o.navn.toLowerCase()) && enhK(o.enhet) === enhK(enhet)); if (!kand.length) continue;
      return kand.map((o) => ({ o, n: ordT.filter((w) => har(o.navn.toLowerCase(), w)).length })).sort((x, y) => y.n - x.n)[0].o; } // flest felles ord (f.eks. «liggende») vinner
    return null; };
  const medOppskrift = (p: Post, o: Oppskrift): Post => ({ ...p, ...perEnhet(o), svinn: o.svinn, oppskriftId: o.id, co2PerEnhet: co2PerEnhet(o), linjer: o.linjer?.length ? o.linjer.map((x) => ({ ...x })) : undefined });
  let fraMal = 0, fraOppskrift = 0, utenKode = 0; const utenMengde: string[] = [];

  // Delene som telles: ikke lag (de ligger i veggen/dekket), glassfasadens deler samles per glassfasade, rom bare til overflater
  // Hjelpeobjekter i tegneprogrammet (bolske operasjoner – «operatør» som skjærer bort andre deler) bygges ikke og tas ikke med
  const HJELP = /operat[øo]r|bolsk|boolean/i; const erHjelp = (e: Element) => HJELP.test(`${e.navn} ${e.type} ${e.kategori} ${e.beskrivelse}`) || Object.entries(e.felt ?? {}).some(([k, v]) => /^(layer|lag|presentationlayer)$/i.test(k) && HJELP.test(String(v ?? "")));
  const hjelpeObj = [...new Set(d.el.filter((e) => e.nivaa !== "lag" && erHjelp(e)).map((e) => `${(e.navn || e.type || e.klasse).trim()}${e.etasje ? ` (${e.etasje})` : ""}`))];
  const deler = d.el.filter((e) => e.nivaa !== "lag" && !/OPENING|ANNOTATION|GRID|SITE|BUILDINGSTOREY|^IFCBUILDING$/.test(e.klasse) && !erHjelp(e));
  type Gr = { top: string; kode2: string; etasje: string; navn: string; el: Element[]; glass?: string; rom?: boolean };
  const grupper = new Map<string, Gr>();
  for (const e of deler) {
    if (e.klasse === "IFCSPACE") { if (!valg.rom || erArealsone(e)) continue; const k = `rom|${e.etasje}|${e.eid}`; grupper.set(k, { top: "29", kode2: "29", etasje: e.etasje, navn: (e.navn || "Rom").trim(), el: [e], rom: true }); continue; }
    const ns = nsKode(e); if (!ns.fraModell) utenKode++; const kode2 = ns.kode.slice(0, 2);
    if (e.delAv) { const k = `glass|${kode2}|${e.etasje}|${e.delAv}`; const g = grupper.get(k) ?? { top: toppAv(kode2), kode2, etasje: e.etasje, navn: e.delAv, el: [], glass: e.delAv }; g.el.push(e); grupper.set(k, g); continue; }
    // Uten type i modellen: kategorien (f.eks. «Fundamenter») og materialet – ikke navnet på hver del, som ofte har et løpenummer
    const navn = typeNavnAv(e); const k = `${kode2}|${e.etasje}|${navn}|${e.klasse.replace(/STANDARDCASE$/, "")}`;
    const g = grupper.get(k) ?? { top: toppAv(kode2), kode2, etasje: e.etasje, navn, el: [] }; g.el.push(e); grupper.set(k, g);
  }
  const ider = (el: Element[]) => el.map((e) => e.globalId).filter(Boolean);
  // Areal: netto (åpninger trukket fra – modellens beste mengde) eller brutto (GrossSideArea/GrossArea fra modellen, åpninger regnet med)
  const arealAv = (e: Element) => { if (!valg.brutto) return Number(e.areal) || 0; const g = Number(prop(e, /WALL/.test(e.klasse) ? ["GrossSideArea"] : /SLAB|ROOF/.test(e.klasse) ? ["GrossArea"] : ["__ingen__"])); return g > 0 ? g : Number(e.areal) || 0; };
  const sum = (el: Element[], f: "areal" | "lengde" | "volum" | "vekt") => el.reduce((n, e) => n + (f === "areal" ? arealAv(e) : Number(e[f]) || 0), 0);
  const bruttoVegg = (e: Element) => Number(prop(e, ["GrossSideArea"])) || Number(e.areal) || 0;
  // Mengden til elementet: etter IFC-klassen (som i 3D-viseren), ellers første mengde som finnes
  const mengdeAv = (el: Element[]): { k: string; v: number } => {
    const kl = el[0]?.klasse ?? ""; const forst = MENGDE_ETTER_KLASSE.find(([re]) => re.test(kl))?.[1]; const rekke = [...(forst ? [forst] : []), "_areal", "_lengde", "_volum"];
    for (const k of rekke) { if (k === "_antall") return { k, v: el.length }; const v = sum(el, k.slice(1) as any); if (v > 0) return { k, v }; } return { k: "_antall", v: el.length }; };
  const alleEtasjer = [...new Set(deler.map((e) => e.etasje))];
  const etasjeOrden = (et: string) => { const i = alleEtasjer.indexOf(et); return i < 0 ? 999 : i; };

  // Element → poster (per enhet av elementet)
  // Elementmalen for typen: flest objekter av typen da malen ble lagret først; mengden regnes i malens enhet (stk = antall, m = lengde, m² = areal …)
  const enhKey = (e: string) => { const x = String(e ?? "").toLowerCase().replace(/\s|\./g, ""); return /^(stk|st|pcs|stykk)$/.test(x) ? "_antall" : /^(m2|m²|kvm)$/.test(x) ? "_areal" : /^(m|lm|m1|meter)$/.test(x) ? "_lengde" : /^(m3|m³)$/.test(x) ? "_volum" : x === "kg" ? "_vekt" : null; };
  const velgMal = (g: Gr): { mal: ElementMal; m: { k: string; v: number } } | null => {
    const k = normNokkel(g.navn); if (!k) return null;
    const kand = maler.filter((x) => (x.ifcNavn ?? []).some((y) => normNokkel(y) === k) || normNokkel(x.navn) === k).sort((a, b) => (b.ifcVekt?.[k] ?? 0) - (a.ifcVekt?.[k] ?? 0));
    for (const x of kand) { const ek = enhKey(x.enhet); if (!ek) continue; let v = ek === "_antall" ? g.el.length : sum(g.el, ek.slice(1) as "areal" | "lengde" | "volum" | "vekt");
      // stk som var mange flere enn objektene da malen ble lagret (f.eks. 32 takstoler på 2 takflater): følger arealet, ellers lengden, av objektene
      const mm = x.modellMaal; if (ek === "_antall" && mm && x.mengde && x.mengde >= 2 * mm.antall + 1) { const a = g.el.reduce((n, e) => n + (Number(e.areal) || 0), 0), l = g.el.reduce((n, e) => n + (Number(e.lengde) || 0), 0);
        const flate = g.el.every((e) => /ROOF|SLAB|WALL|COVERING|PLATE|CURTAINWALL/.test(e.klasse)), linje = g.el.every((e) => /BEAM|MEMBER|RAILING|FOOTING/.test(e.klasse)); // vinduer, dører, søyler o.l. telles som før
        const ny = flate && mm.areal > 0 && a > 0 ? (x.mengde * a) / mm.areal : linje && mm.lengde > 0 && l > 0 ? (x.mengde * l) / mm.lengde : 0; if (ny > 0) v = Math.max(1, Math.round(ny)); }
      if (v > 0) return { mal: x, m: { k: ek, v } }; }
    return null; };
  const elementPoster = (g: Gr, em: number, enhet: string, niva: number, sone: string | null, kodeEl: string, mal: ElementMal | null): Post[] => {
    const ut: Post[] = []; const g3 = ider(g.el); const k3 = g3.length ? { modell: kilde, utvalg: [{ felt: "GlobalId", nokkel: "globalIder", verdi: g3.join(" ") }], mengdeFelt: "", mengdeNavn: "Modellen", mengde: em, hentet: new Date().toISOString() } : null;
    const post = (tekst: string, enh: string, perEl: number, ekstra: Partial<Post> = {}): Post => ({ id: nyId(), niva, kode: kodeEl, tekst, enhet: enh, perElement: Math.round(perEl * 1e9) / 1e9, mengde: r3(perEl * em), ...tomP(), sone, kilde3d: k3, ...ekstra });
    if (g.rom) { const e0 = g.el[0]; const maal = romMaalAv((n) => Number(prop(e0, n)) || 0, e0.areal); const F = maal.gulv || em;
      // Rommaler fra prisbiblioteket (samme romnavn): postene regnes av rommets mål – gulv, himling, vegger eller omkrets
      const har = (m: ElementMal, k: string) => !!m.romMaal && (m.ifcNavn ?? []).some((y) => normNokkel(y) === k); // samme etasje og romnavn først, ellers romnavnet
      const kE = normNokkel(`rom ${g.etasje} ${g.navn}`); const rmE = maler.filter((m) => har(m, kE)); const kR = normNokkel(`rom ${g.navn}`); const rm = rmE.length ? rmE : maler.filter((m) => har(m, kR));
      if (rm.length && F > 0) { fraMal++; for (const m of rm) { const M = maal[m.romMaal!] || 0; if (!(M > 0)) continue;
        for (const x of m.poster) ut.push(post(x.tekst, x.enhet, (x.perElement * M) / F, { kode: x.kode || kodeEl, svinn: x.svinn, timerPerEnhet: x.timerPerEnhet, materiellPerEnhet: x.materiellPerEnhet, uePerEnhet: x.uePerEnhet, utstyrPerEnhet: x.utstyrPerEnhet,
          linjer: x.linjer?.map((l) => ({ ...l })), fag: x.fag ?? null, co2PerEnhet: x.co2PerEnhet ?? null, dim: x.dim ?? null, varenr: x.varenr ?? null, liste: x.liste ?? null, forbruk: x.forbruk ?? null, oppskriftId: x.oppskriftId ?? null, merknad: `Fra elementmalen «${m.navn}» – etter ${ROM_MAAL_NAVN[m.romMaal!]} (${r3(M).toLocaleString("nb-NO")})` })); }
        if (ut.length) return ut; }
      const gulv = maal.gulv || em; const himling = maal.himling || gulv; const veggA = maal.vegg; const omkr = maal.omkrets;
      const vaat = /(^|[^a-zæøå])(bad|baderom|vaskerom|wc|toalett|dusj|våtrom)([^a-zæøå]|$)/i.test(g.navn); // våtrom: flis på veggene
      const medO = (p: Post) => { const o = opsFor(p.tekst); return o ? (fraOppskrift++, { ...medOppskrift(p, o), fag: p.fag }) : p; };
      ut.push(post("Gulv", "m²", 1), medO(post("Maling av himling, 2 strøk", "m²", gulv ? himling / gulv : 1, { fag: "Maler" })));
      if (veggA) ut.push(medO(vaat ? post("Flislegging vegg våtrom", "m²", veggA / (gulv || 1), { fag: "Flislegger" }) : post("Sparkling og maling av vegg, 2 strøk", "m²", veggA / (gulv || 1), { fag: "Maler" }))); if (omkr) ut.push(post("Gulvlister", "m", omkr / (gulv || 1))); // taklister er sjeldne – legges inn selv eller i en rommal
      return ut; }
    if (g.glass) { const ramme = g.el.filter((e) => /MEMBER/.test(e.klasse)); const rl = sum(ramme, "lengde");
      ut.push(post("Glassfelt", "m²", 1)); if (rl > 0 && em > 0) ut.push(post("Rammer og profiler", "m", rl / em)); return ut; }
    // Elementmal: postene per enhet fra malen – men tilleggene modellen kan telle (svill, utforing, omramming, ekstra stendere) tas fra modellen
    if (mal) { fraMal++; const fraModellen = new Map(em > 0 ? tilleggVegg(g.el, lagSum(g.el)).map((t) => [normNokkel(t.tekst), t] as const) : []);
      for (const m of mal.poster) { const t = fraModellen.get(normNokkel(m.tekst)); ut.push(post(m.tekst, m.enhet, t && t.enhet === m.enhet ? t.mengde / em : m.perElement, { ...(t && t.enhet === m.enhet ? { merknad: t.merknad } : {}), kode: m.kode || kodeEl, formel: t && t.enhet === m.enhet ? null : m.formel ?? null, svinn: m.svinn, timerPerEnhet: m.timerPerEnhet, materiellPerEnhet: m.materiellPerEnhet, uePerEnhet: m.uePerEnhet,
      utstyrPerEnhet: m.utstyrPerEnhet, linjer: m.linjer?.map((l) => ({ ...l })), fag: m.fag ?? null, co2PerEnhet: m.co2PerEnhet ?? null, dim: m.dim ?? null, varenr: m.varenr ?? null, liste: m.liste ?? null, forbruk: m.forbruk ?? null, oppskriftId: m.oppskriftId ?? null, })); } return ut; }
    const o = opsFor(g.navn);
    if (o) { fraOppskrift++; ut.push(medOppskrift(post(o.navn, enhet, 1), o)); return ut; }
    // Uten mal eller oppskrift: lagene i vegg/dekke/tak (m² per m²) og tilleggene for vegger (svill, utforing, omramming), ellers én post
    const lagL = lagSum(g.el);
    if (lagL.length && em > 0 && enhet === "m²") { const netto = g.el.reduce((n, e) => n + (Number(e.areal) || 0), 0); const lf = valg.brutto && netto > 0 ? em / netto : 1;
      for (const l of lagL) { const tk = l.tykkelse ? String(l.tykkelse).replace(".", ",") : ""; const tekst = `${l.navn}${tk && !l.navn.includes(tk) && !l.navn.includes(String(l.tykkelse)) ? ` ${tk} mm` : ""}${l.ant > 1 ? ` (${l.ant} lag)` : ""}`; const p = post(tekst, "m²", (l.areal * lf) / em); const o2 = opsFor(l.navn); ut.push(o2 ? (fraOppskrift++, medOppskrift(p, o2)) : p); }
      for (const t of tilleggVegg(g.el, lagL)) { const p = post(t.tekst, t.enhet, t.mengde / em, { merknad: t.merknad }); const o2 = opsFor(t.tekst); ut.push(o2 ? (fraOppskrift++, medOppskrift(p, o2)) : p); }
      return ut;
    }
    ut.push(post(g.navn, enhet, 1)); return ut;
  };

  // Yttervegg med kledning eller panel: utvendig maling/beis med samme flate som kledningen (når elementet ikke har det fra før)
  const medMaling = (g: Gr, ut: Post[]): Post[] => { if (g.kode2 !== "23" || g.rom || g.glass || ut.some((p) => /maling|beis/i.test(p.tekst ?? ""))) return ut;
    const kl = ut.filter((p) => !p.gruppe && /kledning|panel/i.test(p.tekst ?? "") && p.enhet === "m²"); if (!kl.length) return ut;
    const k0 = kl.reduce((a, b) => (Number(b.perElement) > Number(a.perElement) ? b : a)); const tekst = "Utvendig maling eller beis, 2 strøk";
    const p: Post = { ...k0, id: nyId(), tekst, ...tomP(), formel: null, linjer: undefined, varenr: null, liste: null, forbruk: null, oppskriftId: null, dim: null, co2PerEnhet: null, fag: "Maler", merknad: `Samme flate som «${k0.tekst}» – slett posten hvis kledningen kommer ferdigbehandlet` };
    const o = opsFor(tekst); return [...ut, o ? (fraOppskrift++, { ...medOppskrift(p, o), fag: "Maler" }) : p]; };
  // Åpningene i veggene (vinduer og dører) som egen post – arealet, og om det er trukket fra eller regnet med i veggarealet
  const medAapninger = (g: Gr, ut: Post[], em: number, niva: number, sone: string | null, kodeEl: string): Post[] => {
    const vegger = g.el.filter((e) => /WALL/.test(e.klasse) && !e.delAv && e.nivaa !== "lag"); if (!vegger.length || !(em > 0)) return ut;
    const aa = Math.max(0, vegger.reduce((n, e) => n + bruttoVegg(e) - (Number(e.areal) || 0), 0)); const ant = vegger.reduce((n, e) => n + (e.apn?.vinduer ?? 0) + (e.apn?.dorer ?? 0), 0);
    const tekst = "Åpninger i veggen (vinduer og dører)"; if (aa < 0.01 || ut.some((p) => normNokkel(p.tekst) === normNokkel(tekst))) return ut;
    // Timer og materiell fra oppskriften «Åpninger i veggen» i prisbiblioteket: i stk = antall åpninger (omramming, utforing, lister, beslag), i m² = arealet
    const o = opsFor(tekst) ?? opsFor("Åpninger i veggen"); const iStk = o ? enhKey(o.enhet) === "_antall" : ant > 0; const mengde = iStk ? ant : r3(aa); if (!(mengde > 0)) return ut;
    const p: Post = { id: nyId(), niva, kode: kodeEl, tekst, enhet: iStk ? "stk" : "m²", perElement: Math.round((mengde / em) * 1e9) / 1e9, mengde, ...tomP(), sone, kilde3d: ut.find((x) => x.kilde3d)?.kilde3d ?? null,
      merknad: `Fra modellen: ${ant ? `${ant} åpninger, ` : ""}${r3(aa).toLocaleString("nb-NO")} m² – ${valg.brutto ? "regnet med i veggarealet (brutto)" : "trukket fra veggarealet (netto)"}${o ? "" : " – legg inn oppskriften «Åpninger i veggen» i prisbiblioteket for timer og materiell"}` };
    return [...ut, o ? (fraOppskrift++, medOppskrift(p, o)) : p];
  };
  const brukFelles = valg.felles && !mal && !valg.fasteFraBib; // med malkalkyle kommer felleskostnader, rigg, VVS og elektro derfra

  // Rekkefølgen: bygningsdel → (installasjonsgruppe) → etasje → element
  const toppOrden = (k: string) => (k === "10" ? 0 : k === "11" ? 1 : Number(k));
  const topper = [...new Set([...grupper.values()].map((g) => g.top))].sort((a, b) => toppOrden(a) - toppOrden(b));
  const poster: Post[] = []; let elementer = 0;
  // Felleskostnader og rigg øverst – stillas fra arealet på ytterveggene
  if (brukFelles) {
    const ytter = [...grupper.values()].filter((g) => g.kode2 === "23" && !g.rom).flatMap((g) => g.el.filter((e) => /WALL/.test(e.klasse))); const stillas = r3(ytter.reduce((n, e) => n + bruttoVegg(e), 0)); // stillas: hele fasaden (brutto)
    poster.push(gruppe(0, "10", DEL_NAVN["10"]));
    for (const t of ["Prosjektering", "Prosjektledelse", "Byggesøknad og ansvarsrett", "Kalkulasjon"]) poster.push({ id: nyId(), niva: 1, kode: "10", tekst: t, enhet: "RS", mengde: 1, ...tomP() });
    poster.push(gruppe(0, "11", DEL_NAVN["11"]));
    poster.push({ id: nyId(), niva: 1, kode: "11", tekst: "Rigg og drift", enhet: "RS", mengde: 1, ...tomP() });
    poster.push({ id: nyId(), niva: 1, kode: "11", tekst: "Stillas", enhet: "m²", mengde: stillas || 0, ...tomP(), merknad: stillas ? `Fra modellen: arealet på ytterveggene (${stillas.toLocaleString("nb-NO")} m²)` : "Fyll inn" });
    for (const [t, e] of [["Avfallscontainer", "stk"], ["Byggjerde", "dag"], ["Frakt", "RS"]] as const) poster.push({ id: nyId(), niva: 1, kode: "11", tekst: t, enhet: e, mengde: e === "RS" ? 1 : 0, ...tomP() });
  }
  for (const top of topper) {
    poster.push(gruppe(0, top, DEL_NAVN[top] ?? `Bygningsdel ${top}`));
    const iTop = [...grupper.values()].filter((g) => g.top === top);
    const under = top.endsWith("0") && top !== "20" ? [...new Set(iTop.map((g) => g.kode2))].sort() : [top]; // installasjoner: én undergruppe per bygningsdel (31 Sanitær …)
    for (const k2 of under) {
      const iK = iTop.filter((g) => g.kode2 === k2); let n0 = 1;
      if (under.length > 1 || k2 !== top) { poster.push(gruppe(1, k2, DEL_NAVN[k2] ?? k2)); n0 = 2; }
      const etasjer = [...new Set(iK.map((g) => g.etasje))].sort((a, b) => etasjeOrden(a) - etasjeOrden(b));
      for (const et of etasjer) {
        const iE = iK.filter((g) => g.etasje === et).sort((a, b) => (a.rom ? 1 : 0) - (b.rom ? 1 : 0) || a.navn.localeCompare(b.navn, "nb", { numeric: true }));
        let n1 = n0; if (valg.etasjeGrupper && etasjer.length > 1 && et) { poster.push(gruppe(n0, k2, et, et)); n1 = n0 + 1; }
        for (const g of iE) {
          const vm = g.rom || g.glass ? null : velgMal(g);
          const m = vm ? vm.m : g.rom ? { k: "_areal", v: Number(prop(g.el[0], ["NetFloorArea", "GrossFloorArea", "Netto gulvareal", "Area"])) || sum(g.el, "areal") } : g.glass ? { k: "_areal", v: sum(g.el.filter((e) => /PLATE/.test(e.klasse)), "areal") } : mengdeAv(g.el);
          const enhet = vm ? vm.mal.enhet : ENH[m.k] ?? "stk"; if (!(m.v > 0)) { utenMengde.push(`${g.navn}${g.etasje ? ` (${g.etasje})` : ""}`); continue; }
          const kodeEl = g.rom ? "29" : nsKode(g.el[0]).kode; const navnEl = g.rom ? `Rom: ${g.navn}` : g.navn; const sone = et || null; elementer++;
          poster.push({ id: nyId(), niva: n1, gruppe: true, element: true, kode: kodeEl, tekst: navnEl, enhet, mengde: r3(m.v), ...tomP(), sone, ifc: ider(g.el).length ? { ref: g.navn, guider: ider(g.el) } : null,
            merknad: g.el[0]?.lag?.length > 1 ? `Oppbygging: ${g.el[0].lag.map((l) => `${l.navn}${l.tykkelse ? ` ${String(l.tykkelse).replace(".", ",")} mm` : ""}`).join(" · ")}` : undefined });
          for (const p of medAapninger(g, medMaling(g, elementPoster(g, r3(m.v), enhet, n1 + 1, sone, kodeEl, vm?.mal ?? null)), r3(m.v), n1 + 1, sone, kodeEl)) poster.push(p);
        }
      }
    }
  }
  // VVS og elektro som underentreprise (som i SmartKalk), med det modellen har under seg
  if (brukFelles) for (const [k, t] of [["30", "VVS-arbeider (underentreprenør)"], ["40", "Elektroarbeider (underentreprenør)"]] as const) {
    let gi = poster.findIndex((p) => p.gruppe && p.niva === 0 && p.kode === k); if (gi < 0) { poster.push(gruppe(0, k, DEL_NAVN[k])); gi = poster.length - 1; }
    poster.splice(gi + 1, 0, { id: nyId(), niva: 1, kode: k, tekst: t, enhet: "RS", mengde: 1, ...tomP() });
  }
  // Faste poster fra malkalkylen inn i riktig bygningsdel
  // Faste elementmaler fra prisbiblioteket: det som ikke finnes i modellen, med standard mengde – merket så mengdene kontrolleres
  const fasteBib = (): Post[] => { const l = valg.fasteFraBib ? maler.filter((m) => m.fast) : []; if (!l.length) return []; const ut: Post[] = []; const etterDel = new Map<string, ElementMal[]>();
    for (const m of l) { const k2 = String(m.kode ?? "").replace(/\D/g, "").slice(0, 2) || "29"; etterDel.set(k2, [...(etterDel.get(k2) ?? []), m]); }
    for (const [k2, ml] of etterDel) { ut.push(gruppe(0, k2, DEL_NAVN[k2] ?? `Bygningsdel ${k2}`));
      for (const m of ml) { const em = Number(m.mengde) || 1; ut.push({ id: nyId(), niva: 1, gruppe: true, element: true, kode: m.kode ?? k2, tekst: m.navn, enhet: m.enhet, mengde: em, ...tomP() });
        for (const x of m.poster) ut.push({ id: nyId(), niva: 2, ...tomP(), kode: x.kode || m.kode || k2, tekst: x.tekst, enhet: x.enhet, perElement: x.perElement, formel: x.formel ?? null, mengde: r3(x.perElement * em), svinn: x.svinn, timerPerEnhet: x.timerPerEnhet,
          materiellPerEnhet: x.materiellPerEnhet, uePerEnhet: x.uePerEnhet, utstyrPerEnhet: x.utstyrPerEnhet, linjer: x.linjer?.map((y) => ({ ...y })), fag: x.fag ?? null, co2PerEnhet: x.co2PerEnhet ?? null, dim: x.dim ?? null, varenr: x.varenr ?? null, liste: x.liste ?? null, forbruk: x.forbruk ?? null, oppskriftId: x.oppskriftId ?? null, fraMal: "prisbiblioteket" }); } }
    return ut; };
  const faste = mal ? fastePoster(mal.data, mal.navn) : fasteBib(); if (faste.length) { const samlet = slaaSammen(poster, faste); poster.splice(0, poster.length, ...samlet); }
  // Fag på alle postene (malens fag beholdes), og priser fra prisbiblioteket på poster uten pris
  const del0 = (i: number) => { for (let j = i; j >= 0; j--) if (poster[j].gruppe && poster[j].niva === 0) return poster[j].kode; return ""; };
  for (let i = 0; i < poster.length; i++) { let p = poster[i]; if (p.gruppe) continue;
    if (!p.oppskriftId && !p.timerPerEnhet && !p.materiellPerEnhet && !p.uePerEnhet && !p.utstyrPerEnhet && !p.linjer?.length) { const o = opsFor(p.tekst); const oo = o ?? opsOrd(p.tekst, p.enhet); if (oo) { p = { ...medOppskrift(p, oo), ...(o ? {} : { merknad: `${p.merknad ? `${p.merknad} · ` : ""}Timer og svinn fra «${oo.navn}» i prisbiblioteket (koblet på stikkord – kontroller)` }) }; fraOppskrift++; } }
    poster[i] = { ...p, fag: rettFag(p, del0(i)) }; } // gammelt gjettet fag (også fra elementmalene) rettes, fag satt for hånd beholdes
  return { poster, elementer, poster_: poster.filter((p) => !p.gruppe).length, fraMal, fraOppskrift, utenKode, utenMengde, deler: deler.length, faste: faste.filter((p) => !p.gruppe).length, hjelpeObj };
}

// Dialogen: navn og tre valg – resten skjer automatisk. «Flere valg» åpner den gamle «Send alle til kalkyle».
export default function LagIfcKalkyle({ data, kilde, lukk, ferdig, flereValg }: { data: KData; kilde: string; lukk: () => void; ferdig?: (id: string) => void; flereValg?: () => void }) {
  const [bib, setBib] = useState<Bibliotek | null>(null); const [navn, setNavn] = useState(kilde.replace(/\.ifc$/i, ""));
  const harRom = useMemo(() => data.el.some((e) => e.klasse === "IFCSPACE"), [data]);
  const [valg, setValg] = useState<IfcValg>({ etasjeGrupper: true, felles: true, rom: harRom, brutto: false });
  const [kalkyler, setKalkyler] = useState<{ id: string; navn: string; prosjekt: string }[]>([]); const [malId, setMalId] = useState(""); const [mal, setMal] = useState<{ navn: string; data: KalkyleData } | null>(null);
  useEffect(() => { api("/kalkyle/mine").then((r: Response) => (r.ok ? r.json() : [])).then((x: any) => setKalkyler(Array.isArray(x) ? x : [])).catch(() => {}); }, []);
  useEffect(() => { if (bib?.elementer?.some((m) => m.fast)) setMalId((x) => x || "bib"); }, [bib]);
  useEffect(() => { setMal(null); if (!malId || malId === "bib") return; api(`/kalkyle/${malId}`).then((r: Response) => (r.ok ? r.json() : null)).then((x: any) => x?.data && setMal({ navn: x.navn, data: x.data })).catch(() => {}); }, [malId]); const [jobber, setJobber] = useState(false); const [feil, setFeil] = useState("");
  useEffect(() => { api(bibUrl()).then((r) => (r.ok ? r.json() : null)).then((x) => setBib(x?.data ?? { oppskrifter: [] })).catch(() => setBib({ oppskrifter: [] })); }, []);
  const res = useMemo(() => (bib && (!malId || malId === "bib" || mal) ? byggFraIfc(data, bib, kilde, { ...valg, fasteFraBib: malId === "bib" }, malId === "bib" ? null : mal) : null), [bib, data, kilde, valg, malId, mal]);
  const lag = async () => {
    if (!res || !navn.trim()) return; setJobber(true); setFeil("");
    try {
      const pl = await api("/prosjekter").then((r) => (r.ok ? r.json() : [])).catch(() => []); const hoved = (pl as any[]).find((x) => x.erMal);
      if (!hoved) { setFeil("Kalkylene lagres i firmaets Hovedprosjekt, som ikke finnes ennå. Åpne Kalkyle i hovedmenyen og opprett det der først."); return; }
      const a = await api(`/kalkyle/prosjekt/${hoved.id}`, { method: "POST", body: JSON.stringify({ navn: navn.trim(), struktur: "ns3451" }) }); const x = await a.json().catch(() => ({}));
      if (!a.ok || !x.id) { setFeil(x.feil ?? "Kunne ikke lage kalkylen"); return; }
      const m0 = malId !== "bib" ? mal?.data : null; const oppsettFra = m0 ? { timesats: m0.timesats, paslag: { ...m0.paslag }, rigg: m0.rigg, risiko: m0.risiko, fortjeneste: m0.fortjeneste, mva: m0.mva, tidstillegg: m0.tidstillegg ?? 0, byggtype: m0.byggtype ?? null } : bib?.oppsett ? { ...bib.oppsett, paslag: { ...bib.oppsett.paslag } } : {}; // oppsettet følger malkalkylen
      const soner = arealSoner(data.el); const vegger = yttervegger(data.el); const utenom = soner.filter((x) => BTA_UTENOM(x.navn)).map((x) => x.navn);
      const btaSone = btaFraSoner(soner); const btaB = btaSone ? null : btaBeregnet(soner, vegger, utenom); const btaM = btaSone ?? btaB?.bta ?? null; // BTA-sone i modellen, ellers regnet ut (BRA + yttervegger)
      const dta = medMengder({ ...tomKalkyle("ns3451"), ...oppsettFra, ...(btaM ? { bta: btaM } : {}), arealer: soner.length ? soner : null, btaGrunnlag: soner.length ? { vegger, utenom, fra: btaSone ? "sone" : "beregnet" } : null, poster: res.poster, kilde: `Fra modellen ${kilde} (${new Date().toLocaleDateString("nb-NO")})${mal ? ` med faste poster og oppsett fra «${mal.navn}»` : ""}` });
      const b = await api(`/kalkyle/${x.id}`, { method: "PUT", body: JSON.stringify({ navn: navn.trim(), data: dta }) }); if (!b.ok) { setFeil("Kalkylen ble laget, men innholdet kunne ikke lagres."); return; }
      const mf = await knyttModell(x.id, kilde); if (mf) alert(mf); lukk(); ferdig?.(x.id);
    } finally { setJobber(false); }
  };
  const kryss = (k: keyof IfcValg, tekst: string, hint?: string) => <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}><input type="checkbox" checked={valg[k]} onChange={(e) => setValg({ ...valg, [k]: e.target.checked })} style={{ marginTop: 2 }} /><span>{tekst}{hint && <span style={{ display: "block", color: "var(--text-muted)", fontSize: 12 }}>{hint}</span>}</span></label>;
  return <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 900, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={lukk}>
    <div className="card" style={{ width: "min(620px, 94vw)", margin: 0, display: "grid", gap: 12, boxSizing: "border-box" }} onClick={(e) => e.stopPropagation()}>
      <b style={{ fontSize: 16 }}>🧮 Ny kalkyle fra modellen</b>
      {bib && !(bib.oppskrifter ?? []).length && !(bib.elementer ?? []).length && <div style={{ fontSize: 13, padding: "8px 10px", borderRadius: 8, background: "rgba(234,179,8,.14)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ flex: 1, minWidth: 240 }}>Prisbiblioteket er tomt – postene får ingen timer eller priser. Legg inn startpakken (oppskrifter og elementmaler med timer og svinn, uten priser), så får postene timer med en gang.</span>
        <button className="secondary" onClick={async () => { const r0 = await api(bibUrl()); const x = await r0.json().catch(() => ({})); if (!x.kanEndre) { alert("Bare eier og admin kan legge inn i prisbiblioteket."); return; }
          const { ny, deler } = flettStart(x.data ?? { oppskrifter: [] }, await hentStartpakke()); if (!deler.length) { alert("Startbiblioteket ligger allerede inne."); return; }
          const p2 = await api(bibUrl(), { method: "PUT", body: JSON.stringify({ data: ny }) }); if (!p2.ok) { alert("Kunne ikke lagre i prisbiblioteket"); return; } setBib(ny); }}>＋ Legg inn startpakken</button></div>}
      <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Satt opp som en kalkulatør gjør: bygningsdel (NS 3451) → etasje → element med mengde, og postene under elementet med varer og timer fra prisbiblioteket. Hver post får fag.</span>
      <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Navn på kalkylen<input value={navn} onChange={(e) => setNavn(e.target.value)} /></label>
      {kryss("etasjeGrupper", "Etasjene som egne grupper under bygningsdelen", "Etasjen blir også sonen på postene (timeverk og fordeling per etasje).")}
      <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Veggarealer<select value={valg.brutto ? "brutto" : "netto"} onChange={(e) => setValg({ ...valg, brutto: e.target.value === "brutto" })}>
        <option value="netto">Netto – vinduer og dører trukket fra (åpningene som egen post)</option><option value="brutto">Brutto – vinduer og dører regnet med (åpningene som egen post)</option></select></label>
      <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Det som ikke finnes i modellen (felleskostnader, rigg, VVS, elektro, kjøkken, romoverflater …)<select value={malId} onChange={(e) => setMalId(e.target.value)}>
        {bib?.elementer?.some((m) => m.fast) && <option value="bib">Fra prisbiblioteket – faste elementmaler ({bib.elementer.filter((m) => m.fast).length})</option>}<option value="">Vår standard – tomme poster for felleskostnader, rigg, VVS og elektro</option>{kalkyler.map((x) => <option key={x.id} value={x.id}>Fra kalkylen «{x.navn}» ({x.prosjekt})</option>)}</select>
        {malId === "bib" && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Elementmalene i prisbiblioteket som ikke er koblet til modellen kommer med sin standard mengde – de merkes, så mengdene kontrolleres (Kontroll-fanen).{bib?.oppsett ? " Timesats, påslag og tidstillegg fra standardoppsettet." : ""}</span>}
        {malId && malId !== "bib" && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Elementene i kalkylen som ikke er koblet til modellen kopieres inn med mengdene sine – de merkes, så mengdene kontrolleres (Kontroll-fanen). Timesats, påslag og tidstillegg hentes også derfra.</span>}</label>
      {!malId && kryss("felles", "Felleskostnader, rigg, VVS og elektro", "10 Felleskostnader og 11 Rigg øverst (stillas fra ytterveggene), VVS og elektro som underentreprise.")}
      {harRom && kryss("rom", "Overflater per rom (gulv, himling, vegger, lister)", "Fra rommene i modellen – under 29 Andre bygningsmessige deler. Arealsoner (BRA, BTA, boenhet) tas ikke med.")}
      {!res ? <span>{malId && !mal ? "Henter malkalkylen …" : "Leser prisbiblioteket …"}</span> : <div style={{ fontSize: 13, background: "rgba(37,99,235,.06)", borderRadius: 8, padding: "8px 10px", display: "grid", gap: 3 }}>
        <span><b>{res.elementer}</b> elementer og <b>{res.poster_}</b> poster fra {res.deler} deler i modellen.</span>
        {res.faste > 0 && <span><b>{res.faste}</b> faste poster fra {malId === "bib" ? "prisbiblioteket" : `«${mal?.navn}»`} – kontroller mengdene.</span>}
        <span>{res.fraMal ? <><b>{res.fraMal}</b> elementer fra elementmaler, </> : null}<b>{res.fraOppskrift}</b> poster med pris fra prisbiblioteket{!res.fraMal && !res.fraOppskrift ? " – legg inn priser etterpå, eller lagre elementer som maler" : ""}.</span>
        {res.utenKode > 0 && <span style={{ color: "#b45309" }}>⚠ {res.utenKode} deler mangler NS 3451 i modellen – bygningsdelen er satt ut fra IFC-klassen (og om delen er utvendig).</span>}
        {res.hjelpeObj.length > 0 && <span style={{ color: "var(--text-muted)" }} title={res.hjelpeObj.join("\n")}>{res.hjelpeObj.length} hjelpeobjekter fra tegneprogrammet (bolske operasjoner) er ikke tatt med: {res.hjelpeObj.slice(0, 4).join(", ")}{res.hjelpeObj.length > 4 ? " …" : ""}</span>}
        {res.utenMengde.length > 0 && <span style={{ color: "#b45309" }}>⚠ {res.utenMengde.length} typer har ingen mengde i modellen og er ikke tatt med: {res.utenMengde.slice(0, 6).join(", ")}{res.utenMengde.length > 6 ? " …" : ""}</span>}
      </div>}
      {feil && <span style={{ color: "#dc2626", fontSize: 13 }}>{feil}</span>}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {flereValg && <button className="secondary" onClick={flereValg} title="Velg selv gruppering, mengde og lag for lag (som «Send alle til kalkyle»)">Flere valg …</button>}
        <span style={{ flex: 1 }} /><button className="secondary" onClick={lukk}>Avbryt</button>
        <button disabled={jobber || !res || !navn.trim()} onClick={lag}>{jobber ? "Lager kalkylen …" : "Lag kalkylen"}</button></div>
    </div></div>;
}

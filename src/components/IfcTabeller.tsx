// Mengder og dør- og vindusskjema fra en IFC-modell i 3D-viseren.
// Alt leses i nettleseren fra modellen som allerede er åpen (web-ifc): egenskapssett (også fra typen), mengder (Qto),
// materialer, etasjer og typer. Enheter i fila (mm eller m) regnes om til m / m² / m³, og bredde/høyde på dører og vinduer til mm.
// Klikk på en rad markerer delene i 3D. Excel og PDF lages på serveren (samme oppsett som andre rapporter, med firmalogo).
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as WebIFC from "web-ifc";
import { api } from "../api";
import { GID, erLinear, dimTekst, type IfcTilgang } from "./Modell3D";
import Kontroll from "./Kontroll";
const LagIfcKalkyle = lazy(() => import("./IfcKalkyle")); // ny kalkyle fra modellen (lastes bare når den brukes)

type Verdi = string | number;
type Enhet = "m" | "m²" | "m³" | "kg" | "stk" | "mm" | "";
export type Element = {
  eid: number; klasse: string; kategori: string; type: string; etasje: string; navn: string; merke: string; beskrivelse: string; materiale: string;
  fag: string; bygningsdel: string; ns: boolean; lag: { navn: string; tykkelse: number | null; areal?: number | null }[]; modell: string; modellfag: string;
  globalId: string; operasjon: string; bredde: number | null; hoyde: number | null;
  lengde: number | null; areal: number | null; volum: number | null; vekt: number | null; felt: Record<string, Verdi>;
  delAv: string; // glassfasaden rammen eller feltet hører til (tom for alt annet)
  nivaa: string; // «lag» = lag i en vegg/et dekke (IfcBuildingElementPart), «med lag» = vegg/dekke som også er delt i lag, ellers tom
  dimensjon?: string; stk?: { t: number; b: number; l: number; v: number }[]; // regnet ut fra formen: «48×198» for bjelker/lekter, «Sammensatt (n deler)» for elementer
  beregnet: string[]; // mengder som ikke står i fila, men er regnet ut av oss (f.eks. «volum fra 3D-geometrien»)
  apn?: { vinduer: number; dorer: number; tomme: number; omkrets: number }; // åpninger i veggen (fra fila): antall og omkrets i meter (vindu 2×(b+h), dør 2×h+b)
  knute?: { ender: number; tkryss: number }; // koblinger til andre vegger (fra fila): hjørner/skjøter og T-kryss
};
type Data = { el: Element[]; enh: Record<string, Enhet>; tallFelt: string[]; tekstFelt: string[] };
export type KData = Data;

// Fag: NS 3451 (bygningsdelstabellen) når modellen er klassifisert – ellers ut fra IFC-klassen
const NS_HOVED: Record<string, string> = { "2": "Bygning", "3": "VVS", "4": "Elkraft", "5": "Tele og automatisering", "6": "Andre installasjoner", "7": "Utendørs" };
const NS_DEL: Record<string, string> = {
  "21": "Grunn og fundamenter", "22": "Bæresystemer", "23": "Yttervegger", "24": "Innervegger", "25": "Dekker", "26": "Yttertak", "27": "Fast inventar", "28": "Trapper, balkonger m.m.", "29": "Andre bygningsmessige deler",
  "31": "Sanitær", "32": "Varme", "33": "Brannslukking", "34": "Gass og trykkluft", "35": "Prosesskjøling", "36": "Luftbehandling", "37": "Komfortkjøling", "38": "Vannbehandling", "39": "Andre VVS-installasjoner",
  "41": "Basisinstallasjoner for elkraft", "42": "Høyspent forsyning", "43": "Lavspent forsyning", "44": "Lys", "45": "Elvarme", "46": "Reservekraft", "49": "Andre elkraftinstallasjoner",
  "51": "Basisinstallasjoner for tele og automatisering", "52": "Integrert kommunikasjon", "53": "Telefoni og personsøking", "54": "Alarm- og signalsystemer", "55": "Lyd- og bildesystemer", "56": "Automatisering", "57": "Instrumentering", "59": "Andre installasjoner for tele og automatisering",
  "61": "Prefabrikkerte rom", "62": "Person- og varetransport", "63": "Transportanlegg for småvarer", "64": "Sceneteknisk utstyr", "65": "Avfall og støvsuging", "66": "Fastmontert spesialutrustning", "67": "Løs spesialutrustning", "69": "Andre tekniske installasjoner",
  "71": "Bearbeidet terreng", "72": "Utendørs konstruksjoner", "73": "Utendørs VVS", "74": "Utendørs elkraft", "75": "Utendørs tele og automatisering", "76": "Veier og plasser", "77": "Parker og hager", "78": "Utendørs infrastruktur", "79": "Andre utendørs anlegg",
};
const fagNavn = (siffer: string) => (NS_HOVED[siffer] ? `${siffer} ${NS_HOVED[siffer]}` : "");
function fagFraKlasse(k: string): string {
  if (k === "IFCSPACE") return "Rom";
  if (/^IFC(FLOW|PIPE|DUCT|AIRTERMINAL|AIRTOAIR|SANITARY|VALVE|PUMP|FAN|BOILER|TANK|COIL|CHILLER|COOLING|HEATEXCHANGER|HUMIDIFIER|EVAPORAT|CONDENSER|COMPRESSOR|DAMPER|FILTER|FIRESUPPRESSION|SPACEHEATER|UNITARYEQUIPMENT|WASTETERMINAL|INTERCEPTOR|STACKTERMINAL|BURNER|MEDICALDEVICE|ENERGYCONVERSION|DISTRIBUTIONCHAMBER|FLOWMETER|DUCT)/.test(k)) return fagNavn("3");
  if (/^IFC(CABLE|LIGHTFIXTURE|LAMP|ELECTRIC|OUTLET|SWITCHINGDEVICE|PROTECTIVEDEVICE|JUNCTIONBOX|TRANSFORMER|MOTORCONNECTION|SOLARDEVICE)/.test(k)) return fagNavn("4");
  if (/^IFC(ALARM|SENSOR|ACTUATOR|CONTROLLER|COMMUNICATIONSAPPLIANCE|AUDIOVISUAL|UNITARYCONTROL|FLOWINSTRUMENT)/.test(k)) return fagNavn("5");
  if (/^IFC(TRANSPORTELEMENT)/.test(k)) return fagNavn("6");
  if (/^IFC(GEOGRAPHICELEMENT|CIVILELEMENT)/.test(k)) return fagNavn("7");
  return fagNavn("2");
}
const MODELLFAG = /(^|[^A-Za-z])(ARK|IARK|LARK|RIB|RIBr|RIBR|RIV|RIVv|RIVr|RIE|RIEn|RIG|RIAku|RIBfy|RIByfy)(?=[^A-Za-z]|$)/;

const IFC_NAVN = new Map<number, string>(Object.entries(WebIFC).filter(([k, v]) => k.startsWith("IFC") && typeof v === "number").map(([k, v]) => [v as number, k]));
const v = (x: any): any => (x == null ? null : typeof x === "object" ? ("value" in x ? v(x.value) : null) : x);
const norm = (x: any): Verdi | null => {
  if (x == null || x === "") return null;
  if (x === true || x === "T" || x === ".T.") return "Ja"; if (x === false || x === "F" || x === ".F.") return "Nei";
  if (typeof x === "number") return isFinite(x) ? x : null; return String(x).trim() || null;
};
const fmt = (n: number, d = 2) => n.toLocaleString("nb-NO", { maximumFractionDigits: d, minimumFractionDigits: 0 });
const visVerdi = (x: Verdi | null | undefined, e?: Enhet) => (x == null || x === "" ? "" : typeof x === "number" ? (e === "mm" || e === "stk" ? fmt(x, 0) : fmt(x, 3)) : x);
const propNavn = (k: string) => k.split(" › ").pop() ?? k;
// NS 3451-kode fra en egenskap (Archicad: «BIM Data › NS 3451 Bygningsdelstabell» = «231»), brukt når modellen ikke har IFC-klassifisering
function nsFraEgenskap(felt: Record<string, Verdi>): string {
  for (const [k, x] of Object.entries(felt)) { if (x == null || !/ns\s*-?\s*3451/i.test(propNavn(k))) continue; const m = /^\s*(\d{2,3})/.exec(String(x)); if (m && /^[2-7]/.test(m[1])) return m[1]; }
  return "";
}

// Enheter: bare de prosjektet faktisk bruker (IfcProject → IfcUnitAssignment). Fila kan ha flere lengdeenheter
// (f.eks. mm, m og dm) til andre formål – de skal ikke brukes. Faktor til meter, kvadratmeter og kubikkmeter, og lengde til millimeter.
function enheter(a: any, id: number) {
  const f = { len: 1, area: 1, vol: 1, mm: 1000 };
  const liste = (x: any): number[] => (x?.Units ?? []).map((u: any) => u?.value).filter((n: any) => n != null);
  let ider: number[] = [];
  try { const p = a.GetLineIDsWithType(id, WebIFC.IFCPROJECT); if (p.size()) { const ua = a.GetLine(id, p.get(0))?.UnitsInContext?.value; if (ua != null) ider = liste(a.GetLine(id, ua)); } } catch { /* uten prosjekt */ }
  if (!ider.length) try { const u = a.GetLineIDsWithType(id, WebIFC.IFCUNITASSIGNMENT); if (u.size()) ider = liste(a.GetLine(id, u.get(0))); } catch { /* uten enhetsoppsett */ }
  if (!ider.length) try { const u = a.GetLineIDsWithType(id, WebIFC.IFCSIUNIT); for (let i = 0; i < u.size(); i++) ider.push(u.get(i)); } catch { /* standard: meter */ }
  const sett = new Set<string>();
  for (const uid of ider) {
    try {
      if (a.GetLineType(id, uid) !== WebIFC.IFCSIUNIT) continue;
      const u = a.GetLine(id, uid); const t = String(v(u?.UnitType) ?? ""); const p = String(v(u?.Prefix) ?? "");
      if (sett.has(t)) continue; sett.add(t); // første enhet av hver sort gjelder
      const k = p === "MILLI" ? 1e-3 : p === "CENTI" ? 1e-2 : p === "DECI" ? 1e-1 : p === "KILO" ? 1e3 : 1;
      if (t === "LENGTHUNIT") { f.len = k; f.mm = k * 1000; } else if (t === "AREAUNIT") f.area = k * k; else if (t === "VOLUMEUNIT") f.vol = k * k * k;
    } catch { /* ukjent enhet */ }
  }
  return f;
}
type Faktor = ReturnType<typeof enheter>;
function lesSett(ps: any, f: Faktor, ut: Record<string, Verdi>, enh: Record<string, Enhet>) {
  const sn = String(v(ps?.Name) ?? "Egenskaper");
  for (const pr of ps?.HasProperties ?? []) {
    const n = String(v(pr?.Name) ?? ""); if (!n) continue;
    let x: any = v(pr?.NominalValue);
    if (x == null && Array.isArray(pr?.EnumerationValues)) x = pr.EnumerationValues.map(v).filter((y: any) => y != null).join(", ");
    const lbl = String(pr?.NominalValue?.label ?? pr?.NominalValue?.name ?? "").toUpperCase(); let e: Enhet = "";
    if (typeof x === "number") { if (lbl.includes("LENGTHMEASURE")) { x *= f.len; e = "m"; } else if (lbl.includes("AREAMEASURE")) { x *= f.area; e = "m²"; } else if (lbl.includes("VOLUMEMEASURE")) { x *= f.vol; e = "m³"; } }
    const y = norm(x); if (y == null) continue; const k = `${sn} › ${n}`; ut[k] = y; if (e) enh[k] = e;
  }
  for (const q of ps?.Quantities ?? []) {
    const n = String(v(q?.Name) ?? ""); if (!n) continue; let x: any = null, e: Enhet = "";
    if (q.LengthValue != null) { x = Number(v(q.LengthValue)) * f.len; e = "m"; } else if (q.AreaValue != null) { x = Number(v(q.AreaValue)) * f.area; e = "m²"; }
    else if (q.VolumeValue != null) { x = Number(v(q.VolumeValue)) * f.vol; e = "m³"; } else if (q.WeightValue != null) { x = Number(v(q.WeightValue)); e = "kg"; } else if (q.CountValue != null) { x = Number(v(q.CountValue)); e = "stk"; }
    if (typeof x !== "number" || !isFinite(x)) continue; const k = `${sn} › ${n}`; ut[k] = x; enh[k] = e;
  }
}
// Materialer: navn, og tykkelse per lag (mm) når det er et lagoppbygd materiale (vegg, dekke, tak)
function matLag(m: any, mm: number, d = 0): { navn: string; tykkelse: number | null }[] {
  if (!m || d > 6) return []; const ut: { navn: string; tykkelse: number | null }[] = [];
  if (m.ForLayerSet) ut.push(...matLag(m.ForLayerSet, mm, d + 1)); if (m.ForProfileSet) ut.push(...matLag(m.ForProfileSet, mm, d + 1));
  for (const l of m.MaterialLayers ?? []) { const n = l?.Material ? matLag(l.Material, mm, d + 1)[0]?.navn : String(v(l?.Name) ?? ""); const t = Number(v(l?.LayerThickness));
    if (n) ut.push({ navn: n, tykkelse: isFinite(t) && t > 0 ? Math.round(t * mm * 10) / 10 : null }); }
  for (const x of m.Materials ?? []) ut.push(...matLag(x, mm, d + 1));
  for (const x of m.MaterialConstituents ?? []) ut.push(...matLag(x?.Material, mm, d + 1));
  for (const x of m.MaterialProfiles ?? []) ut.push(...matLag(x?.Material, mm, d + 1));
  if (!ut.length && v(m.Name)) ut.push({ navn: String(v(m.Name)), tykkelse: null });
  return ut;
}
const SLAG: Record<string, string> = {
  SINGLE_SWING_LEFT: "Enkel, slag venstre", SINGLE_SWING_RIGHT: "Enkel, slag høyre", DOUBLE_DOOR_SINGLE_SWING: "Dobbel dør", DOUBLE_SWING_LEFT: "Pendel, venstre", DOUBLE_SWING_RIGHT: "Pendel, høyre",
  DOUBLE_DOOR_DOUBLE_SWING: "Dobbel pendeldør", SLIDING_TO_LEFT: "Skyvedør mot venstre", SLIDING_TO_RIGHT: "Skyvedør mot høyre", DOUBLE_DOOR_SLIDING: "Dobbel skyvedør", FOLDING_TO_LEFT: "Foldedør mot venstre",
  FOLDING_TO_RIGHT: "Foldedør mot høyre", DOUBLE_DOOR_FOLDING: "Dobbel foldedør", REVOLVING: "Karuselldør", ROLLINGUP: "Rulleport", SWING_FIXED_LEFT: "Slag + fast felt venstre", SWING_FIXED_RIGHT: "Slag + fast felt høyre",
  SINGLE_PANEL: "Ett felt", DOUBLE_PANEL_VERTICAL: "To felt (loddrett)", DOUBLE_PANEL_HORIZONTAL: "To felt (vannrett)", TRIPLE_PANEL_VERTICAL: "Tre felt (loddrett)", TRIPLE_PANEL_HORIZONTAL: "Tre felt (vannrett)",
  NOTDEFINED: "", USERDEFINED: "",
};
const VIRT: Record<"lengde" | "areal" | "volum" | "vekt", string[]> = {
  lengde: ["length", "netlength", "grosslength"],
  areal: ["netsidearea", "netarea", "netsurfacearea", "grosssidearea", "grossarea", "area", "netfootprintarea", "grossfootprintarea", "outersurfacearea"],
  volum: ["netvolume", "grossvolume", "volume"],
  vekt: ["netweight", "grossweight", "weight", "mass"],
};
function finnTall(felt: Record<string, Verdi>, enh: Record<string, Enhet>, navn: string[], e: Enhet): number | null {
  for (const n of navn) for (const [k, x] of Object.entries(felt)) if (typeof x === "number" && enh[k] === e && propNavn(k).toLowerCase() === n) return x;
  return null;
}
export function prop(e: Element, navn: string[]): Verdi | null {
  const l = navn.map((n) => n.toLowerCase());
  for (const n of l) for (const [k, x] of Object.entries(e.felt)) if (propNavn(k).toLowerCase() === n) return x;
  return null;
}

export async function lesModell(t: IfcTilgang, fremdrift: (p: number) => void): Promise<Data> {
  const enh: Record<string, Enhet> = {}; const el: Element[] = []; const totalt = t.deler.size; let i = 0;
  for (const mod of t.modeller) { // hver fagmodell har sine egne enheter, egenskaper og id-er
  const a = mod.api, id = mod.id, f = enheter(a, id);
  const linje = (x: number, flat = false) => { try { return a.GetLine(id, x, flat); } catch { return null; } };
  const ider = (typ: number): number[] => { try { const l = a.GetLineIDsWithType(id, typ); const ut: number[] = []; for (let i = 0; i < l.size(); i++) ut.push(l.get(i)); return ut; } catch { return []; } };
  // Egenskapssett per objekt (og per type), lest én gang hver
  const settCache = new Map<number, Record<string, Verdi>>();
  const sett = (pid: number) => { let r = settCache.get(pid); if (!r) { r = {}; const ps = linje(pid, true); if (ps) lesSett(ps, f, r, enh); settCache.set(pid, r); } return r; };
  const settAv = new Map<number, number[]>();
  for (const rid of ider(WebIFC.IFCRELDEFINESBYPROPERTIES)) { const l = linje(rid); const p = l?.RelatingPropertyDefinition?.value; if (p == null) continue; for (const o of l?.RelatedObjects ?? []) if (o?.value != null) settAv.set(o.value, [...(settAv.get(o.value) ?? []), p]); }
  const typeAv = new Map<number, number>();
  for (const rid of ider(WebIFC.IFCRELDEFINESBYTYPE)) { const l = linje(rid); const ty = l?.RelatingType?.value; if (ty == null) continue; for (const o of l?.RelatedObjects ?? []) if (o?.value != null) typeAv.set(o.value, ty); }
  const typeCache = new Map<number, { felt: Record<string, Verdi>; operasjon: string }>();
  const typeInfo = (ty: number) => {
    let r = typeCache.get(ty); if (r) return r; const l = linje(ty); const felt: Record<string, Verdi> = {};
    for (const h of l?.HasPropertySets ?? []) if (h?.value != null) Object.assign(felt, sett(h.value));
    r = { felt, operasjon: String(v(l?.OperationType) ?? "") }; typeCache.set(ty, r); return r;
  };
  type Lag = { navn: string; tykkelse: number | null }[];
  const matCache = new Map<number, Lag>(); const matAv = new Map<number, Lag>();
  for (const rid of ider(WebIFC.IFCRELASSOCIATESMATERIAL)) { const l = linje(rid); const m = l?.RelatingMaterial?.value; if (m == null) continue;
    let n = matCache.get(m); if (!n) { n = matLag(linje(m, true), f.mm); matCache.set(m, n); }
    for (const o of l?.RelatedObjects ?? []) if (o?.value != null) matAv.set(o.value, n); }
  // Klassifisering (NS 3451): koden på objektet eller typen
  const klassAv = new Map<number, string>(); const kodeCache = new Map<number, string>();
  const kodeFor = (cid: number): string => {
    let k = kodeCache.get(cid); if (k != null) return k; const c = linje(cid); k = "";
    const kode = String(v(c?.Identification) ?? v(c?.ItemReference) ?? "").trim(); const navn = String(v(c?.Name) ?? "");
    let kilde = ""; let src = c?.ReferencedSource?.value; for (let n = 0; src != null && n < 4; n++) { const sl = linje(src); kilde += ` ${v(sl?.Name) ?? ""} ${v(sl?.Source) ?? ""}`; src = sl?.ReferencedSource?.value; }
    const m = /^(\d{2,3})/.exec(kode) ?? /^(\d{2,3})\b/.exec(navn);
    if (m && /^[2-7]/.test(m[1]) && (/3451/.test(kilde + navn) || !/[a-z]/i.test(kilde.replace(/ns|bygningsdel/gi, "")))) k = m[1];
    kodeCache.set(cid, k); return k;
  };
  for (const rid of ider(WebIFC.IFCRELASSOCIATESCLASSIFICATION)) { const l = linje(rid); const c = l?.RelatingClassification?.value; if (c == null) continue; const k = kodeFor(c); if (!k) continue;
    for (const o of l?.RelatedObjects ?? []) if (o?.value != null && !klassAv.has(o.value)) klassAv.set(o.value, k); }
  const etasjeNavn = new Map(t.etasjer.map((e) => [e.id, e.navn]));
  // Glassfasader: rammer (IfcMember) og felt (IfcPlate) er deler av en IfcCurtainWall – de hører sammen i mengder og kalkyle
  const glassAv = new Map<number, number>(); const glassNavn = new Map<number, string>();
  for (const rid of ider(WebIFC.IFCRELAGGREGATES)) { const l = linje(rid); const hel = l?.RelatingObject?.value; if (hel == null) continue;
    let k = 0; try { k = a.GetLineType(id, hel); } catch { /* ukjent */ } if (k !== WebIFC.IFCCURTAINWALL) continue;
    for (const o of l?.RelatedObjects ?? []) if (o?.value != null) glassAv.set(o.value, hel); }
  const glassIder = [...new Set(glassAv.values())].sort((x, y) => x - y);
  const navnTeller = new Map<string, number>(); for (const g of glassIder) { const n = String(v(linje(g)?.Name) ?? "").trim(); navnTeller.set(n, (navnTeller.get(n) ?? 0) + 1); }
  // Lag (IfcBuildingElementPart) i vegger og dekker: både veggen og lagene har geometri og mengder – de må ikke telles to ganger
  const lagI = new Set<number>(), harLag = new Set<number>(); const lagForelder = new Map<number, number>(); const iDenne = new Map<number, Element>();
  for (const rid of ider(WebIFC.IFCRELAGGREGATES)) { const l = linje(rid); const hel = l?.RelatingObject?.value; if (hel == null) continue;
    for (const o of l?.RelatedObjects ?? []) { if (o?.value == null) continue; let k = 0; try { k = a.GetLineType(id, o.value); } catch { /* ukjent */ } if (k === WebIFC.IFCBUILDINGELEMENTPART) { lagI.add(o.value); harLag.add(hel); lagForelder.set(o.value, hel); } } }
  glassIder.forEach((g, i) => { const n = String(v(linje(g)?.Name) ?? "").trim(); glassNavn.set(g, n && !/^curtain\s*wall-?$/i.test(n) && navnTeller.get(n) === 1 ? n : `Glassfasade ${i + 1}`); });
  const alle = [...t.deler.entries()].filter(([, d]) => d.modell === mod.nr);
  const modellfag = MODELLFAG.exec(mod.navn)?.[2] ?? "";
  for (const [gid, d] of alle) {
    if (d.forelder != null) continue; // delen er en del av en vegg/et fundament uten egen form – telles på den
    const eid = gid - mod.nr * GID;
    if (++i % 150 === 0) { fremdrift(i / totalt); await new Promise((ok) => setTimeout(ok, 0)); }
    const l = linje(eid); if (!l) continue;
    let klasse = ""; try { klasse = IFC_NAVN.get(a.GetLineType(id, eid)) ?? ""; } catch { /* ukjent */ }
    const ty = typeAv.get(eid); const ti = ty != null ? typeInfo(ty) : null;
    const felt: Record<string, Verdi> = { ...(ti?.felt ?? {}) }; for (const p of settAv.get(eid) ?? []) Object.assign(felt, sett(p)); // objektets egne verdier går foran typens
    const mat = matAv.get(eid) ?? (ty != null ? matAv.get(ty) : undefined) ?? [];
    const ns = (klassAv.get(eid) ?? (ty != null ? klassAv.get(ty) : undefined) ?? "") || nsFraEgenskap(felt);
    const opRaw = String(v(l.OperationType) ?? "") || ti?.operasjon || "";
    const tall = (x: any) => { const n = Number(v(x)); return isFinite(n) && n > 0 ? Math.round(n * f.mm) : null; };
    const e: Element = {
      eid: gid, modell: mod.navn, modellfag, klasse, kategori: d.gruppe, type: d.type, etasje: d.etasje != null ? etasjeNavn.get(d.etasje) ?? "" : "", navn: String(v(l.Name) ?? ""), merke: String(v(l.Tag) ?? ""),
      beskrivelse: String(v(l.Description) ?? ""), materiale: [...new Set(mat.map((x) => x.navn))].join(", "), lag: mat,
      fag: ns ? fagNavn(ns[0]) : fagFraKlasse(klasse), bygningsdel: ns.length >= 2 ? `${ns.slice(0, 2)} ${NS_DEL[ns.slice(0, 2)] ?? ""}`.trim() : "", ns: !!ns, globalId: String(v(l.GlobalId) ?? ""), operasjon: opRaw in SLAG ? SLAG[opRaw] : opRaw,
      bredde: tall(l.OverallWidth), hoyde: tall(l.OverallHeight), lengde: null, areal: null, volum: null, vekt: null, felt, delAv: "", nivaa: "", beregnet: [],
    };
    { const g = glassAv.get(eid); if (g != null) { e.delAv = glassNavn.get(g) ?? "Glassfasade"; e.kategori = "Glassfasader"; } }
    e.nivaa = lagI.has(eid) ? "lag" : harLag.has(eid) ? "med lag" : "";
    if (!e.merke) { const m = prop(e, ["Mark", "Merke", "Nummer", "Number"]); if (m != null) e.merke = String(m); }
    if (e.bredde == null) { const b = finnTall(felt, enh, ["width", "bredde", "overallwidth"], "m"); if (b != null) e.bredde = Math.round(b * 1000); }
    if (e.hoyde == null) { const h = finnTall(felt, enh, ["height", "høyde", "overallheight"], "m"); if (h != null) e.hoyde = Math.round(h * 1000); }
    e.lengde = finnTall(felt, enh, VIRT.lengde, "m"); e.areal = finnTall(felt, enh, VIRT.areal, "m²"); e.volum = finnTall(felt, enh, VIRT.volum, "m³"); e.vekt = finnTall(felt, enh, VIRT.vekt, "kg");
    // Lagene i en del som er bygget av deler (Archicad: «Bordkledning - Stående», «Gipsplate - Utvendig» …), når den ikke har lagsett selv
    if (!e.lag.length && d.barn?.length) { e.lag = d.barn.map((b) => { const fl = t.deler.get(b)?.flate; const ok = fl != null && e.areal != null && e.areal > 0 && Math.abs(fl / e.areal - 1) <= 0.12; return { navn: String(v(linje(b - mod.nr * GID)?.Name) ?? "").trim() || "Del", tykkelse: null, areal: ok ? Math.round(fl! * 1000) / 1000 : null }; }); if (e.lag.some((l) => l.areal != null)) e.beregnet.push("areal per lag målt fra formen (hjørner gir mer utvendig enn innvendig)"); if (!e.materiale) e.materiale = [...new Set(e.lag.map((x) => x.navn))].join(", "); }
    // Volum som mangler i fila (f.eks. fundamenter): regnes ut fra 3D-geometrien
    if (e.volum == null && d.vol != null && Math.abs(d.vol) > 1e-6) { e.volum = Math.round(Math.abs(d.vol) * 10000) / 10000; e.beregnet.push("volum fra 3D-geometrien"); }
    // Dimensjon og lengde som mangler i fila (f.eks. Pamir): regnes ut fra formen – lengde bare for bjelker, stendere og lekter
    { const stk = d.stk ?? []; if (stk.length) { e.stk = stk; e.dimensjon = stk.length === 1 ? (erLinear(stk[0]) ? dimTekst(stk[0]) : "") : `Sammensatt (${stk.length} deler)`;
      if (e.lengde == null && stk.length === 1 && erLinear(stk[0])) { e.lengde = stk[0].l / 1000; e.beregnet.push("lengde fra 3D-geometrien"); } } }
    el.push(e); iDenne.set(eid, e);
  }
  // Tekst fra IFC kan ha æøå kodet som \X\E6 (ISO 8859-1) eller \X2\00E6\X0\ (UTF-16)
  const ifcTekst = (x: unknown) => String(x ?? "").replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, h: string) => (h.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join("")).replace(/\\X\\([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).trim();
  // Rom (IfcSpace) uten form i viseren: leses fra fila med mengdene sine (gulvareal, omkrets, høyde), etasjen fra hvor rommet ligger
  { const forelderAv = new Map<number, number>(); for (const rid of ider(WebIFC.IFCRELAGGREGATES)) { const l = linje(rid); const p = l?.RelatingObject?.value; if (p != null) for (const o of l?.RelatedObjects ?? []) if (o?.value != null) forelderAv.set(o.value, p); }
    for (const rid of ider(WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE)) { const l = linje(rid); const p = l?.RelatingStructure?.value; if (p != null) for (const o of l?.RelatedElements ?? []) if (o?.value != null && !forelderAv.has(o.value)) forelderAv.set(o.value, p); }
    for (const sid of ider(WebIFC.IFCSPACE)) { if (iDenne.has(sid) || t.deler.has(mod.nr * GID + sid)) continue; const l = linje(sid); if (!l) continue;
      const felt: Record<string, Verdi> = {}; for (const p of settAv.get(sid) ?? []) Object.assign(felt, sett(p));
      let et = ""; let p = forelderAv.get(sid); for (let n = 0; p != null && n < 4 && !et; n++) { et = etasjeNavn.get(mod.nr * GID + p) ?? ""; p = forelderAv.get(p); }
      const e: Element = { eid: mod.nr * GID + sid, modell: mod.navn, modellfag, klasse: "IFCSPACE", kategori: "Rom (soner)", type: "(uten type)", etasje: et, navn: ifcTekst(v(l.LongName) ?? v(l.Name)) || "Rom", merke: ifcTekst(v(l.Name)),
        beskrivelse: String(v(l.Description) ?? ""), materiale: "", lag: [], fag: "", bygningsdel: "", ns: false, globalId: String(v(l.GlobalId) ?? ""), operasjon: "", bredde: null, hoyde: null, lengde: null, areal: null, volum: null, vekt: null, felt, delAv: "", nivaa: "", beregnet: [] };
      e.areal = finnTall(felt, enh, VIRT.areal, "m²"); e.volum = finnTall(felt, enh, VIRT.volum, "m³"); el.push(e); iDenne.set(sid, e); } }
  // Åpninger: vegg → åpning (IfcRelVoidsElement) → vindu/dør (IfcRelFillsElement), med bredde og høyde fra vinduet/døra
  { const fyllAv = new Map<number, number>(); for (const rid of ider(WebIFC.IFCRELFILLSELEMENT)) { const l = linje(rid); const o = l?.RelatingOpeningElement?.value, b = l?.RelatedBuildingElement?.value; if (o != null && b != null) fyllAv.set(o, b); }
    for (const rid of ider(WebIFC.IFCRELVOIDSELEMENT)) { const l = linje(rid); const w = l?.RelatingBuildingElement?.value, o = l?.RelatedOpeningElement?.value; const e = w != null ? iDenne.get(w) : undefined; if (!e || o == null || !/WALL/i.test(e.klasse)) continue;
      const fyll = fyllAv.get(o); let kl = ""; try { kl = fyll != null ? IFC_NAVN.get(a.GetLineType(id, fyll)) ?? "" : ""; } catch { /* ukjent */ } const fe = fyll != null ? iDenne.get(fyll) : undefined;
      const b = (fe?.bredde ?? 0) / 1000, h = (fe?.hoyde ?? 0) / 1000; const ap = e.apn ?? (e.apn = { vinduer: 0, dorer: 0, tomme: 0, omkrets: 0 });
      if (/DOOR/i.test(kl)) { ap.dorer++; ap.omkrets += 2 * h + b; } else if (/WINDOW/i.test(kl)) { ap.vinduer++; ap.omkrets += 2 * (b + h); } else ap.tomme++; }
    // Koblinger mellom vegger (IfcRelConnectsPathElements): midt på veggen = T-kryss, ende mot ende = hjørne eller skjøt (telles på veggen som kobler)
    for (const rid of ider(WebIFC.IFCRELCONNECTSPATHELEMENTS)) { const l = linje(rid); const ea = iDenne.get(l?.RelatingElement?.value), eb = iDenne.get(l?.RelatedElement?.value); if (!ea || !eb || !/WALL/i.test(ea.klasse) || !/WALL/i.test(eb.klasse)) continue;
      const ta = String(v(l?.RelatingConnectionType) ?? ""), tb = String(v(l?.RelatedConnectionType) ?? ""); const ka = ea.knute ?? (ea.knute = { ender: 0, tkryss: 0 }), kb = eb.knute ?? (eb.knute = { ender: 0, tkryss: 0 });
      if (/PATH/.test(ta)) ka.tkryss++; else if (/PATH/.test(tb)) kb.tkryss++; else ka.ender++; } }
  // Lag i vegger og dekker har ofte ingen mengder i fila: arealet er vegg- eller dekkeflaten til delen laget hører til
  for (const [barn, hel] of lagForelder) { const b = iDenne.get(barn), h = iDenne.get(hel); if (!b || !h || b.areal != null || h.areal == null) continue; b.areal = h.areal; b.beregnet.push(`areal fra ${/SLAB|ROOF/.test(h.klasse) ? "dekket" : "veggen"}`); }
  }
  { const mal = new Map<string, { navn: string; tykkelse: number | null }[]>();
    for (const e of el) if (e.type && e.lag.length > 1 && e.lag.every((l) => l.tykkelse != null) && !mal.has(e.type)) mal.set(e.type, e.lag);
    for (const e of el) { if (!e.lag.length || e.lag.some((l) => l.tykkelse != null)) continue; const m = mal.get(e.type); if (!m) continue; const brukt = new Set<number>();
      e.lag = e.lag.map((l) => { const j = m.findIndex((x, k) => !brukt.has(k) && x.navn === l.navn); if (j < 0) return l; brukt.add(j); return { ...l, tykkelse: m[j].tykkelse }; });
      e.lag.sort((a, b) => { const ia = m.findIndex((x) => x.navn === a.navn), ib = m.findIndex((x) => x.navn === b.navn); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); }); } }
  const tall = new Set<string>(), tekst = new Set<string>();
  for (const e of el) for (const [k, x] of Object.entries(e.felt)) (typeof x === "number" ? tall : tekst).add(k);
  const sorter = (s: Set<string>) => [...s].sort((x, y) => x.localeCompare(y, "nb"));
  fremdrift(1);
  return { el, enh, tallFelt: sorter(tall), tekstFelt: sorter(tekst) };
}

// ---------- Felles: felt å gruppere / summere etter ----------
const GRUNN: { k: string; t: string }[] = [{ k: "fag", t: "Fag" }, { k: "bygningsdel", t: "Bygningsdel (NS 3451)" }, { k: "modellfag", t: "Fagmodell (filnavn)" }, { k: "modell", t: "Modell (fil)" }, { k: "kategori", t: "Kategori" }, { k: "type", t: "Type" }, { k: "dimensjon", t: "Dimensjon (fra 3D)" }, { k: "etasje", t: "Etasje" }, { k: "materiale", t: "Materiale" },
  { k: "klasse", t: "IFC-klasse" }, { k: "navn", t: "Navn" }, { k: "merke", t: "Merke" }];
const SUMMER: { k: string; t: string; e: Enhet }[] = [{ k: "_lengde", t: "Lengde", e: "m" }, { k: "_areal", t: "Areal", e: "m²" }, { k: "_volum", t: "Volum", e: "m³" }, { k: "_vekt", t: "Vekt", e: "kg" }];
const tekstAv = (e: Element, k: string): string => { if (k in e && k !== "felt") { const x = (e as any)[k]; return x == null ? "" : String(x); } const x = e.felt[k]; return x == null ? "" : String(x); };
const tallAv = (e: Element, k: string): number | null => { if (k.startsWith("_")) return (e as any)[k.slice(1)] ?? null; const x = e.felt[k]; return typeof x === "number" ? x : null; };
const feltTittel = (k: string) => GRUNN.find((g) => g.k === k)?.t ?? SUMMER.find((s) => s.k === k)?.t ?? k;

export async function lagFil(sti: string, body: unknown, filnavn: string, pdf: boolean) {
  const w = pdf ? window.open("", "_blank") : null;
  const r = await api(sti, { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) { w?.close(); const x = await r.json().catch(() => ({})); alert(x.feil ?? "Kunne ikke lage fila"); return; }
  const u = URL.createObjectURL(await r.blob());
  if (w) w.location.href = u; else { const a = document.createElement("a"); a.href = u; a.download = filnavn; a.click(); }
  setTimeout(() => URL.revokeObjectURL(u), 120000);
}
export const renNavn = (s: string) => s.replace(/\.[^.]+$/, "").replace(/[^\wæøåÆØÅ .()-]/g, "").slice(0, 80) || "modell";

const CSS = `
.ifct { font-size: 13px; }
.ifct-faner { display: flex; gap: 2px; border-bottom: 2px solid var(--border); margin-bottom: 10px; }
.ifct-fane { background: transparent; color: var(--text-muted); border: 0; border-bottom: 3px solid transparent; margin-bottom: -2px; padding: 8px 14px; font-weight: 700; cursor: pointer; border-radius: 0; }
.ifct-fane[aria-selected="true"] { color: var(--text); border-bottom-color: var(--accent); }
.ifct-linje { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; }
.ifct-linje select, .ifct-linje input[type="search"] { width: auto; min-width: 140px; padding: 5px 8px; font-size: 13px; }
.ifct-merk { font-size: 12px; color: var(--text-muted); }
.ifct-tab { overflow: auto; max-height: 62vh; border: 1px solid var(--border); border-radius: 8px; }
.ifct.fyll .ifct-innhold { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.ifct.fyll .ifct-tab { max-height: none; flex: 1; min-height: 120px; }
.ifct.fyll .ifct-faner { flex-wrap: wrap; }
.ifct-tab table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
.ifct-tab th { position: sticky; top: 0; z-index: 1; background: var(--card-bg); text-align: left; font-size: 12px; padding: 7px 10px; border-bottom: 2px solid var(--border); white-space: nowrap; cursor: pointer; user-select: none; }
.ifct-tab th.tall, .ifct-tab td.tall { text-align: right; }
.ifct-tab td { padding: 5px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; max-width: 340px; overflow: hidden; text-overflow: ellipsis; }
.ifct-tab tr.rad { cursor: pointer; }
.ifct-tab tr.rad:hover td { background: var(--row-hover); }
.ifct-tab tr.valgt td { background: rgba(37, 99, 235, 0.14); }
.ifct-tab tr.niva0 td { font-weight: 700; }
.ifct-tab tr.del td { color: var(--text-muted); font-size: 12px; }
.ifct-tab tr.sum td { font-weight: 800; border-top: 2px solid var(--border); position: sticky; bottom: 0; background: var(--card-bg); }
.ifct-tab td.tom { color: var(--text-muted); opacity: .5; }
.ifct-pil { display: inline-block; width: 16px; color: var(--text-muted); }
.ifct-velg { position: relative; }
.ifct-velg > summary { list-style: none; cursor: pointer; padding: 5px 10px; border: 1px solid var(--border); border-radius: 8px; font-weight: 600; }
.ifct-velg > summary::-webkit-details-marker { display: none; }
.ifct-velg[open] > div { position: absolute; z-index: 20; top: calc(100% + 4px); left: 0; width: 340px; max-height: 360px; overflow: auto; background: var(--card-bg); border: 1px solid var(--border); border-radius: 8px; padding: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.18); }
.ifct-velg label { display: flex; gap: 6px; align-items: center; padding: 2px 0; font-size: 12px; }
.ifct-velg label input { width: auto; }
`;

export function VelgFelt({ tittel, valgt, alle, sett, enh }: { tittel: string; valgt: string[]; alle: { k: string; t: string }[]; sett: (l: string[]) => void; enh?: Record<string, Enhet> }) {
  const [sok, setSok] = useState("");
  const l = alle.filter((x) => !sok || x.t.toLowerCase().includes(sok.toLowerCase()));
  return (
    <details className="ifct-velg">
      <summary>{tittel} ({valgt.length}) ▾</summary>
      <div>
        <input type="search" placeholder="Søk i feltene …" value={sok} onChange={(e) => setSok(e.target.value)} style={{ width: "100%", marginBottom: 6 }} />
        {l.map((x) => (
          <label key={x.k}><input type="checkbox" checked={valgt.includes(x.k)} onChange={(e) => sett(e.target.checked ? [...valgt, x.k] : valgt.filter((y) => y !== x.k))} />
            <span style={{ flex: 1, wordBreak: "break-word" }}>{x.t}</span>{enh?.[x.k] ? <span className="ifct-merk">{enh[x.k]}</span> : null}</label>
        ))}
        {!l.length && <div className="ifct-merk">Ingen felt passer søket.</div>}
      </div>
    </details>
  );
}

// ---------- Mengder ----------
type Node = { navn: string; sti: string; niva: number; el: Element[]; barn: Node[]; verdier: string[] };
function Mengder({ d, t, kilde, valgtEid }: { d: Data; t: IfcTilgang; kilde: string; valgtEid: number | null }) {
  const lagret = (k: string, std: any) => { try { return JSON.parse(localStorage.getItem(`ifc_mengder_${k}`) ?? "") ?? std; } catch { return std; } };
  const [nivaer, setNivaer] = useState<string[]>(() => lagret("nivaer2", ["fag", "kategori", "type"]));
  const [summer, setSummer] = useState<string[]>(() => lagret("summer", SUMMER.map((s) => s.k)));
  const [sok, setSok] = useState(""); const [kat, setKat] = useState(""); const [eta, setEta] = useState("");
  const [sort, setSort] = useState<{ k: string; ned: boolean }>({ k: "navn", ned: false });
  const [apne, setApne] = useState<Set<string>>(new Set()); const [valgtSti, setValgtSti] = useState<string | null>(null);
  useEffect(() => { localStorage.setItem("ifc_mengder_nivaer2", JSON.stringify(nivaer)); }, [nivaer]);
  useEffect(() => { localStorage.setItem("ifc_mengder_summer", JSON.stringify(summer)); }, [summer]);
  const enhAv = (k: string): Enhet => SUMMER.find((s) => s.k === k)?.e ?? d.enh[k] ?? "";
  const kategorier = useMemo(() => [...new Set(d.el.map((e) => e.kategori))].sort((a, b) => a.localeCompare(b, "nb")), [d]);
  const etasjer = useMemo(() => [...new Set(d.el.map((e) => e.etasje).filter(Boolean))], [d]);
  const utvalg = useMemo(() => {
    const s = sok.trim().toLowerCase();
    return d.el.filter((e) => (!kat || e.kategori === kat) && (!eta || e.etasje === eta) && (!s || [e.kategori, e.type, e.navn, e.merke, e.materiale, e.etasje, e.klasse, ...Object.values(e.felt).map(String)].some((x) => x.toLowerCase().includes(s))));
  }, [d, sok, kat, eta]);
  const aktive = nivaer.filter(Boolean);
  const summerAv = (l: Element[]) => Object.fromEntries(summer.map((k) => { let n = 0, har = false; for (const e of l) { const x = tallAv(e, k); if (x != null) { n += x; har = true; } } return [k, har ? n : null]; })) as Record<string, number | null>;
  const tre = useMemo(() => {
    const bygg = (l: Element[], niva: number, sti: string, verdier: string[] = []): Node[] => {
      if (niva >= aktive.length) return [];
      const m = new Map<string, Element[]>(); for (const e of l) { const n = tekstAv(e, aktive[niva]) || "(tom)"; m.set(n, [...(m.get(n) ?? []), e]); }
      const ut = [...m.entries()].map(([navn, x]) => ({ navn, sti: `${sti}/${navn}`, niva, el: x, verdier: [...verdier, navn], barn: bygg(x, niva + 1, `${sti}/${navn}`, [...verdier, navn]) }));
      const s = (n: Node) => (sort.k === "navn" ? n.navn : sort.k === "antall" ? n.el.length : summerAv(n.el)[sort.k] ?? -Infinity);
      ut.sort((a, b) => { const x = s(a), y = s(b); const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "nb", { numeric: true }); return sort.ned ? -r : r; });
      return ut;
    };
    return bygg(utvalg, 0, "");
  }, [utvalg, nivaer, sort, summer]); // eslint-disable-line react-hooks/exhaustive-deps
  // Klikk på en del i 3D: åpne gruppene den ligger i og marker raden
  const radRef = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => {
    if (valgtEid == null) return; const e = utvalg.find((x) => x.eid === valgtEid); if (!e) return;
    let sti = ""; const n = new Set(apne); for (const k of aktive) { sti += `/${tekstAv(e, k) || "(tom)"}`; n.add(sti); } setApne(n); setValgtSti(`#${valgtEid}`);
    setTimeout(() => radRef.current?.scrollIntoView({ block: "nearest" }), 50);
  }, [valgtEid]); // eslint-disable-line react-hooks/exhaustive-deps
  const velgNode = (sti: string, l: Element[]) => { setValgtSti(sti); t.merk(l.map((e) => e.eid), true); };
  const bytt = (sti: string) => setApne((s) => { const n = new Set(s); if (n.has(sti)) n.delete(sti); else n.add(sti); return n; });
  const flat = (l: Node[]): Node[] => l.flatMap((n) => [n, ...(apne.has(n.sti) ? flat(n.barn) : [])]);
  const rader = flat(tre);
  const totalt = summerAv(utvalg);
  const valgtListe = (): Element[] => { if (!valgtSti) return []; if (valgtSti.startsWith("#")) return utvalg.filter((e) => `#${e.eid}` === valgtSti); return rader.find((n) => n.sti === valgtSti)?.el ?? utvalg.filter(() => false); };
  const sumKol = summer.filter((k) => utvalg.some((e) => tallAv(e, k) != null));
  const hode = (k: string, tittel: string, tall = false) => <th className={tall ? "tall" : ""} onClick={() => setSort((s) => ({ k, ned: s.k === k ? !s.ned : tall }))}>{tittel}{sort.k === k ? (sort.ned ? " ▼" : " ▲") : ""}</th>;
  const eksport = (pdf: boolean) => {
    const alleNoder: Node[] = []; const gaa = (l: Node[]) => l.forEach((n) => { alleNoder.push(n); gaa(n.barn); }); gaa(tre);
    const kol = [{ tittel: aktive.map(feltTittel).join(" / ") || "Gruppe", bredde: 40 }, { tittel: "Antall", bredde: 9, tall: true }, ...sumKol.map((k) => ({ tittel: `${feltTittel(k)} (${enhAv(k)})`, bredde: 13, tall: true }))];
    const rad = (n: Node) => { const s = summerAv(n.el); return [`${"   ".repeat(n.niva)}${n.navn}`, n.el.length, ...sumKol.map((k) => (s[k] == null ? null : Math.round(s[k]! * 1000) / 1000))]; };
    const sumRad = ["Totalt", utvalg.length, ...sumKol.map((k) => (totalt[k] == null ? null : Math.round(totalt[k]! * 1000) / 1000))];
    const info = [kat && `Kategori: ${kat}`, eta && `Etasje: ${eta}`, sok && `Søk: ${sok}`].filter(Boolean).join(" · ");
    if (pdf) return lagFil("/modell-eksport/pdf", { type: "Mengdeuttak", tittel: "Mengder", kilde, info, liggende: true, kolonner: kol, rader: [...alleNoder.map(rad), sumRad].map((r) => r.map((x, i) => (x == null ? "" : typeof x === "number" ? (i === 1 ? String(x) : fmt(x, 3)) : x))), fet: alleNoder.map((n, i) => (n.niva === 0 ? i : -1)).filter((i) => i >= 0).concat([alleNoder.length]) }, "", true);
    const deler = utvalg.map((e) => [e.kategori, e.type, e.etasje, e.materiale, e.klasse, e.navn, e.merke, ...sumKol.map((k) => tallAv(e, k))]);
    return lagFil("/modell-eksport/excel", { filnavn: `Mengder ${renNavn(kilde)}`, kilde, ark: [
      { navn: "Mengder", kolonner: kol, rader: [...alleNoder.map(rad), sumRad], fet: alleNoder.map((n, i) => (n.niva === 0 ? i : -1)).filter((i) => i >= 0).concat([alleNoder.length]), innrykk: alleNoder.map((n) => n.niva) },
      { navn: "Alle deler", kolonner: [...GRUNN.map((g) => ({ tittel: g.t, bredde: 22 })), ...sumKol.map((k) => ({ tittel: `${feltTittel(k)} (${enhAv(k)})`, bredde: 14, tall: true }))], rader: deler },
    ] }, `Mengder ${renNavn(kilde)}.xlsx`, false);
  };
  const feltValg = [{ k: "", t: "–" }, ...GRUNN, ...d.tekstFelt.map((k) => ({ k, t: k }))];
  const [tilKalkyle, setTilKalkyle] = useState<Node | null>(null); const [sendAlle, setSendAlle] = useState(false); const [lagKalk, setLagKalk] = useState(false);
  return (
    <>
      <div className="ifct-linje">
        <span className="ifct-merk">Grupper etter</span>
        {[0, 1, 2].map((i) => (
          <select key={i} value={nivaer[i] ?? ""} onChange={(e) => { const n = [...nivaer]; n[i] = e.target.value; setNivaer(n); setApne(new Set()); }} disabled={i > 0 && !nivaer[i - 1]} title={`Nivå ${i + 1}`}>
            {feltValg.filter((f) => i === 0 ? f.k !== "" : true).map((f) => <option key={f.k} value={f.k}>{f.t}</option>)}
          </select>
        ))}
        <VelgFelt tittel="Summer" valgt={summer} alle={[...SUMMER.map((s) => ({ k: s.k, t: `${s.t} (beste mengde i modellen)` })), ...d.tallFelt.map((k) => ({ k, t: k }))]} sett={setSummer} enh={{ ...d.enh, _lengde: "m", _areal: "m²", _volum: "m³", _vekt: "kg" }} />
      </div>
      <div className="ifct-linje">
        <input type="search" placeholder="Søk i alle egenskaper …" value={sok} onChange={(e) => setSok(e.target.value)} />
        <select value={kat} onChange={(e) => setKat(e.target.value)}><option value="">Alle kategorier</option>{kategorier.map((k) => <option key={k}>{k}</option>)}</select>
        {etasjer.length > 0 && <select value={eta} onChange={(e) => setEta(e.target.value)}><option value="">Alle etasjer</option>{etasjer.map((k) => <option key={k}>{k}</option>)}</select>}
        <button className="secondary" onClick={() => { const n = new Set<string>(); const gaa = (l: Node[]) => l.forEach((x) => { if (x.barn.length) { n.add(x.sti); gaa(x.barn); } }); gaa(tre); setApne(n); }}>Åpne alle</button>
        <button className="secondary" onClick={() => setApne(new Set())}>Lukk alle</button>
        <span style={{ flex: 1 }} />
        <button className="secondary" disabled={!valgtSti} onClick={() => t.isoler(valgtListe().map((e) => e.eid))}>Vis bare valgte i 3D</button>
        <button className="secondary" onClick={() => { t.isoler(null); t.merk([]); setValgtSti(null); }}>Vis alt</button>
        <button onClick={() => setLagKalk(true)} title="Ny kalkyle satt opp som en kalkulatør gjør: bygningsdel → etasje → element med mengde → poster med fag, varer og timer fra prisbiblioteket">🧮 Ny kalkyle fra modellen</button>
        <button className="secondary" onClick={() => setSendAlle(true)} title="Send alle gruppene i visningen til en kalkyle – én post per gruppe">➕ Send alle til kalkyle</button>
        <button className="secondary" onClick={() => eksport(false)}>Excel</button>
        <button className="secondary" onClick={() => eksport(true)}>PDF</button>
      </div>
      <div className="ifct-tab">
        <table>
          <thead><tr>{hode("navn", aktive.map(feltTittel).join(" / ") || "Gruppe")}{hode("antall", "Antall", true)}{sumKol.map((k) => <th key={k} className="tall" onClick={() => setSort((s) => ({ k, ned: s.k === k ? !s.ned : true }))} title={k}>{feltTittel(k).length > 28 ? `…${propNavn(k)}` : feltTittel(k)} ({enhAv(k)}){sort.k === k ? (sort.ned ? " ▼" : " ▲") : ""}</th>)}</tr></thead>
          <tbody>
            {rader.map((n) => { const s = summerAv(n.el); const harBarn = n.barn.length > 0; const visDeler = !harBarn && apne.has(n.sti);
              return [
                <tr key={n.sti} className={`rad niva${n.niva}${valgtSti === n.sti ? " valgt" : ""}`} onClick={() => velgNode(n.sti, n.el)}>
                  <td style={{ paddingLeft: 10 + n.niva * 20 }}><span className="ifct-pil" onClick={(e) => { e.stopPropagation(); bytt(n.sti); }}>{apne.has(n.sti) ? "▾" : "▸"}</span>{n.navn}
                    <button className="secondary" title="Send denne gruppen til en kalkyle (mengden følger med)" onClick={(e) => { e.stopPropagation(); setTilKalkyle(n); }} style={{ marginLeft: 8, padding: "0 6px", fontSize: 11, lineHeight: "16px" }}>➕ Til kalkyle</button></td>
                  <td className="tall">{n.el.length}</td>
                  {sumKol.map((k) => <td key={k} className={`tall${s[k] == null ? " tom" : ""}`}>{s[k] == null ? "–" : fmt(s[k]!, 2)}</td>)}
                </tr>,
                ...(visDeler ? n.el.slice(0, 300).map((e) => (
                  <tr key={`${n.sti}#${e.eid}`} ref={valgtSti === `#${e.eid}` ? radRef : undefined} className={`rad del${valgtSti === `#${e.eid}` ? " valgt" : ""}`} onClick={() => { setValgtSti(`#${e.eid}`); t.merk([e.eid], true); }}>
                    <td style={{ paddingLeft: 30 + (n.niva + 1) * 20 }}>{e.navn || e.type}{e.merke ? ` · ${e.merke}` : ""}{e.etasje && !aktive.includes("etasje") ? ` · ${e.etasje}` : ""}</td>
                    <td className="tall">1</td>
                    {sumKol.map((k) => { const x = tallAv(e, k); return <td key={k} className={`tall${x == null ? " tom" : ""}`}>{x == null ? "–" : fmt(x, 3)}</td>; })}
                  </tr>)) : []),
                ...(visDeler && n.el.length > 300 ? [<tr key={`${n.sti}#flere`} className="del"><td colSpan={2 + sumKol.length} style={{ paddingLeft: 50 + n.niva * 20 }}>… og {n.el.length - 300} til (alle er med i Excel)</td></tr>] : []),
              ]; })}
            {!rader.length && <tr><td colSpan={2 + sumKol.length} className="tom" style={{ padding: 18, textAlign: "center" }}>Ingen deler passer filteret.</td></tr>}
            <tr className="sum"><td>Totalt</td><td className="tall">{utvalg.length}</td>{sumKol.map((k) => <td key={k} className="tall">{totalt[k] == null ? "–" : fmt(totalt[k]!, 2)}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <KalkyleKoblinger d={d} t={t} kilde={kilde} />
      {sendAlle && <SendAlle tre={tre} aktive={aktive} kilde={kilde} lukk={() => setSendAlle(false)} />}
      {lagKalk && <Suspense fallback={null}><LagIfcKalkyle data={d} kilde={kilde} lukk={() => setLagKalk(false)} ferdig={(id) => { location.href = `/kalkyle?kalkyle=${id}`; }} flereValg={() => { setLagKalk(false); setSendAlle(true); }} /></Suspense>}
      {tilKalkyle && <TilKalkyle node={tilKalkyle} aktive={aktive} kilde={kilde} summer={[...SUMMER.map((x) => ({ k: x.k, t: x.t, e: x.e as string })), ...d.tallFelt.map((k) => ({ k, t: propNavn(k), e: (d.enh[k] ?? "") as string }))]} lukk={() => setTilKalkyle(null)} />}
      <div className="ifct-merk" style={{ marginTop: 6 }}>
        Mengdene kommer fra modellen (Qto/BaseQuantities). «Lengde», «Areal», «Volum» og «Vekt» bruker den beste mengden hver del har (netto foran brutto). Mangler en mengde i modellen, regnes volum – og lengde for bjelker, stendere og lekter – ut fra formen; ellers står det «–».
        {sumKol.length < summer.length && " Summer uten verdier i utvalget er skjult."}
      </div>
    </>
  );
}

// ---------- Kalkyleposter koblet til modellen: ny mengde fra modellen som er åpen, oppdatering og markering i 3D ----------
type Kobling = { kid: string; knavn: string; prosjekt: string; data: any; i: number; post: any; ny: number; eids: number[]; sammeModell: boolean };
function KalkyleKoblinger({ d, t, kilde }: { d: Data; t: IfcTilgang; kilde: string }) {
  const [apen, setApen] = useState(false); const [l, setL] = useState<Kobling[] | null>(null); const [med, setMed] = useState<Set<string>>(new Set()); const [jobber, setJobber] = useState(false);
  const nokkelAv = (u: { felt: string; nokkel?: string }) => u.nokkel ?? GRUNN.find((g) => g.t === u.felt)?.k ?? u.felt;
  const hent = async () => {
    setL(null); const r = await api("/kalkyle/mine"); const k: any[] = r.ok ? await r.json() : []; const ut: Kobling[] = [];
    for (const x of k.slice(0, 40)) { const rr = await api(`/kalkyle/${x.id}`); if (!rr.ok) continue; const full = await rr.json();
      (full.data?.poster ?? []).forEach((p: any, i: number) => { if (!p.kilde3d || !p.kilde3d.mengdeFelt) return; // uten mengdefelt (f.eks. SmartKalk): bare markering i modellen, mengden kommer ikke fra modellen
        const el = d.el.filter((e) => p.kilde3d.utvalg.every((u: any) => (tekstAv(e, nokkelAv(u)) || "(tom)") === u.verdi));
        const ny = (p.kilde3d.mengdeFelt === "_antall" ? el.length : el.reduce((n, e) => n + (tallAv(e, p.kilde3d.mengdeFelt) ?? 0), 0)) * (Number(p.kilde3d.faktor) || 1);
        ut.push({ kid: x.id, knavn: full.navn, prosjekt: x.prosjekt, data: full.data, i, post: p, ny: Math.round(ny * 1000) / 1000, eids: el.map((e) => e.eid), sammeModell: p.kilde3d.modell === kilde }); }); }
    setL(ut); setMed(new Set(ut.filter((x) => x.sammeModell && Math.abs(x.ny - (x.post.mengde ?? 0)) > 1e-6).map((x) => `${x.kid}:${x.post.id}`)));
  };
  useEffect(() => { if (apen) hent(); }, [apen, kilde]); // eslint-disable-line react-hooks/exhaustive-deps
  const oppdater = async () => {
    if (!l) return; setJobber(true); let n = 0;
    try { for (const kid of [...new Set(l.filter((x) => med.has(`${x.kid}:${x.post.id}`)).map((x) => x.kid))]) {
      const rr = await api(`/kalkyle/${kid}`); if (!rr.ok) continue; const full = await rr.json(); const na = new Date().toISOString();
      full.data.poster = full.data.poster.map((p: any) => { const x = l.find((y) => y.kid === kid && y.post.id === p.id); if (!x || !med.has(`${kid}:${p.id}`)) return p; n++;
        return { ...p, mengde: x.ny, kilde3d: { ...p.kilde3d, forrige: p.mengde ?? 0, mengde: x.ny, hentet: na, endret: na, modell: kilde } }; });
      await api(`/kalkyle/${kid}`, { method: "PUT", body: JSON.stringify({ data: full.data, navn: full.navn }) }); }
      alert(`${n} poster er oppdatert. Endringene er merket med Δ i kalkylene til de er kvittert.`); hent();
    } finally { setJobber(false); }
  };
  const endret = l?.filter((x) => Math.abs(x.ny - (x.post.mengde ?? 0)) > 1e-6).length ?? 0;
  return <div style={{ margin: "8px 0", border: "1px solid var(--border)", borderRadius: 8 }}>
    <div onClick={() => setApen(!apen)} style={{ padding: "6px 10px", cursor: "pointer", display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
      <b>{apen ? "▾" : "▸"} 🧮 Kalkyleposter koblet til modellen</b>{l && <span style={{ color: "var(--text-muted)" }}>{l.length} poster · {endret} med ny mengde</span>}</div>
    {apen && <div style={{ padding: "0 10px 10px", display: "grid", gap: 6 }}>
      {l === null ? <span style={{ fontSize: 13 }}>Henter kalkylene …</span> : !l.length ? <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Ingen kalkyleposter er hentet fra 3D ennå. Bruk «➕ Til kalkyle» på en gruppe i mengdene.</span> : <>
        <div style={{ overflow: "auto", maxHeight: 280 }}><table className="ifct-tab" style={{ width: "100%" }}><thead><tr><th></th><th>Kalkyle</th><th>Post</th><th>Utvalg i modellen</th><th style={{ textAlign: "right" }}>I kalkylen</th><th style={{ textAlign: "right" }}>I modellen nå</th><th style={{ textAlign: "right" }}>Endring</th></tr></thead>
          <tbody>{l.map((x) => { const k = `${x.kid}:${x.post.id}`; const gml = x.post.mengde ?? 0; const dif = x.ny - gml; const pst = gml ? (dif / gml) * 100 : null;
            return <tr key={k} className="rad del" onClick={() => t.merk(x.eids, true)} title={x.sammeModell ? "Klikk for å vise delene i 3D" : `Hentet fra en annen modell (${x.post.kilde3d.modell}) – sjekk før du oppdaterer`}>
              <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={med.has(k)} disabled={Math.abs(dif) < 1e-6} onChange={(e) => { const n = new Set(med); e.target.checked ? n.add(k) : n.delete(k); setMed(n); }} /></td>
              <td>{x.prosjekt} – {x.knavn}</td><td>{x.post.kode ? `${x.post.kode} ` : ""}{x.post.tekst}{!x.sammeModell && <span style={{ color: "#b45309" }}> (annen modell)</span>}</td>
              <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{x.post.kilde3d.utvalg.map((u: any) => u.verdi).join(" › ")} · {x.post.kilde3d.mengdeNavn}</td>
              <td style={{ textAlign: "right" }}>{gml.toLocaleString("nb-NO", { maximumFractionDigits: 2 })} {x.post.enhet}</td><td style={{ textAlign: "right", fontWeight: 700 }}>{x.ny.toLocaleString("nb-NO", { maximumFractionDigits: 2 })}</td>
              <td style={{ textAlign: "right", color: Math.abs(dif) < 1e-6 ? "var(--text-muted)" : dif > 0 ? "#b45309" : "#1d4ed8", fontWeight: 700 }}>{Math.abs(dif) < 1e-6 ? "–" : `${dif > 0 ? "+" : ""}${dif.toLocaleString("nb-NO", { maximumFractionDigits: 2 })}${pst != null ? ` (${pst > 0 ? "+" : ""}${pst.toFixed(1)} %)` : ""}`}</td></tr>; })}</tbody></table></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button disabled={jobber || !med.size} onClick={oppdater}>{jobber ? "Oppdaterer …" : `↻ Oppdater ${med.size} poster i kalkylene`}</button><button className="secondary" onClick={hent}>Hent på nytt</button>
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Klikk en rad for å se delene i 3D. Mengden regnes ut fra modellen som er åpen nå. Oppdaterte poster merkes med Δ i kalkylen.</span></div></>}
    </div>}
  </div>;
}

// Felles stil for kalkyle-dialogene: feltene holder seg innenfor kortet
const KDLG_CSS = `.kdlg label { display: grid; gap: 4px; font-size: 13px; font-weight: 600; min-width: 0; }
.kdlg select, .kdlg input:not([type=checkbox]) { box-sizing: border-box; width: 100%; max-width: 100%; min-width: 0; padding: 8px 10px; border-radius: 8px; font-size: 14px; }
.kdlg label.kryss { display: flex; gap: 8px; align-items: center; font-weight: 500; }
.kdlg label.kryss input { width: auto; margin: 0; }
.kdlg .hint { font-size: 12px; color: var(--text-muted); line-height: 1.45; overflow-wrap: anywhere; }`;
// ---------- Velg kalkyle – eller opprett en ny rett fra 3D-viseren (lagres under Kalkyle i hovedmenyen, i Hovedprosjektet) ----------
type KalkKort = { id: string; navn: string; prosjekt: string };
function KalkyleValg({ l, setL, valgt, setValgt, startNy, navnForslag }: { l: KalkKort[]; setL: (l: KalkKort[]) => void; valgt: string; setValgt: (v: string) => void; startNy?: boolean; navnForslag?: string }) {
  const [ny, setNy] = useState<{ navn: string; struktur: string } | null>(() => (l.length && !startNy ? null : { navn: navnForslag ?? "", struktur: "ns3451" })); const [feil, setFeil] = useState(""); const [jobber, setJobber] = useState(false);
  const opprett = async () => {
    if (!ny?.navn.trim()) return; setFeil(""); setJobber(true);
    try {
      const pl = await api("/prosjekter").then((r) => (r.ok ? r.json() : [])).catch(() => []); const hoved = (pl as any[]).find((x) => x.erMal);
      if (!hoved) { setFeil("Kalkylene lagres i firmaets Hovedprosjekt, som ikke finnes ennå. Åpne Kalkyle i hovedmenyen og opprett det der først."); return; }
      const r = await api(`/kalkyle/prosjekt/${hoved.id}`, { method: "POST", body: JSON.stringify({ navn: ny.navn.trim(), struktur: ny.struktur }) }); const x = await r.json().catch(() => ({}));
      if (!r.ok || !x.id) { setFeil(x.feil ?? "Kunne ikke lage kalkylen"); return; }
      setL([{ id: x.id, navn: ny.navn.trim(), prosjekt: hoved.navn ?? "Hovedprosjekt" }, ...l]); setValgt(x.id); setNy(null);
    } finally { setJobber(false); }
  };
  return <div style={{ display: "grid", gap: 6 }}>
    <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Kalkyle<select value={ny ? "__ny" : valgt} onChange={(e) => { if (e.target.value === "__ny") setNy({ navn: "", struktur: "ns3451" }); else { setNy(null); setValgt(e.target.value); } }}>
      {l.map((x) => <option key={x.id} value={x.id}>{x.prosjekt} – {x.navn}</option>)}<option value="__ny">＋ Ny kalkyle …</option></select></label>
    {ny && <div style={{ display: "grid", gap: 6, padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}>
      <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Navn på ny kalkyle<input autoFocus value={ny.navn} onChange={(e) => setNy({ ...ny, navn: e.target.value })} placeholder="F.eks. Knattås BKS2 – tilbud" /></label>
      <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Struktur<select value={ny.struktur} onChange={(e) => setNy({ ...ny, struktur: e.target.value })}><option value="ns3451">NS 3451 – bygningsdeler</option><option value="ns3420">NS 3420 – beskrivelseskoder</option><option value="begge">NS 3451 + NS 3420</option><option value="egen">Egen struktur</option></select></label>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}><button disabled={!ny.navn.trim() || jobber} onClick={opprett}>{jobber ? "Oppretter …" : "Opprett kalkyle"}</button>{l.length > 0 && <button className="secondary" onClick={() => setNy(null)}>Avbryt</button>}
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Lagres under Kalkyle i hovedmenyen.</span></div>
      {feil && <span style={{ fontSize: 12, color: "#dc2626" }}>{feil}</span>}
    </div>}
  </div>;
}

// ---------- «➕ Send alle til kalkyle»: hver gruppe på nederste nivå blir en post; øverste nivå blir grupper i kalkylen ----------
// Mengden velges automatisk etter IFC-klassen (vegger, dekker, tak: areal – bjelker, søyler, rør: lengde – dører, vinduer, utstyr: antall – fundamenter: volum)
export const MENGDE_ETTER_KLASSE: [RegExp, string][] = [[/Footing|Pile/i, "_volum"], [/Door|Window|Furnish|FlowTerminal|Sanitary|LightFixture|Stair|Ramp|Transport|Equipment/i, "_antall"],
  [/Beam|Column|Member|Pipe|Duct|Railing|CableCarrier|Cable/i, "_lengde"], [/Wall|Slab|Roof|Covering|CurtainWall|Plate/i, "_areal"]];
export const ENH: Record<string, string> = { _areal: "m²", _lengde: "m", _volum: "m³", _antall: "stk", _vekt: "kg" };
// Lagene (materialene) i vegger, dekker, tak og kledning: én post per lag, mengde = flaten til delene (m²), samme lag to ganger = 2 × flaten
const LAG_KLASSE = /Wall|Slab|Roof|Covering|Plate/i;
export function tilleggVegg(el: Element[], lag: { navn: string; ant?: number }[]): { tekst: string; enhet: string; mengde: number; merknad: string }[] {
  const vegger = el.filter((e) => /WALL/i.test(e.klasse) && !e.delAv && e.nivaa !== "lag"); if (!vegger.length) return [];
  const stender = lag.some((l) => /bindingsverk|stender|stenderverk/i.test(l.navn)); const ut: { tekst: string; enhet: string; mengde: number; merknad: string }[] = [];
  const sl = Math.max(1, lag.filter((l) => /bindingsverk|stender|stenderverk/i.test(l.navn)).reduce((n, l) => n + (l.ant ?? 1), 0)); // antall stenderlag (dobbelt stenderverk = 2)
  const lengde = vegger.reduce((n, e) => n + (e.lengde ?? 0), 0); const ap = vegger.reduce((x, e) => ({ v: x.v + (e.apn?.vinduer ?? 0), d: x.d + (e.apn?.dorer ?? 0), o: x.o + (e.apn?.omkrets ?? 0) }), { v: 0, d: 0, o: 0 });
  const kn = vegger.reduce((x, e) => ({ e: x.e + (e.knute?.ender ?? 0), t: x.t + (e.knute?.tkryss ?? 0) }), { e: 0, t: 0 }); const r3 = (n: number) => Math.round(n * 1000) / 1000;
  if (stender && lengde > 0) ut.push({ tekst: "Svill og toppsvill", enhet: "m", mengde: r3(2 * lengde * sl), merknad: `Fra modellen: 2 × ${r3(lengde).toLocaleString("nb-NO")} m vegglengde${sl > 1 ? ` × ${sl} stenderverk` : ""}` });
  if (ap.v + ap.d > 0) {
    ut.push({ tekst: "Utforing og listing rundt vinduer og dører", enhet: "m", mengde: r3(ap.o), merknad: `Fra modellen: ${ap.v} vinduer (2 × (bredde + høyde)) og ${ap.d} dører (2 × høyde + bredde)` });
    ut.push({ tekst: "Omramming av åpninger (vinduer og dører)", enhet: "stk", mengde: ap.v + ap.d, merknad: `Fra modellen: ${ap.v} vinduer og ${ap.d} dører i disse veggene` });
  }
  if (stender && ap.v + ap.d + kn.e + kn.t > 0) ut.push({ tekst: "Ekstra stendere ved åpninger, hjørner og T-kryss", enhet: "stk", mengde: (2 * (ap.v + ap.d) + 2 * kn.t + 2 * kn.e) * sl,
    merknad: `Regel: 2 per åpning (${ap.v + ap.d}), 2 per T-kryss (${kn.t}), 2 per hjørne/skjøt (${kn.e})${sl > 1 ? `, × ${sl} stenderverk` : ""} – koblinger og åpninger fra modellen. Juster regelen etter firmaets praksis.` });
  return ut;
}
export function lagSum(el: Element[]) {
  const kart = new Map<string, { navn: string; tykkelse: number | null; areal: number; ant: number; vegg: number }>();
  for (const e of el) { if (!LAG_KLASSE.test(e.klasse) || !e.areal || e.lag.length < 2) continue; const telling = new Map<string, number>(); const sum = new Map<string, number>();
    for (const l of e.lag) { const k = `${l.navn}|${l.tykkelse ?? ""}`; telling.set(k, (telling.get(k) ?? 0) + 1); sum.set(k, (sum.get(k) ?? 0) + (l.areal ?? e.areal)); } // målt areal per lag når det finnes
    for (const [k, n] of telling) { const [navn, tk] = k.split("|"); const x = kart.get(k) ?? { navn, tykkelse: tk ? Number(tk) : null, areal: 0, ant: n, vegg: 0 }; x.areal += sum.get(k) ?? e.areal * n; x.vegg += e.areal; kart.set(k, x); } }
  return [...kart.values()];
}
export function SendAlle({ tre, aktive, kilde, lukk, nyKalkyle, ferdig }: { tre: Node[]; aktive: string[]; kilde: string; lukk: () => void; nyKalkyle?: boolean; ferdig?: (kalkyleId: string) => void }) {
  const [lagPoster, setLagPoster] = useState(() => localStorage.getItem("sendalle_lag") !== "0"); // true = lag for lag, false = hel oppbygging
  const [lagModus, setLagModus] = useState<"hele" | "lag">("hele");
  const [l, setL] = useState<{ id: string; navn: string; prosjekt: string }[] | null>(null); const [valgt, setValgt] = useState(""); const [mengde, setMengde] = useState("auto"); const [perEtasje, setPerEtasje] = useState(false); const [jobber, setJobber] = useState(false);
  useEffect(() => { api("/kalkyle/mine").then((r) => (r.ok ? r.json() : [])).then((x) => { setL(x); if (x[0]) setValgt(x[0].id); }).catch(() => setL([])); }, []);
  const raa: Node[] = []; const gaa = (n: Node[]) => n.forEach((x) => (x.barn.length ? gaa(x.barn) : x.el.length && raa.push(x))); gaa(tre);
  const medLag = raa.some((b) => b.el.some((e) => e.nivaa === "lag")); // modellen har vegger/dekker delt i lag
  // Glassfasader: rammene og feltene slås sammen til én post hver per glassfasade (ikke én post per rammebit)
  type Blad = Node & { glass?: { delAv: string; klasse: string; del: string }; nivaa?: string };
  const blader: Blad[] = []; const glass = new Map<string, Blad>();
  for (const b of raa) {
    const tatt = !medLag ? b.el : b.el.filter((e) => (lagModus === "hele" ? e.nivaa !== "lag" : e.nivaa !== "med lag"));
    const perNiva = new Map<string, Element[]>(); for (const e of tatt) if (!e.delAv) { const k = medLag ? e.nivaa : ""; perNiva.set(k, [...(perNiva.get(k) ?? []), e]); }
    for (const [nv, el] of perNiva) blader.push(perNiva.size === 1 && el.length === b.el.length ? { ...b, nivaa: nv } : { ...b, el, nivaa: nv, sti: `${b.sti}|${nv}` });
    for (const e of tatt.filter((x) => x.delAv)) {
      const del = /MEMBER/.test(e.klasse) ? "rammer" : /PLATE/.test(e.klasse) ? "felt" : "andre deler"; const nk = `${b.verdier[0]}|${e.delAv}|${e.klasse}`;
      let g = glass.get(nk); if (!g) { g = { ...b, barn: [], el: [], niva: 0, sti: `${b.sti}|glass|${nk}`, verdier: [b.verdier[0], `${e.delAv} – ${del}`], glass: { delAv: e.delAv, klasse: e.klasse, del } }; glass.set(nk, g); blader.push(g); }
      g.el.push(e);
    }
  }
  const sum = (el: Element[], k: string) => (k === "_antall" ? el.length : el.reduce((n, e) => n + (tallAv(e, k) ?? 0), 0));
  const velgMengde = (el: Element[]) => { const kl = (() => { const m = new Map<string, number>(); for (const e of el) m.set(e.klasse, (m.get(e.klasse) ?? 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""; })();
    const rekke = mengde !== "auto" ? [mengde] : [...(MENGDE_ETTER_KLASSE.find(([re]) => re.test(kl))?.[1] ? [MENGDE_ETTER_KLASSE.find(([re]) => re.test(kl))![1]] : []), "_areal", "_lengde", "_volum"];
    const forventet = mengde !== "auto" ? mengde : MENGDE_ETTER_KLASSE.find(([re]) => re.test(kl))?.[1] ?? ""; const beregnet = [...new Set(el.flatMap((e) => e.beregnet))];
    for (const k of rekke) { const v = sum(el, k); if (v > 0) return { k, v, forventet, beregnet }; } return { k: "_antall", v: el.length, forventet, beregnet }; };
  const toppNavn = new Set(blader.map((b) => b.verdier[0])).size;
  // Kontroll av modellen før sending: manglende mengder, mulige dobbeltelementer, vegger der arealet ikke kan stemme, tomme åpninger, lag uten tykkelse
  const kontroll = (() => { const alle = raa.flatMap((b) => b.el).filter((e) => e.nivaa !== "lag"); const ut: { tittel: string; l: string[] }[] = [];
    const navnE = (e: Element) => `${e.type || e.navn || e.klasse}${e.etasje ? ` (${e.etasje})` : ""}`;
    const uten = alle.filter((e) => !e.delAv && e.areal == null && e.lengde == null && e.volum == null && !/WINDOW|DOOR|SPACE|FURNI|PROXY/i.test(e.klasse)); if (uten.length) ut.push({ tittel: `${uten.length} elementer uten areal, lengde eller volum i fila – de telles som stk`, l: uten.map(navnE) });
    const sett = new Map<string, Element[]>(); for (const e of alle) { const k = e.globalId || ""; if (k) sett.set(k, [...(sett.get(k) ?? []), e]); }
    const dobbeltId = [...sett.values()].filter((x) => x.length > 1); const sig = new Map<string, Element[]>();
    for (const e of alle) { if (e.areal == null && e.lengde == null && e.volum == null) continue; const k = `${e.klasse}|${e.type}|${e.etasje}|${e.areal ?? ""}|${e.lengde ?? ""}|${e.volum ?? ""}|${e.hoyde ?? ""}`; sig.set(k, [...(sig.get(k) ?? []), e]); }
    const like = [...sig.values()].filter((x) => x.length > 1 && /WALL|SLAB|BEAM|COLUMN|FOOTING|ROOF|COVERING/i.test(x[0].klasse));
    if (dobbeltId.length) ut.push({ tittel: `${dobbeltId.length} elementer ligger flere ganger med samme ID`, l: dobbeltId.map((x) => `${navnE(x[0])} ×${x.length}`) });
    if (like.length) ut.push({ tittel: `${like.length} grupper med helt like elementer (samme type, etasje og mål) – sjekk at de ikke ligger oppå hverandre`, l: like.map((x) => `${navnE(x[0])} ×${x.length}`) });
    const feilAreal = alle.filter((e) => /WALL/i.test(e.klasse) && e.areal != null && e.lengde != null && e.hoyde != null && e.lengde * (e.hoyde / 1000) > 0 && e.areal > e.lengde * (e.hoyde / 1000) * 1.05 && e.areal - e.lengde * (e.hoyde / 1000) > 0.5);
    if (feilAreal.length) ut.push({ tittel: `${feilAreal.length} vegger har større areal enn lengde × høyde`, l: feilAreal.map((e) => `${navnE(e)}: ${e.areal} m² mot ${Math.round(e.lengde! * e.hoyde! / 10) / 100} m²`) });
    const tomme = alle.reduce((n, e) => n + (e.apn?.tomme ?? 0), 0); if (tomme) ut.push({ tittel: `${tomme} åpninger i veggene uten vindu eller dør`, l: [] });
    const utenTk = [...new Set(alle.filter((e) => e.lag.length > 1 && e.lag.some((x) => x.tykkelse == null)).map((e) => e.type || e.navn))]; if (utenTk.length) ut.push({ tittel: `${utenTk.length} vegg-/dekketyper har lag uten tykkelse i fila`, l: utenTk });
    return ut; })();
  const send = async () => {
    if (!valgt) return; setJobber(true);
    try {
      const r = await api(`/kalkyle/${valgt}`); if (!r.ok) { alert("Fant ikke kalkylen"); return; } const k = await r.json(); const poster = [...k.data.poster]; const na = new Date().toISOString(); let n = 0; const avvik: string[] = [], regnet: string[] = [];
      const ny = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
      const kodeAv = (v: string) => /^(\d{1,3})\b/.exec(v)?.[1] ?? "";
      for (const topp of [...new Set(blader.map((b) => b.verdier[0]))]) {
        const iTopp = blader.filter((b) => b.verdier[0] === topp); const bd = aktive[0] === "bygningsdel" || aktive[0] === "fag"; const kode = bd ? kodeAv(topp) : "";
        const tekstG = bd && kode ? topp.replace(/^\d{1,3}\s*/, "") || topp : topp;
        // Gruppen i kalkylen: samme NS-kode eller samme tekst øverst – ellers ny gruppe nederst
        let gi = poster.findIndex((p: any) => p.gruppe && ((kode && p.kode === kode) || (!kode && p.niva === 0 && p.tekst === topp)));
        if (gi < 0) { poster.push({ id: ny(), niva: 0, gruppe: true, kode, tekst: tekstG, enhet: "", mengde: null, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0 }); gi = poster.length - 1; }
        const niva = poster[gi].niva + 1; const nye: any[] = [];
        for (const b of iTopp) {
          const utvalg = b.glass ? [...(aktive[0] ? [{ felt: feltTittel(aktive[0]), nokkel: aktive[0], verdi: topp }] : []), { felt: "Glassfasade", nokkel: "delAv", verdi: b.glass.delAv }, { felt: "IFC-klasse", nokkel: "klasse", verdi: b.glass.klasse }]
            : [...aktive.slice(0, b.niva + 1).map((f, i) => ({ felt: feltTittel(f), nokkel: f, verdi: b.verdier[i] })), ...(medLag && b.nivaa !== undefined ? [{ felt: "Nivå", nokkel: "nivaa", verdi: b.nivaa || "(tom)" }] : [])];
          const navn = b.glass ? `${b.glass.delAv} – ${b.glass.del}` : (b.verdier.length > 1 ? b.verdier.slice(1) : b.verdier).filter((v) => v !== "(tom)").join(" – ") || topp;
          const deler = perEtasje ? [...new Set(b.el.map((e) => e.etasje || "(uten etasje)"))].map((et) => ({ et, el: b.el.filter((e) => (e.etasje || "(uten etasje)") === et) })) : [{ et: null as string | null, el: b.el }];
          for (const x of deler) { const m = velgMengde(x.el); n++; const tekstP = x.et && deler.length > 1 ? `${navn} – ${x.et}` : navn;
            if (m.forventet && m.k !== m.forventet) avvik.push(`${tekstP}: ${ENH[m.k] ?? "stk"} (skulle vært ${ENH[m.forventet] ?? m.forventet})`); if (m.beregnet.length) regnet.push(`${tekstP}: ${m.beregnet.join(", ")}`);
            const lagL = !b.glass ? lagSum(x.el) : []; const lagTekst = lagL.map((l) => `${l.navn}${l.tykkelse ? ` ${String(l.tykkelse).replace(".", ",")} mm` : ""}${l.ant > 1 ? ` ×${l.ant}` : ""}`).join(" · ");
            if (lagL.length && lagPoster) { // vegg-/dekketypen blir en gruppe, lagene poster under den
              const kodeP = kodeAv(b.verdier[aktive.indexOf("bygningsdel")] ?? "") || kode; const soneP = x.et ?? (aktive.includes("etasje") ? b.verdier[aktive.indexOf("etasje")] ?? null : null);
              const utvalgP = x.et && deler.length > 1 ? [...utvalg, { felt: "Etasje", nokkel: "etasje", verdi: x.et }] : utvalg;
              nye.push({ id: ny(), niva, gruppe: true, kode: kodeP, tekst: tekstP, enhet: "", mengde: null, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0 });
              for (const l of lagL) { n++;
                nye.push({ id: ny(), niva: niva + 1, gruppe: false, kode: kodeP, tekst: `${l.navn}${l.tykkelse ? ` ${String(l.tykkelse).replace(".", ",")} mm` : ""}${l.ant > 1 ? ` (${l.ant} lag)` : ""}`, enhet: "m²",
                  mengde: Math.round(l.areal * 1000) / 1000, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, sone: soneP,
                  kilde3d: { modell: kilde, ...(aktivBygg ? { byggId: aktivBygg } : {}), utvalg: utvalgP, mengdeFelt: "_areal", mengdeNavn: "Areal", mengde: l.areal, faktor: l.vegg > 0 ? Math.round((l.areal / l.vegg) * 10000) / 10000 : l.ant, lag: l.navn, hentet: na } }); }
              for (const t of tilleggVegg(x.el, lagL)) { n++; nye.push({ id: ny(), niva: niva + 1, gruppe: false, kode: kodeP, tekst: t.tekst, enhet: t.enhet, mengde: t.mengde, merknad: t.merknad, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, sone: soneP }); }
              n--; continue;
            }
            nye.push({ id: ny(), niva, gruppe: false, kode: kodeAv(b.verdier[aktive.indexOf("bygningsdel")] ?? "") || kode, tekst: x.et && deler.length > 1 ? `${navn} – ${x.et}` : navn, enhet: ENH[m.k] ?? "stk", ...(lagTekst ? { merknad: `Oppbygging: ${lagTekst}` } : {}),
              mengde: Math.round(m.v * 1000) / 1000, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, sone: x.et ?? (aktive.includes("etasje") ? b.verdier[aktive.indexOf("etasje")] ?? null : null),
              kilde3d: { modell: kilde, ...(aktivBygg ? { byggId: aktivBygg } : {}), utvalg: x.et && deler.length > 1 ? [...utvalg, { felt: "Etasje", nokkel: "etasje", verdi: x.et }] : utvalg, mengdeFelt: m.k, mengdeNavn: { _areal: "Areal", _lengde: "Lengde", _volum: "Volum", _antall: "Antall", _vekt: "Vekt" }[m.k] ?? m.k, mengde: m.v, hentet: na } });
            if (!b.glass) for (const t of tilleggVegg(x.el, lagL)) { n++; nye.push({ id: ny(), niva, gruppe: false, kode: kodeAv(b.verdier[aktive.indexOf("bygningsdel")] ?? "") || kode, tekst: `${tekstP} – ${t.tekst.charAt(0).toLowerCase()}${t.tekst.slice(1)}`, enhet: t.enhet, mengde: t.mengde, merknad: t.merknad, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, sone: x.et ?? null }); } }
        }
        let j = gi + 1; while (j < poster.length && poster[j].niva > poster[gi].niva) j++; poster.splice(j, 0, ...nye);
      }
      // Varsling: poster som mangler riktig mengde i modellen, og mengder vi har regnet ut selv – ingenting skjer i det stille
      const vis = (l: string[]) => l.slice(0, 15).map((x) => `• ${x}`).join("\n") + (l.length > 15 ? `\n… og ${l.length - 15} til` : "");
      if (avvik.length && !confirm(`${avvik.length} av ${n} poster mangler riktig mengde i modellen og får en annen enhet:\n\n${vis(avvik)}\n\nSjekk mengdene i kalkylen etterpå. Legge dem inn likevel?`)) return;
      const p = await api(`/kalkyle/${valgt}`, { method: "PUT", body: JSON.stringify({ data: { ...k.data, poster }, navn: k.navn }) });
      if (!p.ok) { alert("Kunne ikke lagre i kalkylen"); return; } { const mf = await knyttModell(valgt, kilde); if (mf) alert(mf); } alert(`${n} poster er lagt i kalkylen «${k.navn}». Legg inn timer og priser – gjerne med «📚 Fra bibliotek».${regnet.length ? `\n\n${regnet.length} poster har mengder som ikke står i fila, men er regnet ut:\n${vis(regnet)}` : ""}`); lukk(); ferdig?.(valgt);
    } finally { setJobber(false); }
  };
  return <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 900, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={lukk}>
    <div className="card kdlg" style={{ width: "min(620px, 94vw)", margin: 0, display: "grid", gap: 12, boxSizing: "border-box" }} onClick={(e) => e.stopPropagation()}>
      <style>{KDLG_CSS}</style>
      <b style={{ fontSize: 16 }}>➕ Send alle til kalkyle</b>
      <span style={{ fontSize: 13 }}>{blader.length} grupper{aktive.length > 1 ? ` fordelt på ${toppNavn} ${feltTittel(aktive[0]).toLowerCase()}` : ""} blir {perEtasje ? "poster per etasje" : `${blader.length} poster`}. Øverste nivå ({aktive[0] ? feltTittel(aktive[0]) : "gruppen"}) blir grupper i kalkylen{aktive[0] === "bygningsdel" ? " – postene havner under riktig NS 3451-kode" : ""}.</span>
      {kontroll.length > 0 && <details style={{ fontSize: 13, background: "rgba(245,158,11,.10)", borderRadius: 8, padding: "6px 10px" }}><summary style={{ cursor: "pointer", fontWeight: 700 }}>🔍 Kontroll av modellen: {kontroll.length} {kontroll.length === 1 ? "merknad" : "merknader"}</summary>
        {kontroll.map((k, i) => <div key={i} style={{ marginTop: 6 }}><b>⚠ {k.tittel}</b>{k.l.length > 0 && <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{k.l.slice(0, 12).join(" · ")}{k.l.length > 12 ? ` … og ${k.l.length - 12} til` : ""}</div>}</div>)}</details>}
      {l === null ? <span>…</span> : <>
        <KalkyleValg l={l} setL={setL} valgt={valgt} setValgt={setValgt} startNy={nyKalkyle} navnForslag={nyKalkyle ? kilde.replace(/\.ifc$/i, "") : undefined} />
        <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Mengde<select value={mengde} onChange={(e) => setMengde(e.target.value)}>
          <option value="auto">Automatisk etter type (anbefalt)</option><option value="_areal">Areal for alle</option><option value="_lengde">Lengde for alle</option><option value="_volum">Volum for alle</option><option value="_antall">Antall for alle</option></select></label>
        {mengde === "auto" && <span className="hint">Vegger, dekker, tak og kledning: areal · bjelker, søyler, rør og kanaler: lengde · dører, vinduer og utstyr: antall · fundamenter: volum.</span>}
        <label className="kryss"><input type="checkbox" checked={perEtasje} onChange={(e) => setPerEtasje(e.target.checked)} /> Én post per etasje (etasjen blir sonen)</label>
        <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Vegger, dekker og tak<select value={lagPoster ? "lag" : "hel"} onChange={(e) => { const v = e.target.value === "lag"; setLagPoster(v); localStorage.setItem("sendalle_lag", v ? "1" : "0"); }}>
          <option value="lag">Lag for lag – én post per lag (gips, isolasjon, kledning …) i m²</option><option value="hel">Hel oppbygging – én post per vegg-/dekketype i m², lagene i merknaden</option></select></label>
        <span className="hint">{lagPoster ? "Vegg-/dekketypen blir en gruppe med lagene under." : "Pris oppbyggingen med én enhetspris – f.eks. en oppskrift i prisbiblioteket med samme navn som typen."}</span>
        {medLag && <label style={{ display: "grid", gap: 4, fontSize: 13 }}><span>Vegger og dekker er delt i lag i modellen. Ta med:</span>
          <select value={lagModus} onChange={(e) => setLagModus(e.target.value as "hele" | "lag")} style={{ width: "auto" }}><option value="hele">Hele vegger og dekker (vegg- og dekketypene)</option><option value="lag">Lag for lag (hvert materiallag for seg)</option></select>
          <span style={{ color: "var(--text-muted)" }}>Bare det ene tas med, så ingenting telles to ganger.</span></label>}
        <span className="hint">Tips: grupper etter <b>Bygningsdel (NS 3451)</b> og <b>Type</b> før du sender. Mangler modellen en mengde for en gruppe, brukes neste som finnes (areal → lengde → volum → antall).</span>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button className="secondary" onClick={lukk}>Avbryt</button><button disabled={jobber || !valgt || !blader.length} onClick={send}>{jobber ? "Sender …" : `➕ Send ${blader.length} grupper`}</button></div></>}
    </div></div>;
}

// ---------- «➕ Til kalkyle»: en gruppe fra mengdene blir en post i en kalkyle, med mengden og utvalget i modellen ----------
function TilKalkyle({ node, aktive, kilde, summer, lukk }: { node: Node; aktive: string[]; kilde: string; summer: { k: string; t: string; e: string }[]; lukk: () => void }) {
  const [l, setL] = useState<{ id: string; navn: string; prosjekt: string }[] | null>(null); const [valgt, setValgt] = useState(""); const [jobber, setJobber] = useState(false);
  const verdi = (k: string) => { let n = 0, har = false; for (const e of node.el) { const x = tallAv(e, k); if (x != null) { n += x; har = true; } } return har ? n : null; };
  const valg = [{ k: "_antall", t: "Antall", e: "stk" }, ...summer].map((x) => ({ ...x, v: x.k === "_antall" ? node.el.length : verdi(x.k) })).filter((x) => x.v != null && x.v !== 0);
  const [felt, setFelt] = useState(valg.find((x) => x.k === "_areal")?.k ?? valg.find((x) => x.k === "_lengde")?.k ?? valg[0]?.k ?? "_antall");
  const [tekst, setTekst] = useState(node.verdier.filter((v) => v !== "(tom)").slice(-2).join(" – "));
  // Kalkyle per etasje: én post per etasje (sone = etasjen); står gruppen allerede i én etasje, blir den sonen
  const etasjer = [...new Set(node.el.map((e) => e.etasje || "(uten etasje)"))].sort((a, b) => a.localeCompare(b, "nb", { numeric: true }));
  const [perEtasje, setPerEtasje] = useState(false); const etIdx = aktive.indexOf("etasje");
  useEffect(() => { api("/kalkyle/mine").then((r) => (r.ok ? r.json() : [])).then((x) => { setL(x); if (x[0]) setValgt(x[0].id); }).catch(() => setL([])); }, []);
  const v = valg.find((x) => x.k === felt);
  const kodeFra = () => { const i = aktive.indexOf("bygningsdel"); const m = i >= 0 ? /^(\d{2,3})/.exec(node.verdier[i] ?? "") : null; return m ? m[1] : ""; };
  const send = async () => {
    if (!valgt || !v) return; setJobber(true);
    try {
      const r = await api(`/kalkyle/${valgt}`); if (!r.ok) { alert("Fant ikke kalkylen"); return; } const k = await r.json(); const data = k.data;
      const kode = kodeFra(); const enhet = v.e === "m²" || v.e === "m" || v.e === "m³" || v.e === "kg" ? v.e : "stk"; const na = new Date().toISOString();
      const utvalg = aktive.slice(0, node.niva + 1).map((f, i) => ({ felt: feltTittel(f), nokkel: f, verdi: node.verdier[i] }));
      const mengdeAv = (el: typeof node.el) => (v.k === "_antall" ? el.length : el.reduce((n, e) => n + (tallAv(e, v.k) ?? 0), 0));
      const lag = (tk: string, sone: string | null, ekstra: { felt: string; nokkel: string; verdi: string }[], m: number) => ({ id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5), niva: 1, gruppe: false, kode, tekst: tk, enhet,
        mengde: Math.round(m * 1000) / 1000, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, sone,
        kilde3d: { modell: kilde, ...(aktivBygg ? { byggId: aktivBygg } : {}), utvalg: [...utvalg, ...ekstra], mengdeFelt: v.k, mengdeNavn: v.t, mengde: m, hentet: na } });
      const poster = perEtasje && etasjer.length > 1
        ? etasjer.map((et) => lag(`${tekst} – ${et}`, et, [{ felt: "Etasje", nokkel: "etasje", verdi: et }], mengdeAv(node.el.filter((e) => (e.etasje || "(uten etasje)") === et))))
        : [lag(tekst, etIdx >= 0 && etIdx <= node.niva ? node.verdier[etIdx] : etasjer.length === 1 ? etasjer[0] : null, [], Number(v.v))];
      // Under gruppen med samme NS 3451-kode (to siffer) hvis den finnes, ellers nederst
      const l2 = [...data.poster]; const gi = kode ? l2.findIndex((p: any) => p.gruppe && p.kode === kode.slice(0, 2)) : -1;
      if (gi >= 0) { let j = gi + 1; while (j < l2.length && l2[j].niva > l2[gi].niva) j++; l2.splice(j, 0, ...poster.map((p) => ({ ...p, niva: l2[gi].niva + 1 }))); } else l2.push(...poster.map((p) => ({ ...p, niva: 0 })));
      const p = await api(`/kalkyle/${valgt}`, { method: "PUT", body: JSON.stringify({ data: { ...data, poster: l2 }, navn: k.navn }) });
      if (!p.ok) { alert("Kunne ikke lagre i kalkylen"); return; } { const mf = await knyttModell(valgt, kilde); if (mf) alert(mf); } alert(poster.length > 1 ? `${poster.length} poster (én per etasje) er lagt i kalkylen «${k.navn}».` : `«${tekst}» er lagt i kalkylen «${k.navn}» med ${Number(v.v).toLocaleString("nb-NO", { maximumFractionDigits: 2 })} ${enhet}.`); lukk();
    } finally { setJobber(false); }
  };
  return <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 900, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={lukk}>
    <div className="card kdlg" style={{ width: "min(560px, 94vw)", margin: 0, display: "grid", gap: 12, boxSizing: "border-box" }} onClick={(e) => e.stopPropagation()}>
      <style>{KDLG_CSS}</style>
      <b style={{ fontSize: 16 }}>➕ Til kalkyle</b>
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{node.verdier.join(" › ")} · {node.el.length} deler</span>
      {l === null ? <span>…</span> : <>
        <KalkyleValg l={l} setL={setL} valgt={valgt} setValgt={setValgt} />
        <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Mengde<select value={felt} onChange={(e) => setFelt(e.target.value)}>{valg.map((x) => <option key={x.k} value={x.k}>{x.t}: {Number(x.v).toLocaleString("nb-NO", { maximumFractionDigits: 2 })} {x.e}</option>)}</select></label>
        <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Tekst på posten<input value={tekst} onChange={(e) => setTekst(e.target.value)} /></label>
        {etasjer.length > 1 && <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={perEtasje} onChange={(e) => setPerEtasje(e.target.checked)} /> Én post per etasje ({etasjer.length}: {etasjer.slice(0, 4).join(", ")}{etasjer.length > 4 ? " …" : ""}) – etasjen blir sonen</label>}
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{kodeFra() ? `Legges under NS 3451 ${kodeFra().slice(0, 2)} hvis gruppen finnes i kalkylen.` : "Grupper etter «Bygningsdel (NS 3451)» for å få koden med."} Priser og timer legger du inn i kalkylen.</span>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button className="secondary" onClick={lukk}>Avbryt</button><button disabled={jobber || !valgt} onClick={send}>{jobber ? "Legger til …" : "➕ Legg til"}</button></div></>}
    </div></div>;
}

// ---------- Dør- og vindusskjema ----------
type Kol = { k: string; t: string; f: (e: Element) => Verdi | null; tall?: boolean; bredde?: number };
const DV: Kol[] = [
  { k: "merke", t: "Merke", f: (e) => e.merke || null, bredde: 9 },
  { k: "hva", t: "Dør / vindu", f: (e) => (e.klasse.startsWith("IFCDOOR") ? "Dør" : "Vindu"), bredde: 7 },
  { k: "type", t: "Type", f: (e) => (e.type === "(uten type)" ? null : e.type), bredde: 20 },
  { k: "etasje", t: "Etasje", f: (e) => e.etasje || null, bredde: 10 },
  { k: "bredde", t: "Bredde (mm)", f: (e) => e.bredde, tall: true, bredde: 8 },
  { k: "hoyde", t: "Høyde (mm)", f: (e) => e.hoyde, tall: true, bredde: 8 },
  { k: "slag", t: "Slag / åpning", f: (e) => e.operasjon || prop(e, ["OperationType", "Slagretning", "HandingType", "Handing"]), bredde: 13 },
  { k: "brann", t: "Brannklasse", f: (e) => prop(e, ["FireRating", "Brannklasse", "Brannmotstand", "Fire Rating"]), bredde: 9 },
  { k: "lyd", t: "Lyd (dB)", f: (e) => prop(e, ["AcousticRating", "Lydklasse", "Lydreduksjon", "SoundReduction", "Rw"]), bredde: 8 },
  { k: "u", t: "U-verdi", f: (e) => prop(e, ["ThermalTransmittance", "U-verdi", "UValue", "U-value"]), bredde: 7 },
  { k: "ute", t: "Utvendig", f: (e) => prop(e, ["IsExternal"]), bredde: 7 },
  { k: "uu", t: "Universell utf.", f: (e) => prop(e, ["HandicapAccessible", "UniversellUtforming"]), bredde: 8 },
  { k: "romning", t: "Rømningsvei", f: (e) => prop(e, ["FireExit"]), bredde: 8 },
  { k: "selvlukk", t: "Selvlukkende", f: (e) => prop(e, ["SelfClosing"]), bredde: 8 },
  { k: "sikkerhet", t: "Innbruddsklasse", f: (e) => prop(e, ["SecurityRating", "Innbruddsklasse"]), bredde: 9 },
  { k: "produsent", t: "Produsent", f: (e) => prop(e, ["Manufacturer", "Produsent"]), bredde: 12 },
  { k: "produkt", t: "Produkt", f: (e) => prop(e, ["ModelLabel", "ModelReference", "ProductName", "Produkt"]), bredde: 12 },
  { k: "materiale", t: "Materiale", f: (e) => e.materiale || null, bredde: 12 },
];
const STD_DV = ["merke", "hva", "type", "etasje", "bredde", "hoyde", "slag", "brann", "lyd", "u", "ute", "produsent"];
function DorVindu({ d, t, kilde, valgtEid }: { d: Data; t: IfcTilgang; kilde: string; valgtEid: number | null }) {
  const lagret = (k: string, std: any) => { try { return JSON.parse(localStorage.getItem(`ifc_dv_${k}`) ?? "") ?? std; } catch { return std; } };
  const [hva, setHva] = useState<"begge" | "dor" | "vindu">(() => lagret("hva", "begge"));
  const [perType, setPerType] = useState<boolean>(() => lagret("pertype", false));
  const [vis, setVis] = useState<string[]>(() => lagret("kol", STD_DV));
  const [sok, setSok] = useState(""); const [eta, setEta] = useState("");
  const [sort, setSort] = useState<{ k: string; ned: boolean }>({ k: "merke", ned: false }); const [valgt, setValgt] = useState<string | null>(null);
  useEffect(() => { localStorage.setItem("ifc_dv_hva", JSON.stringify(hva)); localStorage.setItem("ifc_dv_pertype", JSON.stringify(perType)); localStorage.setItem("ifc_dv_kol", JSON.stringify(vis)); }, [hva, perType, vis]);
  const alleKol: Kol[] = useMemo(() => [...DV, ...[...d.tekstFelt, ...d.tallFelt].map((k) => ({ k, t: propNavn(k), f: (e: Element) => e.felt[k] ?? null, tall: d.tallFelt.includes(k), bredde: 10 }))], [d]);
  const kol = vis.map((k) => alleKol.find((c) => c.k === k)).filter(Boolean) as Kol[];
  const dv = useMemo(() => d.el.filter((e) => /^IFC(DOOR|WINDOW)($|STANDARDCASE)/.test(e.klasse) && (hva === "begge" || (hva === "dor") === e.klasse.startsWith("IFCDOOR"))), [d, hva]);
  const etasjer = useMemo(() => [...new Set(dv.map((e) => e.etasje).filter(Boolean))], [dv]);
  const utvalg = useMemo(() => { const s = sok.trim().toLowerCase(); return dv.filter((e) => (!eta || e.etasje === eta) && (!s || alleKol.some((c) => String(c.f(e) ?? "").toLowerCase().includes(s)))); }, [dv, sok, eta, alleKol]);
  type Rad = { nokkel: string; el: Element[]; verdier: (Verdi | null)[] };
  const rader: Rad[] = useMemo(() => {
    let l: Rad[];
    if (!perType) l = utvalg.map((e) => ({ nokkel: `#${e.eid}`, el: [e], verdier: kol.map((c) => c.f(e)) }));
    else {
      const sk = kol.filter((c) => c.k !== "merke" && c.k !== "etasje"); const m = new Map<string, Element[]>();
      for (const e of utvalg) { const n = JSON.stringify(sk.map((c) => c.f(e))); m.set(n, [...(m.get(n) ?? []), e]); }
      l = [...m.entries()].map(([n, x]) => ({ nokkel: n, el: x, verdier: kol.map((c) => (c.k === "merke" ? [...new Set(x.map((e) => e.merke).filter(Boolean))].sort((a, b) => a.localeCompare(b, "nb", { numeric: true })).join(", ") || null : c.k === "etasje" ? [...new Set(x.map((e) => e.etasje).filter(Boolean))].join(", ") || null : c.f(x[0]))) }));
    }
    const i = kol.findIndex((c) => c.k === sort.k);
    l.sort((a, b) => { const x = sort.k === "_antall" ? a.el.length : a.verdier[i], y = sort.k === "_antall" ? b.el.length : b.verdier[i];
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "nb", { numeric: true }); return sort.ned ? -r : r; });
    return l;
  }, [utvalg, perType, vis, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  const radRef = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => { if (valgtEid == null) return; const r = rader.find((x) => x.el.some((e) => e.eid === valgtEid)); if (!r) return; setValgt(r.nokkel); setTimeout(() => radRef.current?.scrollIntoView({ block: "nearest" }), 50); }, [valgtEid]); // eslint-disable-line react-hooks/exhaustive-deps
  const mangler = (c: Kol) => utvalg.length > 0 && utvalg.every((e) => c.f(e) == null);
  const eksport = (pdf: boolean) => {
    const k2 = [...(perType ? [{ tittel: "Antall", bredde: 6, tall: true }] : []), ...kol.map((c) => ({ tittel: c.t, bredde: c.bredde ?? 10, tall: !!c.tall }))];
    const r2 = rader.map((r) => [...(perType ? [r.el.length] : []), ...r.verdier]);
    const tittel = hva === "dor" ? "Dørskjema" : hva === "vindu" ? "Vindusskjema" : "Dør- og vindusskjema";
    const info = [perType ? "per type" : `${utvalg.length} stk`, eta && `Etasje: ${eta}`, sok && `Søk: ${sok}`].filter(Boolean).join(" · ");
    if (pdf) return lagFil("/modell-eksport/pdf", { type: tittel, tittel, kilde, info, liggende: true, kolonner: k2, rader: r2.map((r) => r.map((x) => (x == null ? "" : typeof x === "number" ? visVerdi(x, "mm") : String(x)))) }, "", true);
    return lagFil("/modell-eksport/excel", { filnavn: `${tittel} ${renNavn(kilde)}`, kilde, ark: [{ navn: tittel.slice(0, 30), kolonner: k2, rader: r2 }] }, `${tittel} ${renNavn(kilde)}.xlsx`, false);
  };
  const hode = (k: string, tittel: string, tall = false, tom = false) => <th key={k} className={tall ? "tall" : ""} onClick={() => setSort((s) => ({ k, ned: s.k === k ? !s.ned : false }))} title={tom ? "Ingen av dørene/vinduene har denne verdien i modellen" : undefined} style={tom ? { opacity: 0.55 } : undefined}>{tittel}{sort.k === k ? (sort.ned ? " ▼" : " ▲") : ""}</th>;
  if (!dv.length && hva === "begge") return <div className="ifct-merk" style={{ padding: 20, textAlign: "center" }}>Modellen har ingen dører eller vinduer (IfcDoor / IfcWindow).</div>;
  return (
    <>
      <div className="ifct-linje">
        {([["begge", "Begge"], ["dor", "Dører"], ["vindu", "Vinduer"]] as const).map(([k, tt]) => <button key={k} className={hva === k ? "" : "secondary"} onClick={() => setHva(k)}>{tt}</button>)}
        <span style={{ width: 8 }} />
        <button className={!perType ? "" : "secondary"} onClick={() => setPerType(false)}>Per stk</button>
        <button className={perType ? "" : "secondary"} onClick={() => setPerType(true)}>Per type</button>
        <VelgFelt tittel="Kolonner" valgt={vis} alle={alleKol.map((c) => ({ k: c.k, t: DV.includes(c) ? c.t : c.k }))} sett={setVis} enh={d.enh} />
        <button className="secondary" onClick={() => setVis(STD_DV)} title="Tilbake til standardkolonnene">Standard</button>
      </div>
      <div className="ifct-linje">
        <input type="search" placeholder="Søk (merke, type, brannklasse …)" value={sok} onChange={(e) => setSok(e.target.value)} />
        {etasjer.length > 0 && <select value={eta} onChange={(e) => setEta(e.target.value)}><option value="">Alle etasjer</option>{etasjer.map((k) => <option key={k}>{k}</option>)}</select>}
        <span className="ifct-merk">{perType ? `${rader.length} typer · ${utvalg.length} stk` : `${utvalg.length} stk`}</span>
        <span style={{ flex: 1 }} />
        <button className="secondary" disabled={!valgt} onClick={() => t.isoler(rader.find((r) => r.nokkel === valgt)?.el.map((e) => e.eid) ?? null)}>Vis bare valgte i 3D</button>
        <button className="secondary" onClick={() => { t.isoler(null); t.merk([]); setValgt(null); }}>Vis alt</button>
        <button className="secondary" onClick={() => eksport(false)}>Excel</button>
        <button className="secondary" onClick={() => eksport(true)}>PDF</button>
      </div>
      <div className="ifct-tab">
        <table>
          <thead><tr>{perType && hode("_antall", "Antall", true)}{kol.map((c) => hode(c.k, c.t, c.tall, mangler(c)))}</tr></thead>
          <tbody>
            {rader.map((r) => (
              <tr key={r.nokkel} ref={valgt === r.nokkel ? radRef : undefined} className={`rad${valgt === r.nokkel ? " valgt" : ""}`} onClick={() => { setValgt(r.nokkel); t.merk(r.el.map((e) => e.eid), true); }}>
                {perType && <td className="tall" style={{ fontWeight: 700 }}>{r.el.length}</td>}
                {r.verdier.map((x, i) => <td key={i} className={`${kol[i].tall ? "tall" : ""}${x == null ? " tom" : ""}`} title={x == null ? "" : String(x)}>{x == null ? "–" : visVerdi(x, kol[i].k === "bredde" || kol[i].k === "hoyde" ? "mm" : d.enh[kol[i].k])}</td>)}
              </tr>
            ))}
            {!rader.length && <tr><td colSpan={kol.length + 1} className="tom" style={{ padding: 18, textAlign: "center" }}>Ingen dører eller vinduer passer filteret.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="ifct-merk" style={{ marginTop: 6 }}>«–» betyr at verdien ikke finnes i modellen. Grå kolonneoverskrift: ingen i utvalget har verdien – det må legges inn av den som lager modellen.</div>
    </>
  );
}

// ---------- Full Excel-eksport: alt gruppert, valgfritt innhold ----------
type EksportValg = { ark: Record<string, boolean>; fag: string[] | null; etasjer: string[] | null; egenskaper: boolean };
const ARK: { k: string; t: string; om: string }[] = [
  { k: "oversikt", t: "Oversikt per fag", om: "fag → bygningsdel → kategori, med summer" },
  { k: "type", t: "Per type", om: "fag, kategori og type – én rad per type" },
  { k: "materiale", t: "Per materiale", om: "alle materialtyper, også hvert lag i vegger og dekker (tykkelse og volum)" },
  { k: "etasje", t: "Per etasje", om: "etasje → fag → kategori" },
  { k: "dv", t: "Dør- og vindusskjema", om: "per stk og per type" },
  { k: "deler", t: "Alle deler", om: "én rad per del i modellen" },
];
const STD_VALG: EksportValg = { ark: Object.fromEntries(ARK.map((a) => [a.k, true])), fag: null, etasjer: null, egenskaper: false };
const r3 = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 1000);
async function fullEksport(d: Data, kilde: string, valg: EksportValg) {
  const el = d.el.filter((e) => (!valg.fag || valg.fag.includes(e.fag)) && (!valg.etasjer || valg.etasjer.includes(e.etasje || "(uten etasje)")));
  if (!el.length) { alert("Ingen deler passer valget – velg minst ett fag og én etasje."); return; }
  const sumK = SUMMER.filter((s) => el.some((e) => tallAv(e, s.k) != null));
  const sumKol = sumK.map((s) => ({ tittel: `${s.t} (${s.e})`, bredde: 12, tall: true }));
  const sum = (l: Element[]) => sumK.map((s) => { let n = 0, har = false; for (const e of l) { const x = tallAv(e, s.k); if (x != null) { n += x; har = true; } } return har ? r3(n) : null; });
  const grupper = (l: Element[], f: (e: Element) => string) => { const m = new Map<string, Element[]>(); for (const e of l) { const k = f(e) || "(tom)"; m.set(k, [...(m.get(k) ?? []), e]); } return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "nb", { numeric: true })); };
  const tre = (l: Element[], nivaer: ((e: Element) => string)[], tittel: string, navn: string) => {
    const rader: (string | number | null)[][] = [], fet: number[] = [], innrykk: number[] = [];
    const gaa = (x: Element[], n: number) => { for (const [k, y] of grupper(x, nivaer[n])) { if (n === 0) fet.push(rader.length); innrykk.push(n); rader.push([k, y.length, ...sum(y)]); if (n + 1 < nivaer.length) gaa(y, n + 1); } };
    gaa(l, 0); fet.push(rader.length); innrykk.push(0); rader.push(["Totalt", l.length, ...sum(l)]);
    return { navn, kolonner: [{ tittel, bredde: 34 }, { tittel: "Antall", bredde: 9, tall: true }, ...sumKol], rader, fet, innrykk };
  };
  const ark: any[] = [];
  const ns = el.filter((e) => e.ns).length; const modellNavn = [...new Set(el.map((e) => e.modell))];
  const modellfag = modellNavn.map((n) => `${n.replace(/\.ifc$/i, "")}: ${MODELLFAG.exec(n)?.[2] ?? "ikke angitt i filnavnet"}`).join(" · ");
  ark.push({ navn: "Info", kolonner: [{ tittel: "Opplysning", bredde: 26 }, { tittel: "Verdi", bredde: 60 }], rader: [
    ["Modell", kilde], ["Modeller", modellNavn.join(", ")], ["Fagmodell (fra filnavnet)", modellfag], ["Eksportert", new Date().toLocaleString("nb-NO")], ["Antall deler", el.length],
    ["Fag hentet fra", ns ? `NS 3451 i modellen for ${ns} av ${el.length} deler – resten etter IFC-klassen` : "IFC-klassen (modellen har ikke NS 3451-koder)"],
    ["Utvalg", `${valg.fag ? `fag: ${valg.fag.join(", ")}` : "alle fag"} · ${valg.etasjer ? `etasjer: ${valg.etasjer.join(", ")}` : "alle etasjer"}`],
    ["Mengder", "Lengde, areal, volum og vekt er den beste mengden hver del har i modellen (netto foran brutto). Tom celle = mangler i modellen."],
  ] });
  // Materialliste og kappliste (regnet ut fra formen) rett etter Info – bjelker, stendere og lekter per dimensjon
  { const ml = lagMaterialliste(el); if (ml.rader.length) { const sm = ml.rader.reduce((x, r) => ({ a: x.a + r.antall, l: x.l + r.lm, v: x.v + r.vol }), { a: 0, l: 0, v: 0 });
    ark.push({ navn: "Materialliste", kolonner: [{ tittel: "Dimensjon (mm)", bredde: 16 }, { tittel: "Antall", bredde: 9, tall: true }, { tittel: "Løpemeter", bredde: 12, tall: true }, { tittel: "Volum (m³)", bredde: 12, tall: true }],
      rader: [...ml.rader.map((r) => [r.dim, r.antall, Math.round(r.lm * 10) / 10, Math.round(r.vol * 1000) / 1000]), ["Totalt", sm.a, Math.round(sm.l * 10) / 10, Math.round(sm.v * 1000) / 1000]], fet: [ml.rader.length] });
    ark.push({ navn: "Kappliste", kolonner: [{ tittel: "Dimensjon (mm)", bredde: 16 }, { tittel: "Lengde (mm)", bredde: 12, tall: true }, { tittel: "Antall", bredde: 9, tall: true }, { tittel: "Løpemeter", bredde: 12, tall: true }],
      rader: ml.rader.flatMap((r) => [...r.lengder.entries()].sort((x, y) => y[0] - x[0]).map(([l, n]) => [r.dim, l, n, Math.round((l * n) / 100) / 10])) }); } }
  if (valg.ark.oversikt) ark.push(tre(el, [(e) => e.fag, (e) => e.bygningsdel || "(uten bygningsdel)", (e) => e.kategori], "Fag / bygningsdel / kategori", "Oversikt per fag"));
  if (valg.ark.type) { const m = new Map<string, Element[]>(); for (const e of el) { const k = JSON.stringify([e.fag, e.bygningsdel, e.kategori, e.type, e.materiale]); m.set(k, [...(m.get(k) ?? []), e]); }
    const rader = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "nb", { numeric: true })).map(([k, l]) => [...(JSON.parse(k) as string[]), l.length, ...sum(l)]);
    ark.push({ navn: "Per type", kolonner: [{ tittel: "Fag", bredde: 18 }, { tittel: "Bygningsdel", bredde: 20 }, { tittel: "Kategori", bredde: 18 }, { tittel: "Type", bredde: 30 }, { tittel: "Materiale", bredde: 26 }, { tittel: "Antall", bredde: 9, tall: true }, ...sumKol], rader }); }
  if (valg.ark.materiale) { type M = { fag: string; navn: string; tykk: number | null; deler: Set<number>; areal: number | null; volum: number | null; lengde: number | null; vekt: number | null };
    const m = new Map<string, M>(); const leggTil = (x: number | null, y: number | null) => (y == null ? x : (x ?? 0) + y);
    for (const e of el) { const lag = e.lag.length ? e.lag : [{ navn: "(uten materiale)", tykkelse: null }]; const ett = lag.length === 1;
      for (const l of lag) { const k = JSON.stringify([e.fag, l.navn, l.tykkelse]); const x = m.get(k) ?? { fag: e.fag, navn: l.navn, tykk: l.tykkelse, deler: new Set<number>(), areal: null, volum: null, lengde: null, vekt: null };
        x.deler.add(e.eid); x.areal = leggTil(x.areal, e.areal); x.lengde = leggTil(x.lengde, e.lengde);
        x.volum = leggTil(x.volum, l.tykkelse != null && e.areal != null ? (l.tykkelse / 1000) * e.areal : ett ? e.volum : null); if (ett) x.vekt = leggTil(x.vekt, e.vekt); m.set(k, x); } }
    const rader = [...m.values()].sort((a, b) => `${a.fag}|${a.navn}`.localeCompare(`${b.fag}|${b.navn}`, "nb", { numeric: true }) || (a.tykk ?? 0) - (b.tykk ?? 0)).map((x) => [x.fag, x.navn, x.tykk, x.deler.size, r3(x.areal), r3(x.volum), r3(x.lengde), r3(x.vekt)]);
    ark.push({ navn: "Per materiale", kolonner: [{ tittel: "Fag", bredde: 18 }, { tittel: "Materiale", bredde: 34 }, { tittel: "Lagtykkelse (mm)", bredde: 11, tall: true }, { tittel: "Antall deler", bredde: 10, tall: true },
      { tittel: "Areal (m²)", bredde: 12, tall: true }, { tittel: "Volum (m³)", bredde: 12, tall: true }, { tittel: "Lengde (m)", bredde: 12, tall: true }, { tittel: "Vekt (kg)", bredde: 12, tall: true }], rader }); }
  if (valg.ark.etasje) ark.push(tre(el, [(e) => e.etasje || "(uten etasje)", (e) => e.fag, (e) => e.kategori], "Etasje / fag / kategori", "Per etasje"));
  if (valg.ark.dv) { const dv = el.filter((e) => /^IFC(DOOR|WINDOW)($|STANDARDCASE)/.test(e.klasse)); const kol = STD_DV.map((k) => DV.find((c) => c.k === k)!).filter(Boolean);
    if (dv.length) {
      const sortert = [...dv].sort((a, b) => a.merke.localeCompare(b.merke, "nb", { numeric: true }));
      ark.push({ navn: "Dører og vinduer", kolonner: kol.map((c) => ({ tittel: c.t, bredde: c.bredde ?? 10, tall: !!c.tall })), rader: sortert.map((e) => kol.map((c) => c.f(e))) });
      const sk = kol.filter((c) => c.k !== "merke" && c.k !== "etasje"); const m = new Map<string, Element[]>(); for (const e of dv) { const k = JSON.stringify(sk.map((c) => c.f(e))); m.set(k, [...(m.get(k) ?? []), e]); }
      ark.push({ navn: "Dører og vinduer per type", kolonner: [{ tittel: "Antall", bredde: 7, tall: true }, ...sk.map((c) => ({ tittel: c.t, bredde: c.bredde ?? 10, tall: !!c.tall })), { tittel: "Merker", bredde: 30 }],
        rader: [...m.values()].map((l) => [l.length, ...sk.map((c) => c.f(l[0])), [...new Set(l.map((e) => e.merke).filter(Boolean))].sort((a, b) => a.localeCompare(b, "nb", { numeric: true })).join(", ")]) });
    } }
  if (valg.ark.deler) { const egne = valg.egenskaper ? [...d.tekstFelt, ...d.tallFelt].filter((k) => el.some((e) => e.felt[k] != null)).slice(0, 400) : [];
    ark.push({ navn: "Alle deler", kolonner: [...["Modell", "Fag", "Bygningsdel", "Kategori", "Type", "Etasje", "Materiale", "IFC-klasse", "Navn", "Merke", "GlobalId"].map((t) => ({ tittel: t, bredde: 18 })), ...sumKol, ...egne.map((k) => ({ tittel: k, bredde: 16, tall: d.tallFelt.includes(k) }))],
      rader: el.map((e) => [e.modell, e.fag, e.bygningsdel, e.kategori, e.type, e.etasje, e.materiale, e.klasse, e.navn, e.merke, e.globalId, ...sumK.map((s) => r3(tallAv(e, s.k))), ...egne.map((k) => e.felt[k] ?? null)]) }); }
  const body = { filnavn: `Mengder ${renNavn(kilde)}`, kilde, ark };
  if (JSON.stringify(body).length > 9_500_000) { alert("Eksporten blir for stor. Slå av «Ta med alle egenskaper» eller velg færre fag/etasjer."); return; }
  await lagFil("/modell-eksport/excel", body, `Mengder ${renNavn(kilde)}.xlsx`, false);
}
function EksportValgPanel({ d, valg, sett, lukk, eksporter }: { d: Data; valg: EksportValg; sett: (v: EksportValg) => void; lukk: () => void; eksporter: () => void }) {
  const fag = [...new Set(d.el.map((e) => e.fag))].sort((a, b) => a.localeCompare(b, "nb", { numeric: true }));
  const etasjer = [...new Set(d.el.map((e) => e.etasje || "(uten etasje)"))];
  const liste = (alle: string[], valgt: string[] | null, ny: (l: string[] | null) => void) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px" }}>
      {alle.map((x) => <label key={x} style={{ display: "flex", gap: 5, alignItems: "center", fontSize: 13 }}><input type="checkbox" style={{ width: "auto" }} checked={!valgt || valgt.includes(x)}
        onChange={(e) => { const l = new Set(valgt ?? alle); if (e.target.checked) l.add(x); else l.delete(x); ny(l.size === alle.length ? null : alle.filter((y) => l.has(y))); }} />{x}<span className="ifct-merk">({d.el.filter((z) => (z.fag === x || (z.etasje || "(uten etasje)") === x)).length})</span></label>)}
    </div>);
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12, marginBottom: 10, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center" }}><b style={{ flex: 1 }}>Hva skal være med i Excel-fila?</b><button className="secondary" onClick={lukk}>Lukk</button></div>
      <div style={{ display: "grid", gap: 4 }}>
        {ARK.map((a) => <label key={a.k} style={{ display: "flex", gap: 6, alignItems: "baseline", fontSize: 13 }}><input type="checkbox" style={{ width: "auto" }} checked={!!valg.ark[a.k]} onChange={(e) => sett({ ...valg, ark: { ...valg.ark, [a.k]: e.target.checked } })} />
          <b>{a.t}</b><span className="ifct-merk">– {a.om}</span></label>)}
        {valg.ark.deler && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginLeft: 22 }}><input type="checkbox" style={{ width: "auto" }} checked={valg.egenskaper} onChange={(e) => sett({ ...valg, egenskaper: e.target.checked })} />Ta med alle egenskaper som kolonner<span className="ifct-merk">(stor fil)</span></label>}
      </div>
      <div><div className="ifct-merk" style={{ marginBottom: 3 }}>Fag</div>{liste(fag, valg.fag, (l) => sett({ ...valg, fag: l }))}</div>
      {etasjer.length > 1 && <div><div className="ifct-merk" style={{ marginBottom: 3 }}>Etasjer</div>{liste(etasjer, valg.etasjer, (l) => sett({ ...valg, etasjer: l }))}</div>}
      <div style={{ display: "flex", gap: 8 }}><button onClick={eksporter}>📥 Eksporter til Excel</button><button className="secondary" onClick={() => sett(STD_VALG)}>Velg alt</button></div>
    </div>
  );
}

// ---------- Panelet under 3D-modellen ----------
// Delene som hører til en kalkylepost (utvalget som ble lagret da posten ble hentet fra modellen)
export function finnDeler(d: KData, utvalg: { felt: string; nokkel?: string; verdi: string }[]): number[] {
  const nk = (u: { felt: string; nokkel?: string }) => u.nokkel ?? GRUNN.find((g) => g.t === u.felt)?.k ?? u.felt;
  // «globalIder»: liste med GlobalId (f.eks. elementer importert fra SmartKalk)
  const lister = utvalg.map((u) => (nk(u) === "globalIder" ? new Set(String(u.verdi).split(/\s+/)) : null));
  return d.el.filter((e) => utvalg.every((u, k) => (lister[k] ? lister[k]!.has(e.globalId) : (tekstAv(e, nk(u)) || "(tom)") === u.verdi))).map((e) => e.eid);
}
let aktivBygg: string | null = null; // prosjektmodellen som er åpen (lagres på postene, så kalkylen kan åpne samme modell)
let aktivFil: File | null = null; // eller fila fra maskinen – lastes opp og lagres med kalkylen
// Kalkylen husker modellen den er laget fra: prosjektmodellen, eller fila (lastes opp første gang, eller når den er en annen)
export async function knyttModell(kalkyleId: string, navn: string): Promise<string> {
  try {
    if (aktivBygg) { const r = await api(`/kalkyle-modell/${kalkyleId}/prosjekt`, { method: "PUT", body: JSON.stringify({ byggId: aktivBygg, navn }) }); return r.ok ? "" : "Modellen ble ikke knyttet til kalkylen."; }
    if (aktivFil) { const i = await api(`/kalkyle-modell/${kalkyleId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (i?.fil && i.navn === aktivFil.name && Number(i.storrelse) === aktivFil.size) return "";
      const r = await api(`/kalkyle-modell/${kalkyleId}/fil`, { method: "PUT", headers: { "Content-Type": "application/octet-stream", "x-filnavn": encodeURIComponent(aktivFil.name) }, body: aktivFil });
      const x = r.ok ? null : await r.json().catch(() => ({})); return r.ok ? "" : `Modellfila ble ikke lagret med kalkylen${x?.feil ? `: ${x.feil}` : ""}. Velg den med «📂 Fil» i kalkylen.`; }
  } catch { return "Modellen ble ikke knyttet til kalkylen."; }
  return "";
}
// Brukes av «Ny kalkyle fra IFC-fil»: modellen som sendes, og grupperingstreet (som i Mengder, sortert etter navn)
export function settAktivModell(fil: File | null, byggId: string | null) { aktivFil = fil; aktivBygg = byggId; }
export function byggTre(el: Element[], aktive: string[]): Node[] {
  const bygg = (l: Element[], niva: number, sti: string, verdier: string[] = []): Node[] => {
    if (niva >= aktive.length) return [];
    const m = new Map<string, Element[]>(); for (const e of l) { const n = tekstAv(e, aktive[niva]) || "(tom)"; m.set(n, [...(m.get(n) ?? []), e]); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "nb", { numeric: true })).map(([navn, x]) => ({ navn, sti: `${sti}/${navn}`, niva, el: x, verdier: [...verdier, navn], barn: bygg(x, niva + 1, `${sti}/${navn}`, [...verdier, navn]) }));
  };
  return bygg(el, 0, "");
}
export default function IfcTabeller({ t, kilde, valgtEid, fyll, byggId, fil }: { t: IfcTilgang; kilde: string; valgtEid: number | null; fyll?: boolean; byggId?: string; fil?: File }) {
  aktivBygg = byggId ?? null; aktivFil = byggId ? null : fil ?? null;
  const [fane, setFane] = useState<"mengder" | "mat" | "dv" | "kontroll">(() => { const x = localStorage.getItem("ifc_fane"); return x === "dv" || x === "kontroll" || x === "mat" ? x : "mengder"; });
  const [d, setD] = useState<Data | null>(null); const [fremdrift, setFremdrift] = useState(0); const [feil, setFeil] = useState("");
  useEffect(() => { localStorage.setItem("ifc_fane", fane); }, [fane]);
  useEffect(() => {
    let stopp = false; setD(null); setFeil(""); setFremdrift(0);
    lesModell(t, (p) => { if (!stopp) setFremdrift(p); }).then((x) => { if (!stopp) setD(x); }).catch((e) => { if (!stopp) setFeil(String(e?.message ?? e)); });
    return () => { stopp = true; };
  }, [t]);
  const antDV = d ? d.el.filter((e) => /^IFC(DOOR|WINDOW)($|STANDARDCASE)/.test(e.klasse)).length : 0;
  const [valg, setValg] = useState<EksportValg>(() => { try { return { ...STD_VALG, ...JSON.parse(localStorage.getItem("ifc_eksportvalg") ?? "{}"), fag: null, etasjer: null }; } catch { return STD_VALG; } });
  const [visValg, setVisValg] = useState(false); const [jobber, setJobber] = useState(false);
  const settValg = (x: EksportValg) => { setValg(x); localStorage.setItem("ifc_eksportvalg", JSON.stringify({ ark: x.ark, egenskaper: x.egenskaper })); };
  const eksporter = async () => { if (!d || jobber) return; setJobber(true); try { await fullEksport(d, kilde, valg); } finally { setJobber(false); } };
  return (
    <div className={`card ifct${fyll ? " fyll" : ""}`} style={{ marginTop: fyll ? 0 : 12, padding: 14, maxWidth: "none", boxSizing: "border-box", ...(fyll ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column", marginBottom: 0 } : {}) }}>
      <style>{CSS}</style>
      <div className="ifct-faner" role="tablist">
        <button role="tab" className="ifct-fane" aria-selected={fane === "mengder"} onClick={() => setFane("mengder")}>📊 Mengder{d ? ` (${d.el.length})` : ""}</button>
        <button role="tab" className="ifct-fane" aria-selected={fane === "mat"} onClick={() => setFane("mat")} title="Bjelker, stendere og lekter per dimensjon – regnet ut fra formen">🪵 Materialliste</button>
        <button role="tab" className="ifct-fane" aria-selected={fane === "dv"} onClick={() => setFane("dv")}>🚪 Dør- og vindusskjema{d ? ` (${antDV})` : ""}</button>
        <button role="tab" className="ifct-fane" aria-selected={fane === "kontroll"} onClick={() => setFane("kontroll")}>💥 Kontroll</button>
        <span style={{ flex: 1 }} />
        {d && <div style={{ display: "flex", gap: 6, alignItems: "center", paddingBottom: 6 }}>
          <button disabled={jobber} onClick={eksporter} title="Hele modellen gruppert: per fag, type, materiale og etasje, dør- og vindusskjema og alle deler">{jobber ? "Lager Excel …" : "📥 Eksporter til Excel"}</button>
          <button className={visValg ? "" : "secondary"} onClick={() => setVisValg(!visValg)} title="Velg hva som skal være med">⚙ Velg innhold</button>
        </div>}
      </div>
      {d && visValg && <EksportValgPanel d={d} valg={valg} sett={settValg} lukk={() => setVisValg(false)} eksporter={eksporter} />}
      <div className="ifct-innhold">
      {feil ? <div style={{ color: "#dc2626" }}>Kunne ikke lese egenskapene i modellen: {feil}</div>
        : !d ? <div className="ifct-merk" style={{ padding: 16 }}>Leser egenskaper og mengder i modellen … {Math.round(fremdrift * 100)} %</div>
        : fane === "mengder" ? <Mengder d={d} t={t} kilde={kilde} valgtEid={valgtEid} /> : fane === "mat" ? <Materialliste d={d} t={t} kilde={kilde} /> : fane === "dv" ? <DorVindu d={d} t={t} kilde={kilde} valgtEid={valgtEid} /> : <Kontroll d={d} t={t} kilde={kilde} />}
      </div>
    </div>
  );
}

// ---------- Materialliste: alle lineære deler (bjelker, stendere, lekter …) gruppert på dimensjon, regnet ut fra formen ----------
type Stykk = { t: number; b: number; l: number; v: number };
// Korte kubber/klosser (lengde < 2 × bredde): bruker et tverrsnitt som ellers finnes i modellen, så 48×171×198 blir 48×198 kappet 171
function tolkStykk(s: Stykk, kjente: Set<string>): { dim: string; lengde: number } | null {
  if (erLinear(s)) return { dim: dimTekst(s), lengde: s.l };
  if (s.t >= 20 && kjente.has(`${s.t}×${s.l}`)) return { dim: `${s.t}×${s.l}`, lengde: s.b };
  if (s.t >= 20 && kjente.has(`${s.t}×${s.b}`) && s.l <= 2 * s.b) return { dim: `${s.t}×${s.b}`, lengde: s.l };
  return null;
}
type MatRad = { dim: string; antall: number; lm: number; vol: number; lengder: Map<number, number>; eids: Set<number> };
export function lagMaterialliste(el: Element[]): { rader: MatRad[]; utenfor: number } {
  const kjente = new Set<string>(); for (const e of el) for (const s of e.stk ?? []) if (erLinear(s)) kjente.add(dimTekst(s));
  const m = new Map<string, MatRad>(); let utenfor = 0;
  for (const e of el) for (const s of e.stk ?? []) { const x = tolkStykk(s, kjente); if (!x) { utenfor++; continue; }
    const r = m.get(x.dim) ?? { dim: x.dim, antall: 0, lm: 0, vol: 0, lengder: new Map<number, number>(), eids: new Set<number>() };
    r.antall++; r.lm += x.lengde / 1000; r.vol += s.v; r.lengder.set(x.lengde, (r.lengder.get(x.lengde) ?? 0) + 1); r.eids.add(e.eid); m.set(x.dim, r); }
  const tall = (d: string) => d.split("×").map(Number);
  return { rader: [...m.values()].sort((a, b) => tall(a.dim)[0] - tall(b.dim)[0] || tall(a.dim)[1] - tall(b.dim)[1]), utenfor };
}
// Pamir og andre som lagrer alt som «generelle deler»: elementnavnet uten parentes («Gulvbjelke», «Overgurt» …); ellers kategorien
const katAv = (e: Element) => (/PROXY/.test(e.klasse) ? (e.beskrivelse || e.navn).replace(/\s*\(.*$/, "").trim() : "") || e.kategori;
function Materialliste({ d, t, kilde }: { d: Data; t: IfcTilgang; kilde: string }) {
  const [etasje, setEtasje] = useState(""); const [kat, setKat] = useState(""); const [apen, setApen] = useState<Set<string>>(new Set()); const [valgt, setValgt] = useState("");
  const etasjer = useMemo(() => [...new Set(d.el.map((e) => e.etasje || "(uten etasje)"))].sort((a, b) => a.localeCompare(b, "nb", { numeric: true })), [d]);
  const kategorier = useMemo(() => [...new Set(d.el.filter((e) => e.stk?.length).map(katAv))].sort((a, b) => a.localeCompare(b, "nb")), [d]);
  const utvalg = useMemo(() => d.el.filter((e) => (!etasje || (e.etasje || "(uten etasje)") === etasje) && (!kat || katAv(e) === kat)), [d, etasje, kat]);
  const { rader, utenfor } = useMemo(() => lagMaterialliste(utvalg), [utvalg]);
  const lm = (n: number) => n.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const m3 = (n: number) => n.toLocaleString("nb-NO", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const sum = rader.reduce((a, r) => ({ antall: a.antall + r.antall, lm: a.lm + r.lm, vol: a.vol + r.vol }), { antall: 0, lm: 0, vol: 0 });
  const excel = () => lagFil("/modell-eksport/excel", { filnavn: `Materialliste ${renNavn(kilde)}`, kilde, ark: [
    { navn: "Materialliste", kolonner: [{ tittel: "Dimensjon (mm)", bredde: 16 }, { tittel: "Antall", bredde: 9, tall: true }, { tittel: "Løpemeter", bredde: 12, tall: true }, { tittel: "Volum (m³)", bredde: 12, tall: true }],
      rader: [...rader.map((r) => [r.dim, r.antall, Math.round(r.lm * 10) / 10, Math.round(r.vol * 1000) / 1000]), ["Totalt", sum.antall, Math.round(sum.lm * 10) / 10, Math.round(sum.vol * 1000) / 1000]], fet: [rader.length] },
    { navn: "Kappliste", kolonner: [{ tittel: "Dimensjon (mm)", bredde: 16 }, { tittel: "Lengde (mm)", bredde: 12, tall: true }, { tittel: "Antall", bredde: 9, tall: true }, { tittel: "Løpemeter", bredde: 12, tall: true }],
      rader: rader.flatMap((r) => [...r.lengder.entries()].sort((a, b) => b[0] - a[0]).map(([l, n]) => [r.dim, l, n, Math.round((l * n) / 100) / 10])) },
    { navn: "Info", kolonner: [{ tittel: "Opplysning", bredde: 26 }, { tittel: "Verdi", bredde: 70 }], rader: [["Modell", kilde], ["Utvalg", `${etasje || "alle etasjer"} · ${kat || "alle elementer"}`], ["Eksportert", new Date().toLocaleString("nb-NO")],
      ["Hvordan", "Mål og lengder er regnet ut fra formen på hver del i modellen. Lengden er lengste mål (med skrå kapp). Korte kubber/klosser får tverrsnittet som ellers finnes i modellen."]] },
  ] }, `Materialliste ${renNavn(kilde)}.xlsx`, false);
  if (!d.el.some((e) => e.stk?.length)) return <div className="ifct-merk" style={{ padding: 16 }}>Modellen har ingen deler å regne mål for.</div>;
  return (
    <>
      <div className="ifct-linje">
        <select value={etasje} onChange={(e) => setEtasje(e.target.value)}><option value="">Alle etasjer</option>{etasjer.map((x) => <option key={x} value={x}>{x}</option>)}</select>
        <select value={kat} onChange={(e) => setKat(e.target.value)}><option value="">Alle elementer</option>{kategorier.map((x) => <option key={x} value={x}>{x}</option>)}</select>
        <button className="secondary" onClick={() => setApen(apen.size ? new Set() : new Set(rader.map((r) => r.dim)))}>{apen.size ? "Lukk alle" : "Vis lengder"}</button>
        <button onClick={excel}>📥 Excel (materialliste + kappliste)</button>
      </div>
      <div className="ifct-tab"><table><thead><tr><th>Dimensjon (mm)</th><th className="tall">Antall</th><th className="tall">Løpemeter</th><th className="tall">Volum (m³)</th></tr></thead><tbody>
        {rader.map((r) => [
          <tr key={r.dim} className={`rad niva0${valgt === r.dim ? " valgt" : ""}`} onClick={() => { setValgt(r.dim); t.merk([...r.eids], true); setApen((s) => { const n = new Set(s); if (n.has(r.dim)) n.delete(r.dim); else n.add(r.dim); return n; }); }}>
            <td><span className="ifct-pil">{apen.has(r.dim) ? "▾" : "▸"}</span>{r.dim}</td><td className="tall">{r.antall}</td><td className="tall">{lm(r.lm)}</td><td className="tall">{m3(r.vol)}</td></tr>,
          ...(apen.has(r.dim) ? [...r.lengder.entries()].sort((a, b) => b[0] - a[0]).map(([l, n]) => <tr key={`${r.dim}|${l}`} className="del"><td style={{ paddingLeft: 34 }}>{l.toLocaleString("nb-NO")} mm</td><td className="tall">{n}</td><td className="tall">{lm((l * n) / 1000)}</td><td /></tr>) : []),
        ])}
        <tr className="sum"><td>Totalt</td><td className="tall">{sum.antall}</td><td className="tall">{lm(sum.lm)}</td><td className="tall">{m3(sum.vol)}</td></tr>
      </tbody></table></div>
      <div className="ifct-merk" style={{ marginTop: 6 }}>Mål og lengder er regnet ut fra formen på hver del i modellen (fila har dem ikke som egenskaper). Lengden er lengste mål, med skrå kapp. Klikk en dimensjon for å se lengdene og markere delene i 3D.{utenfor ? ` ${utenfor} deler er ikke med (plater, beslag og andre deler som ikke er bjelker eller lekter).` : ""}</div>
    </>
  );
}

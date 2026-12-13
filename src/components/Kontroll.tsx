// Modellkontroll i 3D-viseren (Solibri-stil): kollisjoner, klaring og modellkontroll – på én eller flere fagmodeller samtidig.
// Alt regnes i nettleseren fra trekantene i modellen (samme geometri som visningen):
//  1) grovsil: boksene rundt delene (sortert langs x), 2) trekant-mot-trekant der boksene overlapper, 3) «helt inni» med strålekast.
// Inntrengning er omtrentlig (overlappen av boksene, øvre grense). Klaring er korteste avstand mellom hjørnepunkter og flater.
// Status (Ny / Akseptert / Ignorert) huskes i nettleseren per kollisjon (GlobalId-er + regel), så den står seg når modellen åpnes igjen.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { IfcTilgang } from "./Modell3D";
import { type Element, type KData, VelgFelt, lagFil, renNavn, prop } from "./IfcTabeller";
import { lagBcf } from "./bcf";

type Side = { modeller: string[]; fag: string[]; kategorier: string[] };
type Regel = { id: string; navn: string; type: "kollisjon" | "klaring"; a: Side; b: Side; toleranse: number; avstand: number; pa: boolean };
type Sjekk = { id: string; navn: string; pa: boolean; kategorier?: string[]; egenskap?: string };
type Funn = { nokkel: string; regel: string; regelNavn: string; type: "kollisjon" | "klaring" | "kontroll"; a: Element; b: Element | null; mm: number | null; tekst?: string };
type Status = "ny" | "akseptert" | "ignorert";
const tom = (): Side => ({ modeller: [], fag: [], kategorier: [] });
const passer = (e: Element, s: Side) => (!s.modeller.length || s.modeller.includes(e.modell)) && (!s.fag.length || s.fag.includes(e.fag)) && (!s.kategorier.length || s.kategorier.includes(e.kategori));
const IKKE = /^IFC(SPACE|OPENINGELEMENT|ANNOTATION|GRID|SITE|BUILDING|BUILDINGSTOREY|VIRTUALELEMENT)/;
const kortSide = (s: Side) => [...s.modeller, ...s.fag, ...s.kategorier].join(", ") || "alt";
const kortModell = (n: string) => n.replace(/\.ifc$/i, "");

function standardRegler(d: KData): Regel[] {
  const fag = new Set(d.el.map((e) => e.fag)); const modeller = [...new Set(d.el.map((e) => e.modell))]; const r: Regel[] = [];
  const tek = ["3 VVS", "4 Elkraft", "5 Tele og automatisering"].filter((f) => fag.has(f));
  if (tek.length && fag.has("2 Bygning")) r.push({ id: "tek-bygg", navn: "Tekniske installasjoner mot bygning", type: "kollisjon", a: { ...tom(), fag: tek }, b: { ...tom(), fag: ["2 Bygning"] }, toleranse: 10, avstand: 0, pa: true });
  if (fag.has("3 VVS") && fag.has("4 Elkraft")) r.push({ id: "vvs-el", navn: "VVS mot elkraft", type: "kollisjon", a: { ...tom(), fag: ["3 VVS"] }, b: { ...tom(), fag: ["4 Elkraft"] }, toleranse: 0, avstand: 0, pa: true });
  for (let i = 0; i < modeller.length; i++) for (let j = i + 1; j < modeller.length; j++)
    r.push({ id: `m-${i}-${j}`, navn: `${kortModell(modeller[i])} mot ${kortModell(modeller[j])}`, type: "kollisjon", a: { ...tom(), modeller: [modeller[i]] }, b: { ...tom(), modeller: [modeller[j]] }, toleranse: 20, avstand: 0, pa: true });
  r.push({ id: "konstr", navn: "Bjelker og søyler mot vegger og dekker", type: "kollisjon", a: { ...tom(), kategorier: ["Bjelker", "Søyler"] }, b: { ...tom(), kategorier: ["Vegger", "Dekker og gulv", "Tak", "Trapper"] }, toleranse: 20, avstand: 0, pa: false });
  const naboer = ["2 Bygning", "4 Elkraft"].filter((f) => fag.has(f));
  if (fag.has("3 VVS") && naboer.length) r.push({ id: "klaring-vvs", navn: "Klaring rundt VVS (rør og kanaler)", type: "klaring", a: { ...tom(), fag: ["3 VVS"] }, b: { ...tom(), fag: naboer }, toleranse: 0, avstand: 50, pa: true });
  return r;
}
const STD_SJEKK: Sjekk[] = [
  { id: "dobbel", navn: "Dobbeltlagte deler (samme type på samme sted)", pa: true },
  { id: "etasje", navn: "Deler uten etasje", pa: true },
  { id: "type", navn: "Deler uten type", pa: true },
  { id: "materiale", navn: "Bygningsdeler uten materiale", pa: true },
  { id: "dor-brann", navn: "Dører uten brannklasse", pa: true },
  { id: "dv-merke", navn: "Dører og vinduer uten merke", pa: true },
  { id: "ns", navn: "Deler uten NS 3451-kode", pa: false },
];

// ---------- Geometri ----------
type Boks = { min: [number, number, number]; max: [number, number, number] };
function trekanter(meshes: THREE.Mesh[]): Float32Array {
  let n = 0; for (const m of meshes) { const g = m.geometry as THREE.BufferGeometry; n += g.index ? g.index.count : g.getAttribute("position").count; }
  const ut = new Float32Array(n * 3); let o = 0; const v = new THREE.Vector3();
  for (const m of meshes) {
    const g = m.geometry as THREE.BufferGeometry; const pos = g.getAttribute("position"); const ix = g.index; const c = ix ? ix.count : pos.count;
    for (let i = 0; i < c; i++) { v.fromBufferAttribute(pos, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld); ut[o++] = v.x; ut[o++] = v.y; ut[o++] = v.z; }
  }
  return ut;
}
const overlapp = (a: Boks, b: Boks, m = 0) => a.min[0] - m <= b.max[0] && a.max[0] + m >= b.min[0] && a.min[1] - m <= b.max[1] && a.max[1] + m >= b.min[1] && a.min[2] - m <= b.max[2] && a.max[2] + m >= b.min[2];
function triBoks(t: Float32Array, i: number): Boks {
  const x = [t[i], t[i + 3], t[i + 6]], y = [t[i + 1], t[i + 4], t[i + 7]], z = [t[i + 2], t[i + 5], t[i + 8]];
  return { min: [Math.min(...x), Math.min(...y), Math.min(...z)], max: [Math.max(...x), Math.max(...y), Math.max(...z)] };
}
// Segment p→q mot trekant (Möller–Trumbore); t i [0,1] = treff
function segTri(px: number, py: number, pz: number, qx: number, qy: number, qz: number, t: Float32Array, i: number, kunPositiv = false): boolean {
  const dx = qx - px, dy = qy - py, dz = qz - pz;
  const e1x = t[i + 3] - t[i], e1y = t[i + 4] - t[i + 1], e1z = t[i + 5] - t[i + 2], e2x = t[i + 6] - t[i], e2y = t[i + 7] - t[i + 1], e2z = t[i + 8] - t[i + 2];
  const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x; const a = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(a) < 1e-12) return false; const f = 1 / a; const sx = px - t[i], sy = py - t[i + 1], sz = pz - t[i + 2];
  const u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) return false;
  const qx2 = sy * e1z - sz * e1y, qy2 = sz * e1x - sx * e1z, qz2 = sx * e1y - sy * e1x; const w = f * (dx * qx2 + dy * qy2 + dz * qz2); if (w < 0 || u + w > 1) return false;
  const s = f * (e2x * qx2 + e2y * qy2 + e2z * qz2); return kunPositiv ? s > 1e-9 : s >= 0 && s <= 1;
}
function triTri(a: Float32Array, i: number, b: Float32Array, j: number): boolean {
  for (let k = 0; k < 3; k++) { const p = i + k * 3, q = i + ((k + 1) % 3) * 3; if (segTri(a[p], a[p + 1], a[p + 2], a[q], a[q + 1], a[q + 2], b, j)) return true; }
  for (let k = 0; k < 3; k++) { const p = j + k * 3, q = j + ((k + 1) % 3) * 3; if (segTri(b[p], b[p + 1], b[p + 2], b[q], b[q + 1], b[q + 2], a, i)) return true; }
  return false;
}
// Punkt inni lukket flate: stråle i +x, oddetall treff = inni
function inni(x: number, y: number, z: number, t: Float32Array): boolean { let n = 0; for (let i = 0; i < t.length; i += 9) if (segTri(x, y, z, x + 1e6, y + 1.3e-3, z + 0.7e-3, t, i, true)) n++; return n % 2 === 1; }
// Avstand punkt–trekant (Ericson)
function punktTri(px: number, py: number, pz: number, t: Float32Array, i: number): number {
  const ax = t[i], ay = t[i + 1], az = t[i + 2], bx = t[i + 3], by = t[i + 4], bz = t[i + 5], cx = t[i + 6], cy = t[i + 7], cz = t[i + 8];
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az, apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; const L = (x: number, y: number, z: number) => Math.hypot(px - x, py - y, pz - z);
  if (d1 <= 0 && d2 <= 0) return L(ax, ay, az);
  const bpx = px - bx, bpy = py - by, bpz = pz - bz; const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz; if (d3 >= 0 && d4 <= d3) return L(bx, by, bz);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return L(ax + v * abx, ay + v * aby, az + v * abz); }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz; const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz; if (d6 >= 0 && d5 <= d6) return L(cx, cy, cz);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return L(ax + w * acx, ay + w * acy, az + w * acz); }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return L(bx + w * (cx - bx), by + w * (cy - by), bz + w * (cz - bz)); }
  const den = 1 / (va + vb + vc); const v = vb * den, w = vc * den; return L(ax + abx * v + acx * w, ay + aby * v + acy * w, az + abz * v + acz * w);
}
const tilTri = (t: Float32Array, b: Boks, m: number) => { const ut: number[] = []; for (let i = 0; i < t.length; i += 9) if (overlapp(triBoks(t, i), b, m)) ut.push(i); return ut; };

async function kjorKontroll(d: KData, t: IfcTilgang, regler: Regel[], sjekker: Sjekk[], fremdrift: (p: number, tekst: string) => void, avbryt: () => boolean): Promise<Funn[]> {
  const meshes = t.meshes(); const funn: Funn[] = [];
  const el = d.el.filter((e) => !IKKE.test(e.klasse) && meshes.has(e.eid));
  const boks = new Map<number, Boks>(); const b3 = new THREE.Box3();
  for (const e of el) { b3.makeEmpty(); for (const m of meshes.get(e.eid)!) b3.expandByObject(m); if (!b3.isEmpty()) boks.set(e.eid, { min: b3.min.toArray() as any, max: b3.max.toArray() as any }); }
  const triCache = new Map<number, Float32Array>(); const tri = (e: Element) => { let x = triCache.get(e.eid); if (!x) { x = trekanter(meshes.get(e.eid)!); triCache.set(e.eid, x); } return x; };
  let sist = performance.now(); const pust = async (p: number, tekst: string) => { if (performance.now() - sist > 30) { fremdrift(p, tekst); await new Promise((ok) => setTimeout(ok, 0)); sist = performance.now(); } };
  const aktive = regler.filter((r) => r.pa);
  for (let ri = 0; ri < aktive.length; ri++) {
    const r = aktive[ri]; const m = r.type === "klaring" ? r.avstand / 1000 : 0; const tol = r.toleranse / 1000;
    const kand = el.filter((e) => boks.has(e.eid) && (passer(e, r.a) || passer(e, r.b))).sort((x, y) => boks.get(x.eid)!.min[0] - boks.get(y.eid)!.min[0]);
    const aktiv: Element[] = []; const sett = new Set<string>();
    for (let k = 0; k < kand.length; k++) {
      if (avbryt()) return funn; await pust((ri + k / kand.length) / (aktive.length + 1), `${r.navn} …`);
      const e = kand[k]; const be = boks.get(e.eid)!;
      for (let j = aktiv.length - 1; j >= 0; j--) if (boks.get(aktiv[j].eid)!.max[0] + m < be.min[0] - m) aktiv.splice(j, 1);
      for (const o of aktiv) {
        const [a, b] = passer(e, r.a) && passer(o, r.b) ? [e, o] : passer(o, r.a) && passer(e, r.b) ? [o, e] : [null, null]; if (!a || !b) continue;
        const ba = boks.get(a.eid)!, bb = boks.get(b.eid)!; if (!overlapp(ba, bb, m)) continue;
        const nk = a.eid < b.eid ? `${a.eid}|${b.eid}` : `${b.eid}|${a.eid}`; if (sett.has(nk)) continue; sett.add(nk);
        const ov: Boks = { min: [0, 1, 2].map((i) => Math.max(ba.min[i], bb.min[i])) as any, max: [0, 1, 2].map((i) => Math.min(ba.max[i], bb.max[i])) as any };
        const dybde = Math.min(ov.max[0] - ov.min[0], ov.max[1] - ov.min[1], ov.max[2] - ov.min[2]);
        const ta = tri(a), tb = tri(b);
        if (r.type === "kollisjon") {
          if (dybde <= tol) continue;
          const ia = tilTri(ta, ov, 1e-4), ib = tilTri(tb, ov, 1e-4); let treff = false;
          for (const i of ia) { const bi = triBoks(ta, i); for (const j of ib) if (overlapp(bi, triBoks(tb, j), 1e-6) && triTri(ta, i, tb, j)) { treff = true; break; } if (treff) break; }
          if (!treff) { const sa = ba.max.map((x, i) => x - ba.min[i]), sb = bb.max.map((x, i) => x - bb.min[i]); const [lit, stor, tStor] = sa[0] * sa[1] * sa[2] <= sb[0] * sb[1] * sb[2] ? [ba, bb, tb] : [bb, ba, ta];
            if (lit.min.every((x, i) => x >= stor.min[i]) && lit.max.every((x, i) => x <= stor.max[i])) { const c = lit.min.map((x, i) => (x + lit.max[i]) / 2); treff = inni(c[0], c[1], c[2], tStor); } }
          if (treff) funn.push({ nokkel: `${a.globalId}|${b.globalId}|${r.id}`, regel: r.id, regelNavn: r.navn, type: "kollisjon", a, b, mm: Math.round(dybde * 1000) });
        } else {
          // Klaring: korteste avstand (hjørnepunkter mot flater begge veier); kolliderende par hører til kollisjonsreglene
          let min = Infinity; const ia = tilTri(ta, bb, m), ib = tilTri(tb, ba, m);
          if (!ia.length || !ib.length) continue;
          let kolliderer = false;
          for (const i of ia) { const bi = triBoks(ta, i); for (const j of ib) if (overlapp(bi, triBoks(tb, j), 1e-6) && triTri(ta, i, tb, j)) { kolliderer = true; break; } if (kolliderer) break; }
          if (kolliderer) continue;
          for (const [x, ix, y, iy] of [[ta, ia, tb, ib], [tb, ib, ta, ia]] as [Float32Array, number[], Float32Array, number[]][]) for (const i of ix) for (let p = 0; p < 3; p++) { const q = i + p * 3; for (const j of iy) { const dd = punktTri(x[q], x[q + 1], x[q + 2], y, j); if (dd < min) min = dd; } }
          if (min < r.avstand / 1000) funn.push({ nokkel: `${a.globalId}|${b.globalId}|${r.id}`, regel: r.id, regelNavn: r.navn, type: "klaring", a, b, mm: Math.round(min * 1000) });
        }
      }
      aktiv.push(e);
    }
  }
  // ---------- Modellkontroll ----------
  fremdrift(aktive.length / (aktive.length + 1), "Modellkontroll …");
  const ny = (s: Sjekk, a: Element, tekst: string, b: Element | null = null) => funn.push({ nokkel: `${a.globalId}|${b?.globalId ?? ""}|${s.id}`, regel: s.id, regelNavn: s.navn, type: "kontroll", a, b, mm: null, tekst });
  const harNs = d.el.some((e) => e.ns);
  for (const s of sjekker.filter((x) => x.pa)) {
    if (s.id === "dobbel") { const m = new Map<string, Element[]>(); for (const e of el) { const b = boks.get(e.eid); if (!b) continue; const k = `${e.klasse}|${e.type}|${[...b.min, ...b.max].map((x) => Math.round(x * 100)).join(",")}`; m.set(k, [...(m.get(k) ?? []), e]); }
      for (const l of m.values()) for (let i = 1; i < l.length; i++) ny(s, l[0], `${l.length} like deler på samme sted`, l[i]); }
    else if (s.id === "etasje") { for (const e of el) if (!e.etasje) ny(s, e, "Ligger ikke i noen etasje"); }
    else if (s.id === "type") { for (const e of el) if (e.type === "(uten type)") ny(s, e, "Mangler type"); }
    else if (s.id === "materiale") { for (const e of el) if (e.fag === "2 Bygning" && !e.lag.length && !/^IFC(FURNI|BUILDINGELEMENTPROXY)/.test(e.klasse)) ny(s, e, "Mangler materiale"); }
    else if (s.id === "dor-brann") { for (const e of el) if (e.klasse.startsWith("IFCDOOR") && prop(e, ["FireRating", "Brannklasse", "Brannmotstand"]) == null) ny(s, e, "Mangler brannklasse (FireRating)"); }
    else if (s.id === "dv-merke") { for (const e of el) if (/^IFC(DOOR|WINDOW)/.test(e.klasse) && !e.merke) ny(s, e, "Mangler merke (Tag)"); }
    else if (s.id === "ns") { if (harNs) for (const e of el) if (!e.ns) ny(s, e, "Mangler NS 3451-kode"); }
    else if (s.egenskap) { for (const e of el) if ((!s.kategorier?.length || s.kategorier.includes(e.kategori)) && prop(e, [s.egenskap]) == null) ny(s, e, `Mangler «${s.egenskap}»`); }
  }
  fremdrift(1, "Ferdig");
  return funn;
}

// ---------- Fanen «Kontroll» ----------
const lagre = (k: string, x: unknown) => { try { localStorage.setItem(`ifc_kontroll_${k}`, JSON.stringify(x)); } catch { /* full */ } };
const hent = <T,>(k: string, std: T): T => { try { const x = localStorage.getItem(`ifc_kontroll_${k}`); return x ? (JSON.parse(x) as T) : std; } catch { return std; } };
const STATUS: Record<Status, string> = { ny: "Ny", akseptert: "Akseptert", ignorert: "Ignorert" };
const delTekst = (e: Element) => `${e.navn || e.type}${e.merke ? ` (${e.merke})` : ""}`;

export default function Kontroll({ d, t, kilde }: { d: KData; t: IfcTilgang; kilde: string }) {
  const [regler, setRegler] = useState<Regel[]>(() => { const s = hent<Regel[] | null>("regler", null); const std = standardRegler(d); if (!s) return std; return [...s, ...std.filter((x) => !s.some((y) => y.id === x.id))]; });
  const [sjekker, setSjekker] = useState<Sjekk[]>(() => { const s = hent<Sjekk[] | null>("sjekker", null); return s ? [...s, ...STD_SJEKK.filter((x) => !s.some((y) => y.id === x.id))] : STD_SJEKK; });
  const [status, setStatus] = useState<Record<string, Status>>(() => hent("status", {}));
  const [funn, setFunn] = useState<Funn[] | null>(null); const [kjorer, setKjorer] = useState(false); const [frem, setFrem] = useState({ p: 0, tekst: "" });
  const [rediger, setRediger] = useState<string | null>(null); const [apne, setApne] = useState<Set<string>>(new Set()); const [valgt, setValgt] = useState<string | null>(null);
  const [visStatus, setVisStatus] = useState<Status | "alle">("ny"); const [visOppsett, setVisOppsett] = useState(true);
  const stopp = useRef(false);
  useEffect(() => { lagre("regler", regler); }, [regler]); useEffect(() => { lagre("sjekker", sjekker); }, [sjekker]); useEffect(() => { lagre("status", status); }, [status]);
  useEffect(() => () => { stopp.current = true; t.kollisjon([], []); }, [t]);
  const alleModeller = useMemo(() => [...new Set(d.el.map((e) => e.modell))], [d]); const alleFag = useMemo(() => [...new Set(d.el.map((e) => e.fag))].sort(), [d]);
  const alleKat = useMemo(() => [...new Set(d.el.map((e) => e.kategori))].sort((a, b) => a.localeCompare(b, "nb")), [d]);
  const kjor = async () => { stopp.current = false; setKjorer(true); setFunn(null); t.kollisjon([], []);
    try { const f = await kjorKontroll(d, t, regler, sjekker, (p, tekst) => setFrem({ p, tekst }), () => stopp.current); setFunn(f); setVisOppsett(false); setApne(new Set(f.length ? [f[0].regel] : [])); } finally { setKjorer(false); } };
  const st = (f: Funn): Status => status[f.nokkel] ?? "ny";
  const synlige = (funn ?? []).filter((f) => visStatus === "alle" || st(f) === visStatus);
  const grupper = useMemo(() => { const m = new Map<string, Funn[]>(); for (const f of synlige) m.set(f.regel, [...(m.get(f.regel) ?? []), f]); for (const l of m.values()) l.sort((a, b) => (b.mm ?? 0) - (a.mm ?? 0)); return [...m.entries()]; }, [funn, status, visStatus]); // eslint-disable-line react-hooks/exhaustive-deps
  const antall = (s: Status) => (funn ?? []).filter((f) => st(f) === s).length;
  const vis = (f: Funn) => { setValgt(f.nokkel); t.isoler(null); t.kollisjon([f.a.eid], f.b ? [f.b.eid] : []); };
  const settRegel = (id: string, x: Partial<Regel>) => setRegler((l) => l.map((r) => (r.id === id ? { ...r, ...x } : r)));
  // BCF: funnene (unntatt ignorerte) som saker Solibri, Revit, Navisworks, Dalux og BIMcollab kan lese – delene valgt og farget (A rød, B blå)
  const bcf = () => {
    const l = (funn ?? []).filter((f) => st(f) !== "ignorert"); if (!l.length) { alert("Ingen funn å eksportere (ignorerte funn tas ikke med)."); return; }
    const b = lagBcf(l.map((f) => ({ tittel: `${f.regelNavn}: ${delTekst(f.a)}${f.b ? ` ↔ ${delTekst(f.b)}` : ""}`, type: f.type === "kollisjon" ? "Clash" : f.type === "klaring" ? "Clearance" : "Issue",
      status: st(f) === "akseptert" ? "Closed" : "Open", etiketter: [f.regelNavn, f.type === "kollisjon" ? "Kollisjon" : f.type === "klaring" ? "Klaring" : "Modellkontroll", ...(f.a.fag ? [f.a.fag] : [])],
      beskrivelse: [f.tekst, f.mm != null ? `${f.type === "klaring" ? "Avstand" : "Inntrengning"}: ${f.mm} mm` : "", `A: ${delTekst(f.a)} (${f.a.type}, ${f.a.etasje ?? "ukjent etasje"}, ${kortModell(f.a.modell)})`, f.b ? `B: ${delTekst(f.b)} (${f.b.type}, ${f.b.etasje ?? "ukjent etasje"}, ${kortModell(f.b.modell)})` : ""].filter(Boolean).join("\n"),
      a: f.a.globalId, b: f.b?.globalId ?? null, aNavn: delTekst(f.a), bNavn: f.b ? delTekst(f.b) : null })), renNavn(kilde), "MTN-reg modellkontroll");
    const u = URL.createObjectURL(b); const a = document.createElement("a"); a.href = u; a.download = `Modellkontroll ${renNavn(kilde)}.bcf`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  };
  const eksport = () => {
    const rad = (f: Funn) => [f.regelNavn, f.type === "kollisjon" ? "Kollisjon" : f.type === "klaring" ? "Klaring" : "Modellkontroll", STATUS[st(f)], f.mm,
      delTekst(f.a), f.a.type, f.a.fag, kortModell(f.a.modell), f.a.etasje, f.a.globalId, f.b ? delTekst(f.b) : "", f.b?.type ?? "", f.b?.fag ?? "", f.b ? kortModell(f.b.modell) : "", f.b?.etasje ?? "", f.b?.globalId ?? "", f.tekst ?? ""];
    const kol = ["Regel", "Type", "Status", "Inntrengning / avstand (mm)", "Del A", "Type A", "Fag A", "Modell A", "Etasje A", "GlobalId A", "Del B", "Type B", "Fag B", "Modell B", "Etasje B", "GlobalId B", "Merknad"].map((x, i) => ({ tittel: x, bredde: i === 3 ? 12 : 20, tall: i === 3 }));
    const l = funn ?? [];
    lagFil("/modell-eksport/excel", { filnavn: `Modellkontroll ${renNavn(kilde)}`, kilde, ark: [
      { navn: "Kollisjoner og klaring", kolonner: kol, rader: l.filter((f) => f.type !== "kontroll").map(rad) },
      { navn: "Modellkontroll", kolonner: kol, rader: l.filter((f) => f.type === "kontroll").map(rad) },
    ] }, `Modellkontroll ${renNavn(kilde)}.xlsx`, false);
  };
  const SideVelg = ({ r, hvilken }: { r: Regel; hvilken: "a" | "b" }) => (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <b style={{ width: 16 }}>{hvilken.toUpperCase()}</b>
      {alleModeller.length > 1 && <VelgFelt tittel="Modeller" valgt={r[hvilken].modeller} alle={alleModeller.map((k) => ({ k, t: kortModell(k) }))} sett={(l) => settRegel(r.id, { [hvilken]: { ...r[hvilken], modeller: l } })} />}
      <VelgFelt tittel="Fag" valgt={r[hvilken].fag} alle={alleFag.map((k) => ({ k, t: k }))} sett={(l) => settRegel(r.id, { [hvilken]: { ...r[hvilken], fag: l } })} />
      <VelgFelt tittel="Kategorier" valgt={r[hvilken].kategorier} alle={alleKat.map((k) => ({ k, t: k }))} sett={(l) => settRegel(r.id, { [hvilken]: { ...r[hvilken], kategorier: l } })} />
      <span className="ifct-merk">{kortSide(r[hvilken])}</span>
    </div>);
  return (
    <>
      <div className="ifct-linje">
        <button onClick={kjor} disabled={kjorer}>{kjorer ? "Kontrollerer …" : funn ? "▶ Kjør kontrollen på nytt" : "▶ Kjør kontroll"}</button>
        {kjorer && <><span className="ifct-merk">{frem.tekst} {Math.round(frem.p * 100)} %</span><button className="secondary" onClick={() => { stopp.current = true; }}>Avbryt</button></>}
        <button className={visOppsett ? "" : "secondary"} onClick={() => setVisOppsett(!visOppsett)}>⚙ Regler</button>
        {funn && <>
          <span style={{ width: 8 }} />
          {(["ny", "akseptert", "ignorert", "alle"] as const).map((s) => <button key={s} className={visStatus === s ? "" : "secondary"} onClick={() => setVisStatus(s)}>{s === "alle" ? `Alle (${funn.length})` : `${STATUS[s]} (${antall(s)})`}</button>)}
          <span style={{ flex: 1 }} />
          <button className="secondary" onClick={() => { t.kollisjon([], []); setValgt(null); }}>Vis alt</button>
          <button className="secondary" onClick={eksport}>Excel</button>
          <button className="secondary" onClick={bcf} title="BCF 2.1 til Solibri, Revit, Navisworks, Dalux og BIMcollab">BCF</button>
        </>}
      </div>
      {visOppsett && (
        <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10, marginBottom: 8, display: "grid", gap: 6, overflow: "auto", maxHeight: "45%" }}>
          <b>Kollisjon og klaring</b>
          {regler.map((r) => (
            <div key={r.id} style={{ display: "grid", gap: 4, padding: "4px 0", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input type="checkbox" style={{ width: "auto" }} checked={r.pa} onChange={(e) => settRegel(r.id, { pa: e.target.checked })} />
                <input value={r.navn} onChange={(e) => settRegel(r.id, { navn: e.target.value })} style={{ width: 260, padding: "3px 6px" }} />
                <select value={r.type} onChange={(e) => settRegel(r.id, { type: e.target.value as Regel["type"] })} style={{ width: "auto", padding: "3px 6px" }}><option value="kollisjon">Kollisjon</option><option value="klaring">Klaring</option></select>
                {r.type === "kollisjon"
                  ? <label className="ifct-merk">toleranse <input type="number" min={0} value={r.toleranse} onChange={(e) => settRegel(r.id, { toleranse: Math.max(0, Number(e.target.value) || 0) })} style={{ width: 70, padding: "3px 6px" }} /> mm</label>
                  : <label className="ifct-merk">minste avstand <input type="number" min={1} value={r.avstand} onChange={(e) => settRegel(r.id, { avstand: Math.max(1, Number(e.target.value) || 1) })} style={{ width: 70, padding: "3px 6px" }} /> mm</label>}
                <span className="ifct-merk">{kortSide(r.a)} ↔ {kortSide(r.b)}</span>
                <span style={{ flex: 1 }} />
                <button className="secondary" onClick={() => setRediger(rediger === r.id ? null : r.id)}>{rediger === r.id ? "Ferdig" : "Endre A / B"}</button>
                <button className="secondary" title="Slett regelen" onClick={() => setRegler((l) => l.filter((x) => x.id !== r.id))}>✕</button>
              </div>
              {rediger === r.id && <div style={{ display: "grid", gap: 4, paddingLeft: 24 }}><SideVelg r={r} hvilken="a" /><SideVelg r={r} hvilken="b" /><div className="ifct-merk">Tomt valg = alle. En del som passer både A og B sjekkes mot de andre.</div></div>}
            </div>))}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="secondary" onClick={() => { const id = `r-${Date.now()}`; setRegler((l) => [...l, { id, navn: "Ny regel", type: "kollisjon", a: tom(), b: tom(), toleranse: 10, avstand: 50, pa: true }]); setRediger(id); }}>＋ Ny regel</button>
            <button className="secondary" onClick={() => { if (confirm("Sette reglene tilbake til standard?")) setRegler(standardRegler(d)); }}>Standardregler</button>
          </div>
          <b style={{ marginTop: 6 }}>Modellkontroll</b>
          {sjekker.map((s) => (
            <div key={s.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input type="checkbox" style={{ width: "auto" }} checked={s.pa} onChange={(e) => setSjekker((l) => l.map((x) => (x.id === s.id ? { ...x, pa: e.target.checked } : x)))} />
              <span>{s.navn}</span>
              {s.egenskap != null && <><VelgFelt tittel="Kategorier" valgt={s.kategorier ?? []} alle={alleKat.map((k) => ({ k, t: k }))} sett={(l) => setSjekker((x) => x.map((y) => (y.id === s.id ? { ...y, kategorier: l } : y)))} />
                <input value={s.egenskap} placeholder="Egenskap, f.eks. FireRating" onChange={(e) => setSjekker((x) => x.map((y) => (y.id === s.id ? { ...y, egenskap: e.target.value, navn: `Mangler egenskapen «${e.target.value}»` } : y)))} style={{ width: 200, padding: "3px 6px" }} />
                <button className="secondary" onClick={() => setSjekker((l) => l.filter((x) => x.id !== s.id))}>✕</button></>}
            </div>))}
          <div><button className="secondary" onClick={() => setSjekker((l) => [...l, { id: `s-${Date.now()}`, navn: "Mangler egenskapen «»", pa: true, kategorier: [], egenskap: "" }])}>＋ Krev en egenskap</button></div>
        </div>)}
      {funn && (
        <div className="ifct-tab">
          <table>
            <thead><tr><th>Regel / funn</th><th>Del A</th><th>Del B</th><th>Etasje</th><th className="tall">mm</th><th>Status</th></tr></thead>
            <tbody>
              {grupper.map(([id, l]) => [
                <tr key={id} className="rad niva0" onClick={() => setApne((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })}>
                  <td colSpan={6}><span className="ifct-pil">{apne.has(id) ? "▾" : "▸"}</span>{l[0].regelNavn} <span className="ifct-merk">({l.length})</span></td></tr>,
                ...(apne.has(id) ? l.slice(0, 500).map((f, i) => (
                  <tr key={f.nokkel} className={`rad${valgt === f.nokkel ? " valgt" : ""}`} onClick={() => vis(f)}>
                    <td style={{ paddingLeft: 30 }}>{i + 1}{f.tekst ? ` · ${f.tekst}` : f.type === "klaring" ? " · for nær" : ""}</td>
                    <td title={`${f.a.type} · ${f.a.fag} · ${kortModell(f.a.modell)}`}><span style={{ color: "#ef4444" }}>■</span> {delTekst(f.a)} <span className="ifct-merk">{f.a.kategori}</span></td>
                    <td title={f.b ? `${f.b.type} · ${f.b.fag} · ${kortModell(f.b.modell)}` : ""}>{f.b ? <><span style={{ color: "#3b82f6" }}>■</span> {delTekst(f.b)} <span className="ifct-merk">{f.b.kategori}</span></> : ""}</td>
                    <td>{f.a.etasje}</td>
                    <td className="tall">{f.mm ?? ""}</td>
                    <td onClick={(e) => e.stopPropagation()}><select value={st(f)} onChange={(e) => setStatus((s) => ({ ...s, [f.nokkel]: e.target.value as Status }))} style={{ width: "auto", padding: "2px 6px", fontSize: 12 }}>
                      {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}</select></td>
                  </tr>)) : []),
                ...(apne.has(id) && l.length > 500 ? [<tr key={`${id}-flere`} className="del"><td colSpan={6} style={{ paddingLeft: 30 }}>… og {l.length - 500} til (alle er med i Excel)</td></tr>] : []),
              ])}
              {!grupper.length && <tr><td colSpan={6} className="tom" style={{ padding: 18, textAlign: "center" }}>{funn.length ? "Ingen funn med denne statusen." : "Ingen funn – modellen besto kontrollen med reglene som er valgt."}</td></tr>}
            </tbody>
          </table>
        </div>)}
      <div className="ifct-merk" style={{ marginTop: 6 }}>
        Klikk på et funn: del A blir rød, del B blå, og resten gjennomsiktig. «mm» er omtrentlig inntrengning (kollisjon) eller korteste avstand (klaring).
        Status huskes i denne nettleseren. {alleModeller.length < 2 && "Legg til flere fagmodeller (ARK, RIB, RIV …) i 3D-viseren for kollisjon mellom fag."}
      </div>
    </>
  );
}

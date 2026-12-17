// 3D-visning (samme som i Backend-siden) med filter for IFC: etasjer, typer av bygningsdeler og «skjul denne delen».
// 3D-visning i Filer: STL, OBJ, GLB/GLTF, 3MF og IFC. Home, orbit, pan, snitt, explode, mål (festing til hjørner og kanter),
// fullskjerm, og egenskaper for IFC-deler (klikk på en del: type, navn og alle egenskapssett).
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { rettSnurr } from "./rettSnurr"; // venstre-dra: snurr rundt loddrett akse og vipp – aldri skjev
import { TrackballControls } from "three/examples/jsm/controls/TrackballControls.js"; // fri rotasjon i alle retninger
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import * as WebIFC from "web-ifc";
import { SamletVisning } from "./samletVisning"; // store modeller: delene tegnes sammenslått (få tegnekall)
import { fagFraKlasse, fagNavn, nsKoder } from "./ifcFag";
import { hentLagret, lagre } from "./ifcLager";
import { api, hentToken } from "../api";
import Hoyremeny from "./Hoyremeny";

export const MODELL_TYPER = [".stl", ".obj", ".glb", ".gltf", ".3mf", ".ifc"];
export const er3d = (navn: string) => MODELL_TYPER.some((e) => navn.toLowerCase().endsWith(e));
const fmt = (n: number, d = 1) => n.toLocaleString("nb-NO", { maximumFractionDigits: d });
const HJORNE_PX = 18, KANT_PX = 10;
const FARGE = { hjorne: "#22c55e", kant: "#facc15", flate: "#ffffff" } as const;
type Treff = { p: THREE.Vector3; type: keyof typeof FARGE };

// Enhet i filen: IFC og glTF er i meter, STL og 3MF i millimeter, OBJ har ingen fast enhet
function enhetFor(navn: string): { tilMm: number | null } {
  const n = navn.toLowerCase();
  if (n.endsWith(".ifc") || n.endsWith(".glb") || n.endsWith(".gltf")) return { tilMm: 1000 };
  if (n.endsWith(".stl") || n.endsWith(".3mf")) return { tilMm: 1 };
  return { tilMm: null };
}

// IFC (BIM): web-ifc leser modellen og gir trekanter per bygningsdel, med farge og plassering
export type IfcEtasje = { id: number; navn: string; y: number; antall: number };
export type IfcGruppe = { navn: string; antall: number; typer: { navn: string; antall: number }[] };
type IfcKilde = { api: any; id: number; nr: number; navn: string; origo?: number[]; etasjer?: IfcEtasje[]; matrise?: THREE.Matrix4 };
// Flere modeller samtidig (ARK + RIB + RIV …): hver del får en id som er unik på tvers av filene (modellnr × 100 000 000 + IFC-id).
// Første modell (nr 0) beholder sine egne id-er, så alt som bruker én modell virker som før.
export const GID = 100_000_000;
export type Kilde3D = { navn: string; fil?: File; url?: string };
// Navn på bygningsdeler (IFC-type → norsk gruppe)
const TYPE_NAVN: [RegExp, string][] = [[/^IFCWALL/, "Vegger"], [/^IFCCURTAINWALL/, "Glassfasader"], [/^IFCSLAB/, "Dekker og gulv"], [/^IFCROOF/, "Tak"], [/^IFCWINDOW/, "Vinduer"], [/^IFCDOOR/, "Dører"],
  [/^IFCSTAIR/, "Trapper"], [/^IFCRAMP/, "Ramper"], [/^IFCRAILING/, "Rekkverk"], [/^IFCCOLUMN/, "Søyler"], [/^IFCBEAM/, "Bjelker"], [/^IFCMEMBER/, "Profiler og rammer"], [/^IFCPLATE/, "Plater"],
  [/^IFCCOVERING/, "Kledning og himling"], [/^IFCFURNI/, "Møbler og inventar"], [/^IFCSPACE/, "Rom (soner)"], [/^IFCFOOTING|^IFCPILE/, "Fundamenter"], [/^IFCFLOW|^IFCDISTRIBUTION|^IFCPIPE|^IFCDUCT|^IFCCABLE/, "Tekniske installasjoner"],
  [/^IFCBUILDINGELEMENTPART/, "Lag i vegger og dekker"], [/^IFCBUILDINGELEMENTPROXY/, "Andre objekter"]];
const IFC_NAVN = new Map<number, string>(Object.entries(WebIFC).filter(([k, v]) => k.startsWith("IFC") && typeof v === "number").map(([k, v]) => [v as number, k]));
const gruppeFor = (t: string) => TYPE_NAVN.find(([re]) => re.test(t))?.[1] ?? (t ? t.replace(/^IFC/, "").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "Ukjent"); // origo: der filens (0,0,0) havnet etter flytting til nullpunktet
// ---------- Realistisk visning: tekstur etter navnet på overflaten (IfcSurfaceStyle) eller materialet i modellen ----------
type Slag = "jord" | "tre" | "gress" | "betong" | "tegl" | "puss" | "takstein" | "glass" | "metall" | "grus";
const SLAG: [RegExp, Slag][] = [[/glass|glazing/i, "glass"], [/gress|(^|[^a-zæøå])gras([^a-zæøå]|$)|plen|grass|lawn|sedum|vegetasjon|grønt tak/i, "gress"], [/takstein|takpanne|roof ?tile/i, "takstein"],
  [/tegl|murstein|brick/i, "tegl"], [/(^|[^a-zæøå])(tre|treverk|kledning|panel|lerk|furu|gran|ceder|wood|timber|cladding|kebony|royal)([^a-zæøå]|$)|bordkledning|trekledning/i, "tre"],
  [/betong|concrete|sement/i, "betong"], [/puss|plaster|stucco|mur/i, "puss"], [/asfalt|grus|gravel|asphalt|belegning|heller|skifer/i, "grus"], [/stål|metall|alumin|steel|metal|sink|zink|kobber/i, "metall"]];
const slagFor = (t: string, utenGlass = false): Slag | null => { if (!t) return null; for (const [re, sl] of SLAG) if (!(utenGlass && sl === "glass") && re.test(t)) return sl; return null; };
const TEKSTUR = new Map<Slag, THREE.Texture | null>();
function tekstur(sl: Slag): THREE.Texture | null {
  if (TEKSTUR.has(sl)) return TEKSTUR.get(sl)!; let t: THREE.Texture | null = null;
  try { const N = 512; const cv = document.createElement("canvas"); cv.width = cv.height = N; const g = cv.getContext("2d")!; const R = Math.random; const gra = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;
    const prikker = (n: number, min: number, max: number, r0: number, r1: number, a: number) => { for (let i = 0; i < n; i++) { g.fillStyle = gra(Math.round(min + R() * (max - min)), a); const rr = r0 + R() * (r1 - r0); g.fillRect(R() * N, R() * N, rr, rr); } };
    let flis = 1; // meter per bilde
    if (sl === "jord") { g.fillStyle = gra(190); g.fillRect(0, 0, N, N); prikker(9000, 90, 230, 1.5, 4, 0.6); }
    else if (sl === "tre") { flis = 1.2; const b = N / 8; for (let i = 0; i < 8; i++) { g.fillStyle = gra(Math.round(150 + R() * 45)); g.fillRect(i * b, 0, b, N);
        for (let k = 0; k < 26; k++) { g.strokeStyle = gra(60, 0.1 + R() * 0.12); g.lineWidth = 1 + R() * 1.5; const x0 = i * b + 4 + R() * (b - 8); g.beginPath(); g.moveTo(x0, 0); for (let y = 0; y <= N; y += 32) g.lineTo(x0 + Math.sin(y / 60 + k) * 2, y); g.stroke(); }
        g.fillStyle = gra(70); g.fillRect(i * b, 0, 3, N); } }
    else if (sl === "gress") { g.fillStyle = gra(205); g.fillRect(0, 0, N, N); for (let i = 0; i < 9000; i++) { g.strokeStyle = gra(Math.round(140 + R() * 115), 0.8); g.lineWidth = 1.2; const x = R() * N, y = R() * N, l = 3 + R() * 7, a = -Math.PI / 2 + (R() - 0.5) * 0.9; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); } }
    else if (sl === "betong") { flis = 2; g.fillStyle = gra(232); g.fillRect(0, 0, N, N); prikker(9000, 170, 255, 1, 2.5, 0.45); prikker(60, 160, 210, 20, 60, 0.05); }
    else if (sl === "puss") { g.fillStyle = gra(240); g.fillRect(0, 0, N, N); prikker(14000, 195, 255, 1, 2, 0.5); }
    else if (sl === "grus") { g.fillStyle = gra(205); g.fillRect(0, 0, N, N); prikker(7000, 110, 255, 1.5, 4, 0.7); }
    else if (sl === "tegl") { g.fillStyle = gra(248); g.fillRect(0, 0, N, N); const h = N / 13.3, w = N / 4; for (let rad = 0; rad * h < N; rad++) for (let k = -1; k < 5; k++) { const x = k * w + (rad % 2 ? w / 2 : 0); g.fillStyle = gra(Math.round(185 + R() * 30)); g.fillRect(x + 3, rad * h + 3, w - 6, h - 6); } }
    else if (sl === "takstein") { flis = 1.2; const h = N / 3.6, w = N / 4; for (let rad = 0; rad * h < N; rad++) { const gr = g.createLinearGradient(0, rad * h, 0, rad * h + h); gr.addColorStop(0, gra(240)); gr.addColorStop(1, gra(165)); g.fillStyle = gr; g.fillRect(0, rad * h, N, h);
        for (let k = 0; k < 4; k++) { const gx = g.createLinearGradient(k * w, 0, k * w + w, 0); gx.addColorStop(0, "rgba(0,0,0,0.12)"); gx.addColorStop(0.5, "rgba(255,255,255,0.08)"); gx.addColorStop(1, "rgba(0,0,0,0.12)"); g.fillStyle = gx; g.fillRect(k * w, rad * h, w, h); } } }
    else { TEKSTUR.set(sl, null); return null; } // glass og metall: uten bilde
    t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.repeat.set(1 / flis, 1 / flis);
  } catch { t = null; }
  TEKSTUR.set(sl, t); return t;
}
// UV-er for teksturen: fra verdenskoordinatene (meter), projisert på flaten etter retningen (vegg: bortover × opp, gulv/tak: x × z)
// Terrenget: trekantene som vender opp (gress) først, kantene (jord) etter – to grupper i samme form
const egenForm = (me: THREE.Mesh): THREE.BufferGeometry => { let g = me.geometry as THREE.BufferGeometry; if (g.userData.delt) { g = g.clone(); g.userData = {}; if (g.getAttribute("uv")) g.deleteAttribute("uv"); me.geometry = g; } return g; };
function delTopp(me: THREE.Mesh) { const geo = egenForm(me); if (geo.userData.topp) return; const ix = geo.getIndex(), n = geo.getAttribute("normal"); if (!ix || !n) return;
  const nm = new THREE.Matrix3().getNormalMatrix(me.matrixWorld), w = new THREE.Vector3(); const opp: number[] = [], side: number[] = [];
  for (let i = 0; i < ix.count; i += 3) { let y = 0; for (let k = 0; k < 3; k++) y += w.fromBufferAttribute(n, ix.getX(i + k)).applyMatrix3(nm).normalize().y; (y / 3 > 0.5 ? opp : side).push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)); }
  geo.setIndex([...opp, ...side]); geo.clearGroups(); geo.addGroup(0, opp.length, 0); geo.addGroup(opp.length, side.length, 1); geo.userData.topp = true; }
function boksUv(me: THREE.Mesh) { const geo = egenForm(me); if (geo.getAttribute("uv")) return; const p = geo.getAttribute("position"), n = geo.getAttribute("normal"); if (!p || !n) return;
  const mw = me.matrixWorld, nm = new THREE.Matrix3().getNormalMatrix(mw), v = new THREE.Vector3(), w = new THREE.Vector3(); const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mw); w.fromBufferAttribute(n, i).applyMatrix3(nm); const ax = Math.abs(w.x), ay = Math.abs(w.y), az = Math.abs(w.z);
    if (ay >= ax && ay >= az) { uv[i * 2] = v.x; uv[i * 2 + 1] = v.z; } else if (ax >= az) { uv[i * 2] = v.z; uv[i * 2 + 1] = v.y; } else { uv[i * 2] = v.x; uv[i * 2 + 1] = v.y; } }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); }
async function lastIfc(data: ArrayBuffer, nr: number, navn: string, forste: THREE.Matrix4 | null, fremdrift?: (andel: number) => void): Promise<{ gruppe: THREE.Group; kilde: IfcKilde }> {
  const api = new WebIFC.IfcAPI();
  api.SetWasmPath(import.meta.env.BASE_URL + "wasm/", true);
  await api.Init();
  const id = api.OpenModel(new Uint8Array(data), { COORDINATE_TO_ORIGIN: true } as any);
  const gruppe = new THREE.Group();
  const materialer = new Map<string, THREE.MeshStandardMaterial>();
  // Navnene til realistisk visning: overflatestilen med samme farge, og materialet delen er knyttet til
  const rgbN = (r: number, g: number, b: number) => `${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)}`; const tallV = (x: any) => Number(x?.value ?? x);
  const stilNavn = new Map<string, string[]>(); const matNavn = new Map<number, string>();
  try { const ss = api.GetLineIDsWithType(id, WebIFC.IFCSURFACESTYLE); for (let i = 0; i < ss.size(); i++) { const st = api.GetLine(id, ss.get(i)); const n = String(st?.Name?.value ?? "").trim(); if (!n) continue;
      for (const x of st?.Styles ?? []) { const rr = x?.value != null ? api.GetLine(id, x.value) : null; const cr = rr?.SurfaceColour?.value; const c = cr != null ? api.GetLine(id, cr) : null; if (!c) continue;
        const k = rgbN(tallV(c.Red), tallV(c.Green), tallV(c.Blue)); stilNavn.set(k, [...(stilNavn.get(k) ?? []), n]); } } } catch { /* uten stilnavn */ }
  try { const navnAv = (ref: number, d = 0): string[] => { if (d > 4) return []; const l = api.GetLine(id, ref); if (!l) return []; if (api.GetLineType(id, ref) === WebIFC.IFCMATERIAL) return l.Name?.value ? [String(l.Name.value)] : [];
        const ut: string[] = []; for (const f0 of ["ForLayerSet", "ForProfileSet", "Material"]) if (l[f0]?.value != null) ut.push(...navnAv(l[f0].value, d + 1));
        for (const f0 of ["MaterialLayers", "Materials", "MaterialConstituents", "MaterialProfiles"]) for (const x of l[f0] ?? []) if (x?.value != null) ut.push(...navnAv(x.value, d + 1)); return ut; };
    const rel = api.GetLineIDsWithType(id, WebIFC.IFCRELASSOCIATESMATERIAL); for (let i = 0; i < rel.size(); i++) { const l = api.GetLine(id, rel.get(i)); const m0 = l?.RelatingMaterial?.value; if (m0 == null) continue;
      const n = navnAv(m0).join(" "); if (n) for (const o of l?.RelatedObjects ?? []) if (o?.value != null) matNavn.set(o.value, n); } } catch { /* uten materialnavn */ }
  const delt = new Map<number, THREE.BufferGeometry>(); // samme form brukt flere steder (vinduer, rekkverk …) leses og lagres én gang
  const behandle = (mesh: any) => {
    const pg = mesh.geometries;
    for (let i = 0; i < pg.size(); i++) {
      const p = pg.get(i);
      let geo = delt.get(p.geometryExpressID); let g: any = null;
      if (geo) geo.userData.delt = true; else {
      g = api.GetGeometry(id, p.geometryExpressID);
      const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
      const ix = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
      const pos = new Float32Array(v.length / 2), nor = new Float32Array(v.length / 2);
      for (let k = 0; k < v.length; k += 6) { const j = k / 2; pos[j] = v[k]; pos[j + 1] = v[k + 1]; pos[j + 2] = v[k + 2]; nor[j] = v[k + 3]; nor[j + 1] = v[k + 4]; nor[j + 2] = v[k + 5]; }
      geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.setIndex(new THREE.BufferAttribute(ix, 1)); delt.set(p.geometryExpressID, geo); }
      const c = p.color; const nokkel = `${c.x},${c.y},${c.z},${c.w}`;
      let m = materialer.get(nokkel);
      if (!m) { m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(c.x, c.y, c.z, THREE.SRGBColorSpace), transparent: c.w < 1, opacity: c.w, side: THREE.DoubleSide, metalness: 0, roughness: 0.8 }); m.userData.stil = (stilNavn.get(rgbN(c.x, c.y, c.z)) ?? []).join(" "); materialer.set(nokkel, m); }
      const me = new THREE.Mesh(geo, m); me.applyMatrix4(new THREE.Matrix4().fromArray(p.flatTransformation)); me.userData.expressID = nr * GID + mesh.expressID; me.userData.eid = mesh.expressID; me.userData.modell = nr; me.userData.mat = m; me.userData.matNavn = matNavn.get(mesh.expressID) ?? ""; gruppe.add(me);
      let tn = ""; try { tn = IFC_NAVN.get(api.GetLineType(id, mesh.expressID)) ?? ""; } catch { /* ukjent */ } me.userData.gruppe = gruppeFor(tn); me.userData.klasse = tn;
      g?.delete();
    }
  };
  // Alt i én gjennomgang: rekkefølgen bestemmer hvor web-ifc flytter modellen (COORDINATE_TO_ORIGIN), og dermed volumene og
  // plasseringen av lagrede markeringer og mål. Å lese bitvis ga en annen rekkefølge.
  fremdrift?.(0);
  api.StreamAllMeshes(id, behandle);
  let origo: number[] | undefined;
  let matrise: THREE.Matrix4 | undefined;
  try { const m = api.GetCoordinationMatrix(id); if (m?.length === 16) { origo = [m[12], m[13], m[14]]; matrise = new THREE.Matrix4().fromArray(m); } } catch { /* ukjent */ }
  // Modell 2, 3 … legges i samme koordinatsystem som den første (matrisen finnes først etter at geometrien er lest)
  if (forste && matrise) { gruppe.applyMatrix4(forste.clone().multiply(matrise.clone().invert())); gruppe.updateMatrixWorld(true); }
  // Etasjer: delene som ligger i hver IfcBuildingStorey; høyden = bunnen av delene (20-persentil)
  const iEtasje = new Map<number, number>();
  try { const rel = api.GetLineIDsWithType(id, WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE); for (let i = 0; i < rel.size(); i++) { const l = api.GetLine(id, rel.get(i)); const s = l?.RelatingStructure?.value; if (s != null) for (const e of l?.RelatedElements ?? []) if (e?.value != null) iEtasje.set(e.value, s); } } catch { /* uten relasjoner */ }
  // Deler av andre deler ligger ikke selv i etasjen (lag i vegger og dekker, rammer og felt i glassfasader) – de arver etasjen fra delen de hører til
  try { const forelder = new Map<number, number>(); const rel = api.GetLineIDsWithType(id, WebIFC.IFCRELAGGREGATES);
    for (let i = 0; i < rel.size(); i++) { const l = api.GetLine(id, rel.get(i)); const p = l?.RelatingObject?.value; if (p != null) for (const o of l?.RelatedObjects ?? []) if (o?.value != null) forelder.set(o.value, p); }
    for (const barn of forelder.keys()) { if (iEtasje.has(barn)) continue; let p = forelder.get(barn);
      for (let n = 0; p != null && n < 5; n++) { const s = iEtasje.get(p); if (s != null) { iEtasje.set(barn, s); break; } p = forelder.get(p); } }
  } catch { /* uten relasjoner */ }
  const etasjer: IfcEtasje[] = []; const bunn = new Map<number, number[]>();
  for (const c of gruppe.children) { const s = iEtasje.get(c.userData.eid); c.userData.etasje = s != null ? nr * GID + s : null; if (s != null) { const b = new THREE.Box3().setFromObject(c); const l = bunn.get(s); if (l) l.push(b.min.y); else bunn.set(s, [b.min.y]); } }
  const delerIEtasje = new Map<number, Set<number>>(); for (const c of gruppe.children) { const e = c.userData.etasje; if (e == null) continue; const x = delerIEtasje.get(e); if (x) x.add(c.userData.expressID); else delerIEtasje.set(e, new Set([c.userData.expressID])); }
  try { const ids = api.GetLineIDsWithType(id, WebIFC.IFCBUILDINGSTOREY); for (let i = 0; i < ids.size(); i++) { const sid = ids.get(i); const l = api.GetLine(id, sid); const ys = (bunn.get(sid) ?? []).sort((a, b) => a - b);
    etasjer.push({ id: nr * GID + sid, navn: String(l?.Name?.value ?? l?.LongName?.value ?? `Etasje ${i + 1}`), y: ys.length ? ys[Math.floor(ys.length * 0.2)] : Number(l?.Elevation?.value ?? 0), antall: delerIEtasje.get(nr * GID + sid)?.size ?? 0 }); } } catch { /* uten etasjer */ }
  etasjer.sort((a, b) => a.y - b.y);
  // Vegger og dekker delt i lag (IfcBuildingElementPart): både helheten og lagene har geometri – bare det ene vises om gangen
  try { const lagI = new Set<number>(), harLag = new Set<number>(); const rel = api.GetLineIDsWithType(id, WebIFC.IFCRELAGGREGATES);
    for (let i = 0; i < rel.size(); i++) { const l = api.GetLine(id, rel.get(i)); const p = l?.RelatingObject?.value; if (p == null) continue;
      for (const o of l?.RelatedObjects ?? []) { if (o?.value == null) continue; let k = 0; try { k = api.GetLineType(id, o.value); } catch { /* ukjent */ } if (k === WebIFC.IFCBUILDINGELEMENTPART) { lagI.add(o.value); harLag.add(p); } } }
    const formVol = new Map<number, number>(); for (const c of gruppe.children) { c.updateMatrixWorld(true); formVol.set(c.userData.eid, (formVol.get(c.userData.eid) ?? 0) + Math.abs(geoVolum(c as THREE.Mesh))); }
    const medForm = new Set([...formVol.entries()].filter(([, v]) => v > 1e-6).map(([e]) => e)); /* en «form» uten volum (bare en akse) teller ikke */ const forelderAv = new Map<number, number>();
    for (let i = 0; i < rel.size(); i++) { const l = api.GetLine(id, rel.get(i)); const p = l?.RelatingObject?.value; if (p == null) continue; for (const o of l?.RelatedObjects ?? []) if (o?.value != null && lagI.has(o.value)) forelderAv.set(o.value, p); }
    const harFormBarn = new Set<number>(); for (const [b, f] of forelderAv) if (medForm.has(b)) harFormBarn.add(f);
    for (const c of gruppe.children) { const p = forelderAv.get(c.userData.eid);
      if (p != null && !medForm.has(p)) { c.userData.forelder = nr * GID + p; c.userData.forelderLokal = p; let tn = ""; try { tn = IFC_NAVN.get(api.GetLineType(id, p)) ?? ""; } catch { /* ukjent */ } c.userData.gruppe = gruppeFor(tn); }
      else if (p != null) c.userData.lag = true; else if (harLag.has(c.userData.eid) && harFormBarn.has(c.userData.eid)) c.userData.harLag = true; }
  } catch { /* uten relasjoner */ }
  const typeAv = new Map<number, string>();
  try { const rel = api.GetLineIDsWithType(id, WebIFC.IFCRELDEFINESBYTYPE); for (let i = 0; i < rel.size(); i++) { const l = api.GetLine(id, rel.get(i)); const t = l?.RelatingType?.value; if (t == null) continue; let tn = ""; try { const tl = api.GetLine(id, t); tn = String(tl?.Name?.value ?? tl?.ElementType?.value ?? "").trim(); } catch { /* ukjent */ } if (!tn) continue; for (const e of l?.RelatedObjects ?? []) if (e?.value != null) typeAv.set(e.value, tn); } } catch { /* uten typer */ }
  const sett = new Set<number>(); for (const c of gruppe.children) sett.add(c.userData.eid);
  for (const eid of sett) { if (typeAv.has(eid)) continue; try { const l = api.GetLine(id, eid); const ot = String(l?.ObjectType?.value ?? "").trim(); if (ot) typeAv.set(eid, ot); } catch { /* ukjent */ } }
  const proxyType = new Map<number, string | undefined>();
  const typeFraBeskrivelse = (eid: number) => { if (proxyType.has(eid)) return proxyType.get(eid); let t: string | undefined; try { if (api.GetLineType(id, eid) === WebIFC.IFCBUILDINGELEMENTPROXY) t = String(api.GetLine(id, eid)?.Description?.value ?? "").replace(/\s*\(.*$/, "").trim() || undefined; } catch { /* ukjent */ } proxyType.set(eid, t); return t; };
  for (const c of gruppe.children) c.userData.type = typeAv.get(c.userData.eid) ?? typeFraBeskrivelse(c.userData.eid) ?? "(uten type)";
  // Deler av en del uten egen form får forelderens type (f.eks. fundamentet eller veggen de bygger opp)
  for (const c of gruppe.children) { const p = c.userData.forelderLokal; if (p == null) continue; let tn = typeAv.get(p); if (!tn) { try { tn = String(api.GetLine(id, p)?.ObjectType?.value ?? "").trim(); } catch { /* ukjent */ } } if (tn) c.userData.type = tn; }
  // Fag til filteret: NS 3451 fra klassifiseringen (delen, delen den hører til eller typen), ellers ut fra IFC-klassen
  { const ns = nsKoder(api, id); const typeId = new Map<number, number>();
    try { const rel = api.GetLineIDsWithType(id, WebIFC.IFCRELDEFINESBYTYPE); for (let i = 0; i < rel.size(); i++) { const l = api.GetLine(id, rel.get(i)); const t = l?.RelatingType?.value; if (t != null) for (const o of l?.RelatedObjects ?? []) if (o?.value != null) typeId.set(o.value, t); } } catch { /* uten typer */ }
    const klasseAv = (e: number) => { try { return IFC_NAVN.get(api.GetLineType(id, e)) ?? ""; } catch { return ""; } };
    for (const c of gruppe.children) { const e: number = c.userData.forelderLokal ?? c.userData.eid; const ty = typeId.get(e);
      const k = ns.get(e) ?? (ty != null ? ns.get(ty) : undefined); c.userData.fag = k ? fagNavn(k[0]) : fagFraKlasse(e === c.userData.eid ? c.userData.klasse : klasseAv(e)); } }
  return { gruppe, kilde: { api, id, nr, navn, origo, etasjer, matrise } }; // lukkes når visningen lukkes
}
// Fagene i modellene med antall deler, i NS 3451-rekkefølge
function lagFag(rot: THREE.Object3D): { navn: string; antall: number }[] {
  const fag = new Map<string, Set<number>>();
  rot.traverse((c) => { if (!(c as THREE.Mesh).isMesh || c.userData.expressID == null || !c.userData.fag) return; const x = fag.get(c.userData.fag); if (x) x.add(c.userData.expressID); else fag.set(c.userData.fag, new Set([c.userData.expressID])); });
  return [...fag.entries()].map(([navn, x]) => ({ navn, antall: x.size })).sort((a, b) => a.navn.localeCompare(b.navn, "nb", { numeric: true }));
}
// Leser svaret bit for bit og melder hvor mange MB som er hentet (størrelsen er ukjent når fila kommer komprimert)
async function lesMedFremdrift(r: Response, meld: (mb: number) => void): Promise<ArrayBuffer> {
  if (!r.body) return r.arrayBuffer();
  const leser = r.body.getReader(); const biter: Uint8Array[] = []; let n = 0, sist = 0;
  for (;;) { const { done, value } = await leser.read(); if (done) break; biter.push(value); n += value.byteLength; if (n - sist > 2e6) { sist = n; meld(Math.round(n / 1e6)); } }
  const ut = new Uint8Array(n); let o = 0; for (const b of biter) { ut.set(b, o); o += b.byteLength; }
  return ut.buffer;
}
const hentInnloggetId = () => { try { const p = JSON.parse(atob(hentToken().split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return String(p.id ?? ""); } catch { return ""; } };
// Grupper (vegger, dekker …) med typene sine – antall deler (ikke trekant-biter), for alle modellene samlet
function lagTyper(rot: THREE.Object3D): IfcGruppe[] {
  const tre = new Map<string, Map<string, Set<number>>>();
  rot.traverse((c) => { if (!(c as THREE.Mesh).isMesh || c.userData.expressID == null) return; const g = tre.get(c.userData.gruppe) ?? new Map(); const t = g.get(c.userData.type) ?? new Set<number>(); t.add(c.userData.expressID); g.set(c.userData.type, t); tre.set(c.userData.gruppe, g); });
  return [...tre.entries()].map(([navn, g]) => ({ navn, antall: [...g.values()].reduce((a, x) => a + x.size, 0), typer: [...g.entries()].map(([t, x]) => ({ navn: t, antall: x.size })).sort((a, b) => b.antall - a.antall) })).sort((a, b) => b.antall - a.antall);
}

type Egenskaper = { tittel: string; type: string; grupper: { navn: string; rader: [string, string][] }[] };
const verdi = (v: any): string => v == null ? "" : typeof v === "object" ? ("value" in v ? verdi(v.value) : "") : typeof v === "number" ? fmt(v, 3) : String(v);
// Egenskapspanelet: «Mål (beregnet fra modellen)» – dimensjon, lengde og volum, eller delene i et sammensatt element
const mmTekst = (n: number) => `${n.toLocaleString("nb-NO")} mm`;
function malGruppe(stk?: { t: number; b: number; l: number; v: number }[]): { navn: string; rader: [string, string][] } | null {
  if (!stk?.length) return null;
  const vol = stk.reduce((a, s) => a + s.v, 0); const rader: [string, string][] = [];
  if (stk.length === 1) { const s = stk[0];
    if (erLinear(s)) { rader.push(["Dimensjon", `${s.t} × ${s.b} mm`], ["Lengde", mmTekst(s.l)]); } else rader.push(["Mål", `${s.t} × ${s.b} × ${s.l} mm`]);
  } else {
    rader.push(["Antall deler", String(stk.length)]);
    const m = new Map<string, number>(); for (const s of stk) { const k = erLinear(s) ? `${s.t} × ${s.b}|${mmTekst(s.l)}` : `${s.t} × ${s.b} × ${s.l} mm|`; m.set(k, (m.get(k) ?? 0) + 1); }
    for (const [k, n] of [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "nb", { numeric: true }))) { const [dim, l] = k.split("|"); rader.push([`${n} stk ${dim}`, l || "(kloss/plate)"]); }
  }
  if (vol > 0) rader.push(["Volum", `${vol.toLocaleString("nb-NO", { maximumFractionDigits: 4 })} m³`]);
  rader.push(["Merk", "Regnet ut fra formen i modellen. Lengden er lengste mål (med skrå kapp)."]);
  return { navn: "Mål (beregnet fra modellen)", rader };
}
async function lesEgenskaper(k: IfcKilde, eid: number): Promise<Egenskaper> {
  const linje = k.api.GetLine(k.id, eid, false);
  const type = (() => { try { return k.api.GetNameFromTypeCode(linje.type) ?? ""; } catch { return ""; } })();
  const grupper: Egenskaper["grupper"] = [{ navn: "Generelt", rader: ([["Type", type], ["Navn", verdi(linje.Name)], ["Beskrivelse", verdi(linje.Description)], ["Objekttype", verdi(linje.ObjectType)], ["Tag", verdi(linje.Tag)], ["GlobalId", verdi(linje.GlobalId)]] as [string, string][]).filter(([, v]) => v) }];
  try {
    const sett = await k.api.properties.getPropertySets(k.id, eid, true);
    for (const ps of sett ?? []) {
      const rader: [string, string][] = [];
      for (const pr of ps.HasProperties ?? []) rader.push([verdi(pr.Name), verdi(pr.NominalValue) || verdi(pr.EnumerationValues?.[0])]);
      for (const q of ps.Quantities ?? []) rader.push([verdi(q.Name), verdi(q.LengthValue ?? q.AreaValue ?? q.VolumeValue ?? q.CountValue ?? q.WeightValue)]);
      if (rader.length) grupper.push({ navn: verdi(ps.Name) || "Egenskaper", rader });
    }
  } catch { /* egenskapssett finnes ikke */ }
  try {
    const mat = await k.api.properties.getMaterialsProperties(k.id, eid, true);
    const navn = (mat ?? []).flatMap((m: any) => [verdi(m.Name), ...(m.MaterialLayers ?? []).map((l: any) => verdi(l.Material?.Name))]).filter(Boolean);
    if (navn.length) grupper.push({ navn: "Materialer", rader: navn.map((n: string) => ["Materiale", n] as [string, string]) });
  } catch { /* ingen materialer */ }
  return { tittel: verdi(linje.Name) || type || `#${eid}`, type, grupper };
}

export type IfcDel = { gruppe: string; type: string; etasje: number | null; modell: number; vol?: number; forelder?: number; barn?: number[]; flate?: number; stk?: { t: number; b: number; l: number; v: number }[] }; // stk: delene elementet er laget av (én per form), mål i mm og volum i m³ – regnet fra formen // flate: arealet til et lag (del), målt fra formen // forelder/barn: del uten egen form (f.eks. fundament) som vises med delene sine // vol: volum (m³) regnet ut fra geometrien
// Volumet av en lukket trekantflate (summen av tetraedre mot origo), i modellens enheter (meter)
const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), tX = new THREE.Vector3();
function geoKlynger(me: THREE.Mesh, K: Map<string, number>) {
  const g = me.geometry as THREE.BufferGeometry; const pos = g?.attributes?.position as THREE.BufferAttribute | undefined; if (!pos) return; const ix = g.index; const m = me.matrixWorld; const n = ix ? ix.count : pos.count;
  for (let i = 0; i + 2 < n; i += 3) { tA.fromBufferAttribute(pos, ix ? ix.getX(i) : i).applyMatrix4(m); tB.fromBufferAttribute(pos, ix ? ix.getX(i + 1) : i + 1).applyMatrix4(m); tC.fromBufferAttribute(pos, ix ? ix.getX(i + 2) : i + 2).applyMatrix4(m);
    tX.subVectors(tB, tA).cross(tC.sub(tA)); const ar = tX.length() / 2; if (ar < 1e-9) continue; tX.normalize(); const k = `${Math.round(tX.x * 12)},${Math.round(tX.y * 12)},${Math.round(tX.z * 12)}`; K.set(k, (K.get(k) ?? 0) + ar); }
}
function geoVolum(me: THREE.Mesh): number {
  const g = me.geometry as THREE.BufferGeometry; const pos = g?.attributes?.position as THREE.BufferAttribute | undefined; if (!pos) return 0; const ix = g.index; const m = me.matrixWorld; const n = ix ? ix.count : pos.count; let v = 0;
  for (let i = 0; i + 2 < n; i += 3) { tA.fromBufferAttribute(pos, ix ? ix.getX(i) : i).applyMatrix4(m); tB.fromBufferAttribute(pos, ix ? ix.getX(i + 1) : i + 1).applyMatrix4(m); tC.fromBufferAttribute(pos, ix ? ix.getX(i + 2) : i + 2).applyMatrix4(m); v += tA.dot(tX.crossVectors(tB, tC)) / 6; }
  return v;
}
// Mål på en del ut fra formen (når modellen ikke har lengde/dimensjon som egenskaper, f.eks. Pamir og andre trekonstruksjoner).
// Aksene finnes fra flatene: den største flategruppen og den største som står vinkelrett på den gir tverrsnittets to retninger,
// lengderetningen er vinkelrett på begge. Det gir riktige mål også for deler med skrå kapp. Svar i mm: t (tynnest), b, l (lengst).
const mN = new THREE.Vector3(), mA = new THREE.Vector3(), mB = new THREE.Vector3(), mC = new THREE.Vector3(), mV = new THREE.Vector3();
export function geoMal(me: THREE.Mesh): { t: number; b: number; l: number } | null {
  const g = me.geometry as THREE.BufferGeometry; const pos = g?.attributes?.position as THREE.BufferAttribute | undefined; if (!pos || pos.count < 4) return null;
  me.updateMatrixWorld(true); const m = me.matrixWorld; const ix = g.index; const n = ix ? ix.count : pos.count; if (n > 60000) return null;
  const grupper = new Map<string, { x: number; y: number; z: number; a: number }>();
  for (let i = 0; i + 2 < n; i += 3) {
    mA.fromBufferAttribute(pos, ix ? ix.getX(i) : i).applyMatrix4(m); mB.fromBufferAttribute(pos, ix ? ix.getX(i + 1) : i + 1).applyMatrix4(m); mC.fromBufferAttribute(pos, ix ? ix.getX(i + 2) : i + 2).applyMatrix4(m);
    mN.subVectors(mB, mA).cross(mV.subVectors(mC, mA)); const ar = mN.length() / 2; if (ar < 1e-12) continue; mN.normalize();
    if (mN.x < -1e-6 || (Math.abs(mN.x) <= 1e-6 && (mN.y < -1e-6 || (Math.abs(mN.y) <= 1e-6 && mN.z < 0)))) mN.negate(); // n og −n er samme retning
    const k = `${Math.round(mN.x * 40)},${Math.round(mN.y * 40)},${Math.round(mN.z * 40)}`; const x = grupper.get(k) ?? { x: 0, y: 0, z: 0, a: 0 };
    x.x += mN.x * ar; x.y += mN.y * ar; x.z += mN.z * ar; x.a += ar; grupper.set(k, x);
  }
  const l = [...grupper.values()].sort((p, q) => q.a - p.a); if (!l.length) return null;
  const a1 = new THREE.Vector3(l[0].x, l[0].y, l[0].z).normalize();
  const g2 = l.find((x) => Math.abs(new THREE.Vector3(x.x, x.y, x.z).normalize().dot(a1)) < 0.2);
  let a2 = g2 ? new THREE.Vector3(g2.x, g2.y, g2.z).normalize() : new THREE.Vector3(Math.abs(a1.z) < 0.9 ? 0 : 1, 0, Math.abs(a1.z) < 0.9 ? 1 : 0);
  a2.sub(a1.clone().multiplyScalar(a2.dot(a1))).normalize(); const a3 = a1.clone().cross(a2).normalize();
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; const akser = [a1, a2, a3];
  const steg = Math.max(1, Math.floor(pos.count / 20000));
  for (let i = 0; i < pos.count; i += steg) { mV.fromBufferAttribute(pos, i).applyMatrix4(m); for (let j = 0; j < 3; j++) { const s = mV.dot(akser[j]); if (s < mn[j]) mn[j] = s; if (s > mx[j]) mx[j] = s; } }
  const d = [0, 1, 2].map((j) => Math.round((mx[j] - mn[j]) * 1000)).sort((p, q) => p - q); // modellen er i meter
  if (!(d[2] > 0)) return null;
  return { t: d[0], b: d[1], l: d[2] };
}
// Lineære deler (bjelker, stendere, lekter …): tverrsnittet er smalt. Plater, vegger og dekker får ikke «dimensjon».
export const erLinear = (s: { t: number; b: number; l: number }) => s.b <= 400 && s.l >= 2 * s.b;
export const dimTekst = (s: { t: number; b: number }) => `${s.t}×${s.b}`;

export type IfcModell = { nr: number; navn: string; api: any; id: number };
export type IfcTilgang = { modeller: IfcModell[]; etasjer: IfcEtasje[]; deler: Map<number, IfcDel>; merk: (eids: number[], fly?: boolean, gjennom?: boolean) => void; isoler: (eids: number[] | null) => void;
  kollisjon: (a: number[], b: number[]) => void; // a rød, b blå, resten gjennomsiktig; tom liste = vanlig visning
  meshes: () => Map<number, THREE.Mesh[]> }; // delene med geometri (verdenskoordinater via matrixWorld) – til kollisjonskontrollen

type Maling = { a: THREE.Vector3; b: THREE.Vector3; linje: THREE.Line; etikett: HTMLDivElement; pa: HTMLDivElement; pb: HTMLDivElement };

// url: fil fra Filer (hentes med innloggingen). fil: en lokal fil (dratt inn i 3D-viseren) – lastes ikke opp noe sted.
// Elektro i 3D: punktene og kabelrutene i modellens egne koordinater (meter), symbolet som SVG-tekst
export type ElPkt3 = { id: string; x: number; y: number; z: number; nx: number; ny: number; nz: number; ikon: string; valgt: boolean };
export type ElektroLag = { punkter: ElPkt3[]; linjer: { pts: [number, number, number][]; farge: string }[]; plasser: boolean;
  onPlasser: (p: { x: number; y: number; z: number; nx: number; ny: number; nz: number; gulv: number }) => void; onVelg: (id: string | null) => void };
export default function Modell3D({ url, navn, fil, kilder, etasje, onEtasjer, onIfc, onValgtDel, enkel = false, elektro, mobil = false }: { mobil?: boolean; elektro?: ElektroLag; enkel?: boolean; url?: string; navn: string; fil?: File; kilder?: Kilde3D[]; etasje?: number | null; onEtasjer?: (l: IfcEtasje[]) => void;
  onIfc?: (t: IfcTilgang | null) => void; onValgtDel?: (eid: number | null) => void }) {
  const elRef = useRef<ElektroLag | undefined>(elektro); elRef.current = elektro;
  const kilderRef = useRef<Kilde3D[]>([]); kilderRef.current = kilder?.length ? kilder : [{ navn, fil, url }];
  const kildeNokkel = kilderRef.current.map((k) => `${k.navn}|${k.url ?? ""}|${k.fil?.size ?? ""}|${k.fil?.lastModified ?? ""}`).join("§");
  const [modellNavn, setModellNavn] = useState<string[]>([]); const [skjulModeller, setSkjulModeller] = useState<Set<number>>(new Set());
  // Mengder / dør- og vindusskjema: modellen deles med tabellene (markering, «vis bare disse») og klikk på en del meldes tilbake
  const onIfcRef = useRef(onIfc); onIfcRef.current = onIfc; const onValgtRef = useRef(onValgtDel); onValgtRef.current = onValgtDel;
  const [isolert, setIsolert] = useState<Set<number> | null>(null);
  // Filter (IFC): hvilke etasjer og typer som vises, og enkeltdeler som er skjult
  const [ifcInfo, setIfcInfo] = useState<{ etasjer: IfcEtasje[]; typer: IfcGruppe[]; fag: { navn: string; antall: number }[] } | null>(null);
  const [skjulFag, setSkjulFag] = useState<Set<string>>(new Set());
  const [skjulUnder, setSkjulUnder] = useState<Set<string>>(new Set()); const [apneGrupper, setApneGrupper] = useState<Set<string>>(new Set());
  const [visFilter, setVisFilter] = useState(false); const [skjulTyper, setSkjulTyper] = useState<Set<string>>(new Set());
  const [visEtasjer, setVisEtasjer] = useState<Set<number> | null>(null); const [skjulte, setSkjulte] = useState<Set<number>>(new Set()); const valgtEid = useRef<number | null>(null);
  // Etasjevalget brukes også når modellen er ferdig lastet (valgt før lasting = ble ikke vist før man byttet etasje)
  useEffect(() => { if (etasje === undefined) return; setVisEtasjer(etasje == null ? null : new Set([etasje])); }, [etasje, ifcInfo]);
  const ramme = useRef<HTMLDivElement>(null);
  const boks = useRef<HTMLDivElement>(null);
  const styr = useRef<{ lengder?: () => number[]; filtrer?: (typer: Set<string>, etasjer: Set<number> | null, skjult: Set<number>, under?: Set<string>, iso?: Set<number> | null, skjulM?: Set<number>, skjulF?: Set<string>) => void; reset?: () => void; tegnEl?: () => void; vater?: () => void; gaa?: (på: boolean) => void; realistisk?: (på: boolean) => void; rutenett?: THREE.GridHelper; wire?: (på: boolean) => void; angre?: () => void; fjernAlle?: () => void; modus?: (på: boolean) => void;
    pan?: (på: boolean) => void; bakgrunn?: (lys: boolean) => void; skygger?: (på: boolean) => void; origo?: (på: boolean) => void; styring?: (på: boolean) => void; bilde?: () => HTMLCanvasElement; snitt?: (akse: "" | "x" | "y" | "z", andel: number, snu: boolean) => void; explode?: (f: number) => void; fjernValg?: () => void; kanter?: (på: boolean) => boolean; lag?: (på: boolean) => void }>({});
  const [verktoy, setVerktoy] = useState<"orbit" | "pan">("orbit");
  const [lys, setLys] = useState(() => localStorage.getItem("modell3d_lys") === "1"); const lysRef = useRef(lys);
  const [real, setReal] = useState(false); const [gaaPaa, setGaaPaa] = useState(false); const gaaAv = useRef<() => void>(() => {}); gaaAv.current = () => setGaaPaa(false);
  const [skygger, setSkygger] = useState(false); const [visOrigo, setVisOrigo] = useState(false); const [origoInfo, setOrigoInfo] = useState("");
  const [snittAkse, setSnittAkse] = useState<"" | "x" | "y" | "z">(""); const [snittAndel, setSnittAndel] = useState(50); const [snittSnu, setSnittSnu] = useState(false);
  const [explode, setExplode] = useState(0); const [visExplode, setVisExplode] = useState(false);
  const [egenskaper, setEgenskaper] = useState<Egenskaper | null>(null);
  // Høyreklikk i 3D-bildet: meny for delen under musa (eller for hele modellen)
  const [hMeny, setHMeny] = useState<{ x: number; y: number; eid: number | null } | null>(null);
  const hoyreRef = useRef<(x: number, y: number, eid: number | null) => void>(() => {}); hoyreRef.current = (x, y, eid) => setHMeny({ x, y, eid });
  const delerRef = useRef<Map<number, IfcDel> | null>(null); const egRef = useRef<Egenskaper | null>(null); egRef.current = egenskaper;
  // Markup: tegn på bildet (penn, pil, rektangel, tekst) – modellen står stille mens du tegner. Lagres som PNG.
  type Strek = { type: "penn" | "pil" | "boks" | "tekst"; farge: string; pkt: [number, number][]; tekst?: string };
  const [markup, setMarkup] = useState(false);
  const [mVerktoy, setMVerktoy] = useState<Strek["type"]>("penn");
  const [mFarge, setMFarge] = useState("#ef4444");
  const [antStreker, setAntStreker] = useState(0);
  const tegneRef = useRef<HTMLCanvasElement>(null);
  const streker = useRef<Strek[]>([]);
  const naa = useRef<Strek | null>(null);
  const tegnMarkup = () => {
    const c = tegneRef.current; if (!c) return; const g = c.getContext("2d")!; const d = window.devicePixelRatio || 1;
    if (c.width !== Math.round(c.clientWidth * d) || c.height !== Math.round(c.clientHeight * d)) { c.width = Math.round(c.clientWidth * d); c.height = Math.round(c.clientHeight * d); }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, c.clientWidth, c.clientHeight); g.lineCap = "round"; g.lineJoin = "round";
    for (const st of [...streker.current, ...(naa.current ? [naa.current] : [])]) {
      g.strokeStyle = st.farge; g.fillStyle = st.farge; g.lineWidth = 3; const [a, b] = [st.pkt[0], st.pkt[st.pkt.length - 1]];
      if (st.type === "penn") { g.beginPath(); st.pkt.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
      else if (st.type === "boks") { g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
      else if (st.type === "pil") {
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
        const v = Math.atan2(b[1] - a[1], b[0] - a[0]), l = 16; g.beginPath(); g.moveTo(b[0], b[1]);
        g.lineTo(b[0] - l * Math.cos(v - 0.45), b[1] - l * Math.sin(v - 0.45)); g.lineTo(b[0] - l * Math.cos(v + 0.45), b[1] - l * Math.sin(v + 0.45)); g.closePath(); g.fill();
      } else if (st.type === "tekst" && st.tekst) {
        g.font = "bold 18px sans-serif"; const w = g.measureText(st.tekst).width;
        g.fillStyle = "rgba(0,0,0,0.6)"; g.fillRect(a[0] - 4, a[1] - 20, w + 8, 26); g.fillStyle = st.farge; g.fillText(st.tekst, a[0], a[1]);
      }
    }
  };
  const mPunkt = (e: React.PointerEvent): [number, number] => { const r = tegneRef.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const mNed = (e: React.PointerEvent) => {
    e.preventDefault(); const p0 = mPunkt(e);
    if (mVerktoy === "tekst") { const t = window.prompt("Tekst:"); if (t?.trim()) { streker.current.push({ type: "tekst", farge: mFarge, pkt: [p0], tekst: t.trim() }); setAntStreker(streker.current.length); tegnMarkup(); } return; }
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId); naa.current = { type: mVerktoy, farge: mFarge, pkt: [p0] };
  };
  const mFlytt = (e: React.PointerEvent) => { if (!naa.current) return; const p1 = mPunkt(e); if (naa.current.type === "penn") naa.current.pkt.push(p1); else naa.current.pkt = [naa.current.pkt[0], p1]; tegnMarkup(); };
  const mOpp = () => { if (!naa.current) return; if (naa.current.pkt.length > 1) streker.current.push(naa.current); naa.current = null; setAntStreker(streker.current.length); tegnMarkup(); };
  // Markupen hører til bildet slik det står nå: den fjernes når du går ut av markup (lagre bildet først for å beholde den)
  const byttMarkup = (v: boolean) => {
    if (!v && streker.current.length && !window.confirm("Fjerne markupen? Trykk «Lagre bilde» først hvis du vil ta vare på den.")) return;
    if (!v) { streker.current = []; naa.current = null; setAntStreker(0); }
    setMarkup(v); styr.current.styring?.(!v); setTimeout(tegnMarkup, 0);
  };
  const lagreMarkup = () => {
    const kilde = styr.current.bilde?.(); const tegn = tegneRef.current; if (!kilde || !tegn) return;
    const c = document.createElement("canvas"); c.width = kilde.width; c.height = kilde.height; const g = c.getContext("2d")!;
    g.drawImage(kilde, 0, 0); g.drawImage(tegn, 0, 0, c.width, c.height);
    c.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `markup-${navn.replace(/\.[^.]+$/, "")}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }, "image/png");
  };
  const maleModus = useRef(false);
  const [status, setStatus] = useState("Laster modellen…");
  const [mal, setMal] = useState("");
  const [wire, setWire] = useState(false);
  // Kantlinjer (standard på) og lag i vegger/dekker (standard: lagene vises, så de synes i snitt)
  const [kanter, setKanter] = useState(() => localStorage.getItem("modell3d_kanter") !== "0"); const kanterRef = useRef(kanter);
  const [visLag, setVisLag] = useState(() => localStorage.getItem("modell3d_lag") !== "0"); const visLagRef = useRef(visLag); const [harLag, setHarLag] = useState(false);
  const [rutenett, setRutenett] = useState(true);
  const [maler, setMaler] = useState(false);
  const [antall, setAntall] = useState(0); const [malTilKalk, setMalTilKalk] = useState<number[] | null>(null);
  const [fullskjerm, setFullskjerm] = useState(false);

  useEffect(() => {
    const f = () => setFullskjerm(document.fullscreenElement === ramme.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  useEffect(() => {
    const el = boks.current; if (!el) return;
    let stopp = false; let raf = 0;
    const enhet = enhetFor(navn);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); // bufferet beholdes så markup kan lagres som bilde
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // skarp nok – full tetthet på høyoppløste skjermer (Surface) koster flere ganger så mye å tegne
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setClearColor(0x1e1e24);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    // Naturlig lys: lys himmel og mørkere bakke, sol ovenfra (litt skrått) og et svakt motlys – toppen blir lysest
    scene.add(new THREE.HemisphereLight(0xdfeeff, 0x5b4f43, 0.55)); // svakere: omgivelseslyset (under) gir resten
    const sol = new THREE.DirectionalLight(0xfff3dd, 2.2); sol.position.set(0.35, 1, 0.25); scene.add(sol); scene.add(sol.target);
    const motlys = new THREE.DirectionalLight(0xcfd8e6, 0.35); motlys.position.set(-0.6, 0.3, -0.8); scene.add(motlys);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    try { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); } catch { /* uten omgivelseslys */ }
    let skyggeGulv: THREE.Mesh | null = null;
    const kamera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(1, el.clientHeight), 0.01, 100000);
    const kontroll = new TrackballControls(kamera, renderer.domElement); kontroll.staticMoving = true; kontroll.rotateSpeed = 2.5; kontroll.zoomSpeed = 1.2; kontroll.panSpeed = 0.8; // snurr uendelig i alle retninger (også over toppen), stopper når musa slippes
    rettSnurr(kontroll, kamera, renderer.domElement);
    kontroll.mouseButtons.MIDDLE = THREE.MOUSE.PAN; // hold rullehjulet inne og dra = flytt (zoom er fortsatt hjulet)
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const settBakgrunn = (lys: boolean) => { renderer.setClearColor(lys ? 0xeef0f3 : 0x1e1e24); const g = styr.current.rutenett as any; if (g?.material) (Array.isArray(g.material) ? g.material : [g.material]).forEach((m: any) => m.color?.set(lys ? 0xb8bcc6 : 0x3a3a44)); };
    settBakgrunn(lysRef.current); styr.current.bakgrunn = settBakgrunn;
    // Vater: opp er opp igjen (fri rotasjon kan vippe modellen) – samme punkt og samme retning, bare uten helning
    styr.current.vater = () => { if (!kontroll.enabled) return; const ret = kontroll.target.clone().sub(kamera.position); const l = ret.length() || 1;
      if (Math.abs(ret.y / l) > 0.995) kamera.position.add(new THREE.Vector3(0, 0, l * 0.02)); // rett ovenfra: litt på skrå, ellers er «opp» ubestemt
      kamera.up.set(0, 1, 0); kamera.lookAt(kontroll.target); kontroll.update(); };
    const vaterTast = (e: KeyboardEvent) => { const m = e.target as HTMLElement | null; if (m && /INPUT|TEXTAREA|SELECT/.test(m.tagName)) return; if ((e.key === "v" || e.key === "V") && !e.ctrlKey && !e.metaKey && !e.altKey) styr.current.vater?.(); };
    window.addEventListener("keydown", vaterTast);
    let modell: THREE.Object3D | null = null; let maks = 1; let samlet: SamletVisning | null = null; let forbereder = false;
    // Store IFC-modeller: bare delene i nærheten av strålen prøves (se SamletVisning.treff)
    const treffAlle = (rc: THREE.Raycaster, rot: THREE.Object3D) => (samlet && rot === modell ? samlet.treff(rc, rot) : rc.intersectObject(rot, true));
    // Etter alt brukeren gjør (klikk, taster, glidebrytere) kan noe ha endret seg: da sjekkes delene i hvert bilde en kort stund
    const kanHaEndret = () => samlet?.endret();
    for (const h of ["pointerup", "keyup", "input", "change"]) window.addEventListener(h, kanHaEndret, true);

    // ---------- Måling ----------
    const maling: Maling[] = [];
    let forste: { p: THREE.Vector3; el: HTMLDivElement } | null = null;
    let peker: Treff | null = null;
    const avstandTekst = (d: number) => enhet.tilMm === 1000 ? `${fmt(d * 1000, 0)} mm` : enhet.tilMm === 1 ? `${fmt(d, 1)} mm` : `${fmt(d, 3)} enheter`;
    const lagRing = (farge: string, storrelse = 10) => {
      const d = document.createElement("div");
      Object.assign(d.style, { position: "absolute", width: `${storrelse}px`, height: `${storrelse}px`, border: `2px solid ${farge}`, borderRadius: "50%", transform: "translate(-50%, -50%)", pointerEvents: "none", boxSizing: "border-box", boxShadow: "0 0 0 1px rgba(0,0,0,0.6)" });
      el.appendChild(d); return d;
    };
    const hover = lagRing("#ffffff", 16); hover.style.display = "none";
    const tilSkjerm = (v: THREE.Vector3) => { const p = v.clone().project(kamera); return { x: (p.x + 1) / 2 * el.clientWidth, y: (1 - p.y) / 2 * el.clientHeight, foran: p.z < 1 }; };
    const plasser = (d: HTMLDivElement, v: THREE.Vector3) => { const s = tilSkjerm(v); d.style.display = s.foran ? "" : "none"; d.style.left = `${s.x}px`; d.style.top = `${s.y}px`; };
    const ray = new THREE.Raycaster(); ray.layers.enableAll(); const ned = { x: 0, y: 0 }; // delene ligger på et eget lag (se samletVisning)

    // Finner punktet under pekeren: hjørne (grønn) foran kant (gul) foran flate (hvit)
    const finnPunkt = (e: PointerEvent): Treff | null => {
      if (!modell) return null;
      const r = renderer.domElement.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      ray.setFromCamera(new THREE.Vector2(px / r.width * 2 - 1, -(py / r.height) * 2 + 1), kamera);
      const treff = treffAlle(ray, modell).find((t) => t.object.visible); if (!treff) return null;
      const mesh = treff.object as THREE.Mesh;
      if (!treff.face || !mesh.geometry) return { p: treff.point.clone(), type: "flate" };
      mesh.updateMatrixWorld(true);
      const pos = (mesh.geometry as THREE.BufferGeometry).getAttribute("position");
      const vs = [treff.face.a, treff.face.b, treff.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
      let best: THREE.Vector3 | null = null; let bestD = HJORNE_PX;
      for (const v of vs) { const s = tilSkjerm(v); const d = Math.hypot(s.x - px, s.y - py); if (d < bestD) { bestD = d; best = v; } }
      if (best) return { p: best.clone(), type: "hjorne" };
      let kant: THREE.Vector3 | null = null; let kantD = KANT_PX;
      for (let i = 0; i < 3; i++) {
        const q = new THREE.Line3(vs[i], vs[(i + 1) % 3]).closestPointToPoint(treff.point, true, new THREE.Vector3());
        const s = tilSkjerm(q); const d = Math.hypot(s.x - px, s.y - py); if (d < kantD) { kantD = d; kant = q; }
      }
      if (kant) return { p: kant, type: "kant" };
      return { p: treff.point.clone(), type: "flate" };
    };
    const onMove = (e: PointerEvent) => {
      if (!maleModus.current) { hover.style.display = "none"; return; }
      peker = finnPunkt(e);
      if (!peker) { hover.style.display = "none"; return; }
      hover.style.borderColor = FARGE[peker.type]; plasser(hover, peker.p);
    };
    const onDown = (e: PointerEvent) => { ned.x = e.clientX; ned.y = e.clientY; };
    let flytt: { m: Maling; ende: "a" | "b" } | null = null;
    const flyttNed = (e: PointerEvent) => {
      if (!maleModus.current || e.button !== 0 || e.target !== renderer.domElement) return;
      const r0 = renderer.domElement.getBoundingClientRect(); const px = e.clientX - r0.left, py = e.clientY - r0.top;
      let best: { m: Maling; ende: "a" | "b" } | null = null; let bestD = e.pointerType === "mouse" ? 12 : 26;
      for (const m of maling) for (const ende of ["a", "b"] as const) { const s = tilSkjerm(m[ende]); const d = Math.hypot(s.x - px, s.y - py); if (s.foran && d < bestD) { bestD = d; best = { m, ende }; } }
      if (!best) return;
      e.stopPropagation(); e.preventDefault(); flytt = best;
    };
    const flyttFlytt = (e: PointerEvent) => {
      if (!flytt) return; e.stopPropagation(); e.preventDefault();
      const t = finnPunkt(e); if (!t) return;
      const m = flytt.m; m[flytt.ende] = t.p.clone();
      m.linje.geometry.setFromPoints([m.a, m.b]); m.linje.geometry.computeBoundingSphere();
      m.etikett.textContent = avstandTekst(m.a.distanceTo(m.b));
      hover.style.borderColor = FARGE[t.type]; plasser(hover, t.p);
    };
    const flyttOpp = (e: PointerEvent) => { if (!flytt) return; e.stopPropagation(); flytt = null; hover.style.display = "none"; };
    el.addEventListener("pointerdown", flyttNed, true); el.addEventListener("pointermove", flyttFlytt, true); el.addEventListener("pointerup", flyttOpp, true); el.addEventListener("pointercancel", flyttOpp, true);
    // ---------- Elektro: symboler på flatene, kabelruter, plassering ----------
    const elGruppe = new THREE.Group(); elGruppe.name = "elektro"; const elTekstur = new Map<string, THREE.Texture>(); const elStr = 0.32 * (enhet.tilMm ? 1000 / enhet.tilMm : 1);
    const elTex = (svgTekst: string) => { let t = elTekstur.get(svgTekst); if (!t) { t = new THREE.TextureLoader().load("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgTekst)); t.colorSpace = THREE.SRGBColorSpace; elTekstur.set(svgTekst, t); } return t; };
    styr.current.tegnEl = () => { const lag = elRef.current; for (const c of [...elGruppe.children]) { elGruppe.remove(c); const m = c as THREE.Mesh; m.geometry?.dispose(); const mm = m.material as THREE.Material | undefined; if (mm && !(mm as THREE.MeshBasicMaterial).map) mm.dispose(); }
      if (!modell || !lag) { elGruppe.removeFromParent(); return; } if (elGruppe.parent !== modell) modell.add(elGruppe);
      for (const p of lag.punkter) { const n = new THREE.Vector3(p.nx, p.ny, p.nz).normalize(); const me = new THREE.Mesh(new THREE.PlaneGeometry(elStr, elStr), new THREE.MeshBasicMaterial({ map: elTex(p.ikon), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
        me.position.set(p.x, p.y, p.z).addScaledVector(n, elStr * 0.06); me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); if (p.valgt) me.scale.setScalar(1.45); me.renderOrder = 5; me.userData.elId = p.id; elGruppe.add(me); }
      for (const l of lag.linjer) { const g = new THREE.BufferGeometry().setFromPoints(l.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))); const ln = new THREE.Line(g, new THREE.LineDashedMaterial({ color: new THREE.Color(l.farge), dashSize: elStr * 0.5, gapSize: elStr * 0.3 })); ln.computeLineDistances(); ln.userData.elLinje = true; elGruppe.add(ln); } };
    const elKlikk = (e: PointerEvent): boolean => { const lag = elRef.current; if (!lag || !modell) return false; const r0 = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r0.left) / r0.width) * 2 - 1, -((e.clientY - r0.top) / r0.height) * 2 + 1), kamera);
      const synlig = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
      const alle = treffAlle(ray, modell).filter((t) => synlig(t.object) && !t.object.userData.elLinje); const t0 = alle[0];
      if (t0?.object.userData.elId) { lag.onVelg(t0.object.userData.elId); return true; }
      if (!lag.plasser) { lag.onVelg(null); return false; } const t = alle.find((x) => !x.object.userData.elId); if (!t?.face) return true;
      const nW = t.face.normal.clone().transformDirection(t.object.matrixWorld); if (nW.dot(ray.ray.direction) > 0) nW.negate(); // mot den som ser
      const pL = modell.worldToLocal(t.point.clone()); const nL = modell.worldToLocal(t.point.clone().add(nW)).sub(pL).normalize();
      const fra = t.point.clone().addScaledVector(nW, 0.05).add(new THREE.Vector3(0, 0.05, 0)); ray.set(fra, new THREE.Vector3(0, -1, 0)); ray.far = 100;
      const gulvT = treffAlle(ray, modell).find((x) => synlig(x.object) && !x.object.userData.elId && !x.object.userData.elLinje && x.face && x.face.normal.clone().transformDirection(x.object.matrixWorld).y > 0.7); ray.far = Infinity;
      const gulv = gulvT ? modell.worldToLocal(gulvT.point.clone()).y : pL.y;
      lag.onPlasser({ x: pL.x, y: pL.y, z: pL.z, nx: nL.x, ny: nL.y, nz: nL.z, gulv }); return true; };
    const onUp = (e: PointerEvent) => {
      if (!modell) return;
      if (e.button === 0 && !maleModus.current && Math.hypot(e.clientX - ned.x, e.clientY - ned.y) <= 4 && elRef.current && elKlikk(e)) return; // elektro: velg eller plasser
      if (e.button === 2) { if (Math.hypot(e.clientX - ned.x, e.clientY - ned.y) > 4 || maleModus.current) return; velg(e).then(() => hoyreRef.current(e.clientX, e.clientY, valgtEid.current)); return; }
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - ned.x, e.clientY - ned.y) > 4) return; // dra = vri, ikke klikk
      if (!maleModus.current) { velg(e); return; }
      const t = finnPunkt(e); if (!t) return;
      if (!forste) { forste = { p: t.p, el: lagRing("#ff3b30") }; return; }
      const a = forste.p, b = t.p;
      const linje = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0xff3b30, depthTest: false }));
      linje.renderOrder = 999; scene.add(linje);
      const etikett = document.createElement("div"); etikett.textContent = avstandTekst(a.distanceTo(b));
      Object.assign(etikett.style, { position: "absolute", background: "rgba(255,59,48,0.95)", color: "#fff", fontSize: "12px", fontWeight: "700", padding: "2px 6px", borderRadius: "4px", pointerEvents: "none", transform: "translate(-50%, -140%)", whiteSpace: "nowrap" });
      el.appendChild(etikett);
      maling.push({ a, b, linje, etikett, pa: forste.el, pb: lagRing("#ff3b30") }); forste = null; setAntall(maling.length);
    };
    // ---------- Velg del og vis egenskaper (IFC) ----------
    const ifc: { v: IfcKilde | null; alle: IfcKilde[] } = { v: null, alle: [] };
    let valgt: { mesh: THREE.Mesh; mat: THREE.Material | THREE.Material[] } | null = null;
    const merket = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x1d4ed8, emissiveIntensity: 0.5, side: THREE.DoubleSide });
    const fjernValg = () => { if (valgt) { valgt.mesh.material = valgt.mat; valgt = null; } setEgenskaper(null); };
    // Markering fra tabellene (mengder / dør- og vindusskjema): flere deler blå, og kameraet flyttes til dem
    const markerte = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    const rod = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.5, side: THREE.DoubleSide });
    const bla = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x1d4ed8, emissiveIntensity: 0.5, side: THREE.DoubleSide });
    const spokelse = new THREE.MeshStandardMaterial({ color: 0x9ca3af, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
    const visKollisjon = (a: number[], b: number[]) => {
      for (const [m, mat] of markerte) m.material = mat; markerte.clear();
      if (!modell || (!a.length && !b.length)) return;
      const sa = new Set(a), sb = new Set(b); const b3 = new THREE.Box3();
      modell.traverse((c) => { const me = c as THREE.Mesh; if (!me.isMesh || valgt?.mesh === me) return; const e = me.userData.expressID; markerte.set(me, me.material);
        if (sa.has(e)) { me.material = rod; b3.expandByObject(me); } else if (sb.has(e)) { me.material = bla; b3.expandByObject(me); } else me.material = spokelse; });
      if (!b3.isEmpty()) { const midt = b3.getCenter(new THREE.Vector3()); const r = Math.max(b3.getSize(new THREE.Vector3()).length(), 1.5); const ret = kamera.position.clone().sub(kontroll.target).normalize();
        kontroll.target.copy(midt); kamera.position.copy(midt).addScaledVector(ret, r * 1.6); kontroll.update(); las = null; }
    };
    // Gjennomsyn: alt annet blir nesten gjennomsiktig (uten kantlinjer), så delene synes også når de ligger inne i bygget
    const gjennomMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
    const gjemteKanter = new Set<THREE.Object3D>();
    const merkFlere = (eids: number[], fly = false, gjennom = false) => {
      for (const [m, mat] of markerte) m.material = mat; markerte.clear(); for (const k of gjemteKanter) k.visible = kanterRef.current; gjemteKanter.clear();
      if (!modell || !eids.length) return;
      const s = new Set(eids.flatMap((x) => [x, ...(delerRef.current?.get(x)?.barn ?? [])])); const b3 = new THREE.Box3(); let n = 0;
      modell.traverse((c) => { const me = c as THREE.Mesh; if (!me.isMesh || valgt?.mesh === me) return;
        if (s.has(me.userData.expressID)) { markerte.set(me, me.material); me.material = merket; if (me.visible) { b3.expandByObject(me); n++; } }
        else if (gjennom) { markerte.set(me, me.material); me.material = gjennomMat; for (const k of me.children) if (k.userData.kant && k.visible) { k.visible = false; gjemteKanter.add(k); } } });
      if (fly && n) {
        const midt = b3.getCenter(new THREE.Vector3()); const r = Math.max(b3.getSize(new THREE.Vector3()).length(), maks * 0.04);
        const ret = kamera.position.clone().sub(kontroll.target).normalize();
        kontroll.target.copy(midt); kamera.position.copy(midt).addScaledVector(ret, r * 1.5); kontroll.update(); las = null;
      }
    };
    const velg = async (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), kamera);
      const treff = treffAlle(ray, modell!).find((t) => t.object.visible && (!snittPlan || snittPlan.distanceToPoint(t.point) >= 0));
      merkFlere([]); fjernValg();
      if (!treff) { onValgtRef.current?.(null); return; }
      const mesh = treff.object as THREE.Mesh; valgt = { mesh, mat: mesh.material }; mesh.material = merket;
      const eid = mesh.userData.expressID; valgtEid.current = eid ?? null; onValgtRef.current?.(eid ?? null);
      const kk = ifc.alle.find((x) => x.nr === mesh.userData.modell);
      if (!kk || eid == null) { setEgenskaper({ tittel: "Del av modellen", type: "", grupper: [{ navn: "Info", rader: [["Egenskaper", "Bare IFC-filer har egenskaper"]] }] }); return; }
      setEgenskaper({ tittel: "Leser egenskaper …", type: "", grupper: [] });
      const eg = await lesEgenskaper(kk, mesh.userData.eid).catch(() => ({ tittel: `#${eid}`, type: "", grupper: [] } as Egenskaper));
      if (ifc.alle.length > 1 && eg.grupper[0]) eg.grupper[0].rader.unshift(["Modell", kk.navn]);
      { const mg = malGruppe(delerRef.current?.get(eid)?.stk); if (mg) eg.grupper.splice(1, 0, mg); }
      setEgenskaper(eg);
    };
    styr.current.fjernValg = fjernValg; (styr.current as any).merk = merkFlere;

    // ---------- Snitt (klippeplan) og explode ----------
    renderer.localClippingEnabled = true;
    let snittPlan: THREE.Plane | null = null;
    const settKlipp = () => modell?.traverse((c) => { const m = (c as THREE.Mesh).material as any; if (m) (Array.isArray(m) ? m : [m]).forEach((x: any) => { x.clippingPlanes = snittPlan ? [snittPlan] : null; x.needsUpdate = true; }); });
    merket.clippingPlanes = null;
    styr.current.snitt = (akse, andel, snu) => {
      if (!modell || !akse) { snittPlan = null; merket.clippingPlanes = null; settKlipp(); return; }
      const b = new THREE.Box3().setFromObject(modell); const i = { x: 0, y: 1, z: 2 }[akse];
      const min = b.min.getComponent(i), max = b.max.getComponent(i), pos = min + (max - min) * (andel / 100);
      const n = new THREE.Vector3(); n.setComponent(i, snu ? 1 : -1);
      snittPlan = new THREE.Plane(n, snu ? -pos : pos); merket.clippingPlanes = [snittPlan]; settKlipp();
    };
    let deler: { mesh: THREE.Object3D; base: THREE.Vector3; retning: THREE.Vector3 }[] = [];
    const forberedExplode = () => {
      if (!modell) return; deler = [];
      const midt = new THREE.Box3().setFromObject(modell).getCenter(new THREE.Vector3()); modell.worldToLocal(midt);
      modell.traverse((c) => { if ((c as THREE.Mesh).isMesh && c !== modell) { const bc = new THREE.Box3().setFromObject(c).getCenter(new THREE.Vector3()); modell!.worldToLocal(bc); deler.push({ mesh: c, base: c.position.clone(), retning: bc.sub(midt) }); } });
    };
    styr.current.explode = (f) => { samlet?.endret(); if (!deler.length) forberedExplode(); for (const d of deler) d.mesh.position.copy(d.base).addScaledVector(d.retning, f); };
    styr.current.styring = (på) => { kontroll.enabled = på; };
    styr.current.bilde = () => renderer.domElement;
    styr.current.pan = (på) => { kontroll.mouseButtons.LEFT = på ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE; renderer.domElement.style.cursor = på ? "grab" : ""; };

    const fjernMaling = (m: Maling) => { scene.remove(m.linje); m.linje.geometry.dispose(); (m.linje.material as THREE.Material).dispose(); m.etikett.remove(); m.pa.remove(); m.pb.remove(); };
    // Ingen glidning: når en knapp slippes, står modellen stille der den er (låst i 0,5 s, oppheves ved nytt trykk eller zoom)
    let las: { pos: THREE.Vector3; mal: THREE.Vector3; til: number } | null = null;
    let fraLerret = false; // bare når trykket startet i selve 3D-bildet (ikke knapper som Home)
    const lasNa = () => { if (!fraLerret) return; fraLerret = false; las = { pos: kamera.position.clone(), mal: kontroll.target.clone(), til: performance.now() + 500 }; };
    const losne = (e?: Event) => { las = null; if (e?.type === "pointerdown") fraLerret = true; };
    window.addEventListener("pointerup", lasNa); window.addEventListener("pointercancel", lasNa);
    renderer.domElement.addEventListener("pointerdown", losne); renderer.domElement.addEventListener("wheel", losne, { passive: true });
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("contextmenu", (ev) => ev.preventDefault()); // høyreklikk åpner vår egen meny
    renderer.domElement.addEventListener("pointerleave", () => { hover.style.display = "none"; });
    styr.current.lengder = () => maling.map((m) => m.a.distanceTo(m.b) * (enhet.tilMm === 1000 ? 1 : (enhet.tilMm ?? 1000) / 1000)); // målene i meter
    styr.current.angre = () => { if (forste) { forste.el.remove(); forste = null; return; } const m = maling.pop(); if (m) { fjernMaling(m); setAntall(maling.length); } };
    styr.current.fjernAlle = () => { if (forste) { forste.el.remove(); forste = null; } while (maling.length) fjernMaling(maling.pop()!); setAntall(0); };
    styr.current.modus = (på) => { renderer.domElement.style.cursor = på ? "crosshair" : ""; if (!på) { hover.style.display = "none"; if (forste) { forste.el.remove(); forste = null; } } };

    // ---------- Gå rundt (🚶): øyehøyde 1,7 m, følger gulv og trapper (et trinn om gangen), stopper mot vegger – dører og rom kan gås gjennom ----------
    const m1 = enhet.tilMm ? 1000 / enhet.tilMm : 1; const oye = 1.7 * m1, trinn = 0.45 * m1, radius = 0.3 * m1; const NED = new THREE.Vector3(0, -1, 0);
    const gaa = { paa: false, yaw: 0, pitch: 0, taster: new Set<string>(), sist: 0, dra: null as null | { x: number; y: number } };
    const rcG = new THREE.Raycaster(); rcG.layers.enableAll(); const synligKj = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    const hindrer = (o: THREE.Object3D) => { const me = o as THREE.Mesh; return !!me.isMesh && synligKj(me) && me.userData.gruppe !== "Dører" && me.userData.gruppe !== "Rom (soner)"; };
    const treffG = (fra: THREE.Vector3, ret: THREE.Vector3, langt: number) => { if (!modell) return null; rcG.set(fra, ret); rcG.far = langt; return treffAlle(rcG, modell).find((h) => hindrer(h.object)) ?? null; };
    const gulvUnder = (x: number, fraY: number, z: number) => { const h = treffG(new THREE.Vector3(x, fraY, z), NED, 200 * m1); return h ? h.point.y : 0; }; // uten gulv: bakken (rutenettet)
    const fremover = () => new THREE.Vector3(-Math.sin(gaa.yaw), 0, -Math.cos(gaa.yaw));
    styr.current.gaa = (på) => { if (!modell) return; gaa.paa = på; gaa.taster.clear(); gaa.dra = null; las = null;
      if (på) { kontroll.enabled = false; const b = new THREE.Box3().setFromObject(modell); const c = b.getCenter(new THREE.Vector3());
        const p = new THREE.Vector3(c.x, 0, b.max.z - 2 * m1); p.y = gulvUnder(p.x, b.max.y + m1, p.z) + oye; // i forkant av tomta, på terrenget
        gaa.yaw = Math.atan2(-(c.x - p.x), -(c.z - p.z)); gaa.pitch = 0; kamera.position.copy(p); kamera.up.set(0, 1, 0); kamera.fov = 65; kamera.updateProjectionMatrix(); gaa.sist = performance.now(); }
      else { kamera.fov = 45; kamera.updateProjectionMatrix(); kamera.up.set(0, 1, 0); kontroll.target.copy(kamera.position).addScaledVector(fremover(), 5 * m1); kontroll.enabled = true; kontroll.update(); } };
    const gaaSteg = () => { const naa = performance.now(); const dt = Math.min(0.1, (naa - gaa.sist) / 1000); gaa.sist = naa; const t = gaa.taster; const p = kamera.position;
      if (t.has("ArrowLeft") || t.has("a")) gaa.yaw += 1.8 * dt; if (t.has("ArrowRight") || t.has("d")) gaa.yaw -= 1.8 * dt;
      if (t.has("PageUp")) gaa.pitch = Math.min(1.2, gaa.pitch + dt); if (t.has("PageDown")) gaa.pitch = Math.max(-1.2, gaa.pitch - dt);
      const r0 = (t.has("ArrowUp") || t.has("w") ? 1 : 0) - (t.has("ArrowDown") || t.has("s") ? 1 : 0);
      if (r0) { const ret = fremover().multiplyScalar(r0); const d = (t.has("Shift") ? 4 : 1.6) * m1 * dt;
        const kne = new THREE.Vector3(p.x, p.y - oye + trinn + 0.05 * m1, p.z), bryst = new THREE.Vector3(p.x, p.y - 0.3 * m1, p.z);
        if (!treffG(kne, ret, d + radius) && !treffG(bryst, ret, d + radius)) p.addScaledVector(ret, d); }
      const opp = t.has("e") || t.has(" "), ned = t.has("q") || t.has("c"); // E/mellomrom = opp, Q/C = ned – gjennom dekker og tak; slipp for å lande på gulvet under
      if (opp || ned) p.y += (opp ? 1 : -1) * 2.5 * m1 * dt;
      else { const maal = gulvUnder(p.x, p.y - oye + trinn, p.z) + oye; p.y += (maal - p.y) * Math.min(1, dt * 10); } // opp et trinn, ned så langt det går
      kamera.lookAt(p.clone().add(new THREE.Vector3(-Math.sin(gaa.yaw) * Math.cos(gaa.pitch), Math.sin(gaa.pitch), -Math.cos(gaa.yaw) * Math.cos(gaa.pitch)))); };
    const GAA_TAST = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d", "e", "q", "c", " ", "Shift", "PageUp", "PageDown"];
    const tastNedG = (e: KeyboardEvent) => { if (!gaa.paa) return; const m = e.target as HTMLElement | null; if (m && /INPUT|TEXTAREA|SELECT/.test(m.tagName)) return;
      if (e.key === "Escape") { styr.current.gaa?.(false); gaaAv.current(); return; } const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (GAA_TAST.includes(k)) { e.preventDefault(); gaa.taster.add(k); } };
    const tastOppG = (e: KeyboardEvent) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; gaa.taster.delete(k); if (k === "Shift") gaa.taster.delete("Shift"); };
    const seNed = (e: PointerEvent) => { if (gaa.paa && e.button === 0) gaa.dra = { x: e.clientX, y: e.clientY }; };
    const seFlytt = (e: PointerEvent) => { if (!gaa.paa || !gaa.dra || !(e.buttons & 1)) return; gaa.yaw -= (e.clientX - gaa.dra.x) * 0.004; gaa.pitch = Math.max(-1.2, Math.min(1.2, gaa.pitch - (e.clientY - gaa.dra.y) * 0.004)); gaa.dra = { x: e.clientX, y: e.clientY }; };
    const seOpp = () => { gaa.dra = null; };
    const hoppTil = (e: MouseEvent) => { if (!gaa.paa || !modell) return; const rr = renderer.domElement.getBoundingClientRect(); rcG.setFromCamera(new THREE.Vector2(((e.clientX - rr.left) / rr.width) * 2 - 1, -((e.clientY - rr.top) / rr.height) * 2 + 1), kamera); rcG.far = Infinity;
      const h = treffAlle(rcG, modell).find((x) => hindrer(x.object)); if (!h?.face) return; const nn = h.face.normal.clone().transformDirection(h.object.matrixWorld); if (nn.y < 0.7) return; kamera.position.set(h.point.x, h.point.y + oye, h.point.z); };
    window.addEventListener("keydown", tastNedG); window.addEventListener("keyup", tastOppG); const tomG = () => gaa.taster.clear(); window.addEventListener("blur", tomG);
    renderer.domElement.addEventListener("pointerdown", seNed); window.addEventListener("pointermove", seFlytt); window.addEventListener("pointerup", seOpp); renderer.domElement.addEventListener("dblclick", hoppTil);
    const kameraFor = new THREE.Matrix4(); const kameraProjFor = new THREE.Matrix4();
    const tegn = () => {
      if (stopp) return; if (gaa.paa) gaaSteg(); else kontroll.update();
      if (!gaa.paa && las && performance.now() < las.til) { kamera.position.copy(las.pos); kontroll.target.copy(las.mal); kamera.lookAt(las.mal); } else las = null;
      kamera.updateMatrixWorld(); const beveger = !kamera.matrixWorld.equals(kameraFor) || !kamera.projectionMatrix.equals(kameraProjFor); kameraFor.copy(kamera.matrixWorld); kameraProjFor.copy(kamera.projectionMatrix);
      samlet?.oppdater(10, beveger); if (!forbereder) renderer.render(scene, kamera);
      for (const m of maling) { plasser(m.etikett, m.a.clone().add(m.b).multiplyScalar(0.5)); plasser(m.pa, m.a); plasser(m.pb, m.b); }
      if (forste) plasser(forste.el, forste.p);
      if (peker && hover.style.display !== "none") plasser(hover, peker.p);
      raf = requestAnimationFrame(tegn);
    };
    const ro = new ResizeObserver(() => { kamera.aspect = el.clientWidth / Math.max(1, el.clientHeight); kamera.updateProjectionMatrix(); renderer.setSize(el.clientWidth, el.clientHeight); kontroll.handleResize(); });
    ro.observe(el);
    (async () => {
      try {
        const liste = kilderRef.current; const ifcListe = liste.filter((k) => k.navn.toLowerCase().endsWith(".ifc"));
        const hent = async (k: Kilde3D, i: number): Promise<ArrayBuffer> => {
          setStatus(liste.length > 1 ? `Henter ${k.navn} (${i + 1} av ${liste.length}) …` : "Laster modellen…");
          if (k.fil) return k.fil.arrayBuffer();
          // IFC: en modell som er åpnet før, ligger i nettleseren og brukes når serveren svarer at den er uendret (304)
          const ifcFil = k.navn.toLowerCase().endsWith(".ifc"); const nokkel = `${hentInnloggetId()}|${k.url}`;
          const lagret = ifcFil ? await hentLagret(nokkel) : null;
          const hode: Record<string, string> = { Authorization: `Bearer ${hentToken()}` };
          let r: Response;
          try { r = await fetch(k.url!, { headers: lagret ? { ...hode, "If-None-Match": lagret.etag } : hode }); }
          catch (e) { if (!lagret) throw e; r = await fetch(k.url!, { headers: hode }); }
          if (r.status === 304 && lagret) return lagret.data;
          if (!r.ok) throw new Error(`Kunne ikke hente ${k.navn} (${r.status})`);
          const data = await lesMedFremdrift(r, (mb) => setStatus(`${liste.length > 1 ? `Henter ${k.navn} (${i + 1} av ${liste.length})` : "Laster modellen"} … ${mb} MB`));
          const etag = r.headers.get("ETag"); if (ifcFil && etag) void lagre(nokkel, etag, data);
          return data;
        };
        let obj: THREE.Object3D;
        if (ifcListe.length && (ifcListe.length > 1 || liste.length === 1)) {
          // IFC: én eller flere fagmodeller i samme koordinatsystem
          const samlet = new THREE.Group(); let forste: THREE.Matrix4 | null = null;
          for (let i = 0; i < ifcListe.length; i++) {
            const data = await hent(ifcListe[i], i); if (stopp) return;
            setStatus(ifcListe.length > 1 ? `Leser ${ifcListe[i].navn} (${i + 1} av ${ifcListe.length}) …` : "Leser IFC-modellen…");
            const tekst = ifcListe.length > 1 ? `Leser ${ifcListe[i].navn} (${i + 1} av ${ifcListe.length})` : "Leser IFC-modellen";
            const x = await lastIfc(data, i, ifcListe[i].navn, forste, (a) => setStatus(`${tekst} … ${Math.round(a * 100)} %`)); if (stopp) { try { x.kilde.api.CloseModel(x.kilde.id); } catch { /* ok */ } return; }
            if (i === 0) forste = x.kilde.matrise ?? null; ifc.alle.push(x.kilde); samlet.add(x.gruppe);
          }
          ifc.v = ifc.alle[0] ?? null; obj = ifcListe.length === 1 ? samlet.children[0] : samlet; setModellNavn(ifcListe.map((k) => k.navn));
        } else {
          const k = liste[0]; const data = await hent(k, 0); const n = k.navn.toLowerCase();
          const mat = new THREE.MeshStandardMaterial({ color: 0xb8c4d6, metalness: 0.1, roughness: 0.6 });
          if (n.endsWith(".stl")) { const g = new STLLoader().parse(data); g.computeVertexNormals(); obj = new THREE.Mesh(g, mat); obj.rotation.x = -Math.PI / 2; }
          else if (n.endsWith(".obj")) { obj = new OBJLoader().parse(new TextDecoder().decode(data)); obj.traverse((c) => { if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).material = mat; }); }
          else if (n.endsWith(".3mf")) { obj = new ThreeMFLoader().parse(data); obj.rotation.x = -Math.PI / 2; }
          else { const gltf = await new GLTFLoader().parseAsync(data, ""); obj = gltf.scene; }
        }
        if (stopp) return;
        scene.add(obj);
        const boks3 = new THREE.Box3().setFromObject(obj);
        const str = boks3.getSize(new THREE.Vector3()); const midt = boks3.getCenter(new THREE.Vector3());
        obj.position.sub(midt); obj.position.y += str.y / 2; // midtstilt og står på rutenettet
        obj.updateMatrixWorld(true); modell = obj;
        const lagSynlig = (c: THREE.Object3D) => (c.userData.lag ? visLagRef.current : c.userData.harLag ? !visLagRef.current : true); let sisteFilter: any[] | null = null;
        styr.current.filtrer = (typer: Set<string>, etasjer: Set<number> | null, skjult: Set<number>, under?: Set<string>, iso?: Set<number> | null, skjulM?: Set<number>, skjulF?: Set<string>) => { sisteFilter = [typer, etasjer, skjult, under, iso, skjulM, skjulF]; samlet?.endret(); modell?.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.visible = lagSynlig(c) && !typer.has(c.userData.gruppe) && !under?.has(`${c.userData.gruppe}|${c.userData.type}`) && (!etasjer || etasjer.has(c.userData.etasje)) && !skjult.has(c.userData.expressID) && (!iso || iso.has(c.userData.expressID)) && !skjulM?.has(c.userData.modell) && !skjulF?.has(c.userData.fag); }); };
        if (ifc.v?.etasjer) { const fler = ifc.alle.length > 1; const kort = (n: string) => n.replace(/\.ifc$/i, "").slice(0, 24);
          const etasjer = ifc.alle.flatMap((k) => (k.etasjer ?? []).map((e) => (fler ? { ...e, navn: `${e.navn} · ${kort(k.navn)}` } : e))); const typer = lagTyper(obj);
          setIfcInfo({ etasjer, typer, fag: lagFag(obj) }); onEtasjer?.(etasjer);
          // Rom (soner) er skjult fra start
          setSkjulUnder(new Set(typer.filter((g) => g.navn === "Rom (soner)").flatMap((g) => g.typer.map((t) => `${g.navn}|${t.navn}`)))); }
        maks = Math.max(str.x, str.y, str.z) || 1;
        if (ifc.v) {
          const deler = new Map<number, IfcDel>(); const meshes = new Map<number, THREE.Mesh[]>(); const klynger = new Map<number, Map<string, number>>();
          obj.traverse((c) => { const me = c as THREE.Mesh; const e = me.userData?.expressID; if (!me.isMesh || e == null) return; if (!deler.has(e)) deler.set(e, { gruppe: me.userData.gruppe, type: me.userData.type, etasje: me.userData.etasje ?? null, modell: me.userData.modell ?? 0 }); { const d = deler.get(e)!; const vm = Math.abs(geoVolum(me)); d.vol = (d.vol ?? 0) + vm; const mal = geoMal(me); if (mal) (d.stk ??= []).push({ ...mal, v: vm }); } if (me.userData.forelder != null) { const K = klynger.get(e) ?? new Map<string, number>(); geoKlynger(me, K); klynger.set(e, K); } if (me.userData.forelder != null) { const f = me.userData.forelder as number; const d = deler.get(e)!; d.forelder = f; if (!deler.has(f)) deler.set(f, { gruppe: me.userData.gruppe, type: me.userData.type, etasje: me.userData.etasje ?? null, modell: me.userData.modell ?? 0, vol: 0, barn: [] }); const fd = deler.get(f)!; fd.barn ??= []; if (!fd.barn.includes(e)) fd.barn.push(e); fd.vol = (fd.vol ?? 0) + Math.abs(geoVolum(me)); } meshes.set(e, [...(meshes.get(e) ?? []), me]); });
          for (const [e, K] of klynger) { const l = [...K.values()]; const mx = Math.max(0, ...l); const d = deler.get(e); if (d && mx > 0) d.flate = l.filter((x) => x >= 0.2 * mx).reduce((a, x) => a + x, 0) / 2; }
          delerRef.current = deler;
          onIfcRef.current?.({ modeller: ifc.alle.map((k) => ({ nr: k.nr, navn: k.navn, api: k.api, id: k.id })), etasjer: ifc.alle.flatMap((k) => k.etasjer ?? []), deler, merk: merkFlere, isoler: (e) => setIsolert(e ? new Set(e.flatMap((x) => [x, ...(deler.get(x)?.barn ?? [])])) : null),
            kollisjon: visKollisjon, meshes: () => { obj.updateMatrixWorld(true); return meshes; } });
        }
        const grid = new THREE.GridHelper(maks * 2, 20, 0x666677, 0x3a3a44); scene.add(grid); styr.current.rutenett = grid; settBakgrunn(lysRef.current);
        kamera.near = maks / 1000; kamera.far = maks * 100; kamera.updateProjectionMatrix();
        const start = () => { kamera.up.set(0, 1, 0); kamera.position.set(maks * 1.2, maks * 0.9, maks * 1.4); kontroll.target.set(0, str.y / 2, 0); kontroll.update(); };
        start(); styr.current.reset = start;
        // Sola plasseres etter modellens størrelse; skygger (valgfritt) faller på et usynlig gulv
        const r0 = maks * 1.5; sol.position.set(r0 * 0.35, r0, r0 * 0.25); sol.target.position.set(0, 0, 0);
        const sk = sol.shadow.camera as THREE.OrthographicCamera; sk.left = -maks; sk.right = maks; sk.top = maks; sk.bottom = -maks; sk.near = 0.1; sk.far = r0 * 3; sk.updateProjectionMatrix();
        sol.shadow.mapSize.set(4096, 4096); sol.shadow.bias = -0.0003; sol.shadow.normalBias = maks * 0.0005; // skarpere skygger
        skyggeGulv = new THREE.Mesh(new THREE.PlaneGeometry(maks * 4, maks * 4), new THREE.ShadowMaterial({ opacity: 0.25 })); skyggeGulv.rotation.x = -Math.PI / 2; skyggeGulv.receiveShadow = true; skyggeGulv.visible = false; scene.add(skyggeGulv);
        let himmel: THREE.Texture | null = null; const terrengMat: THREE.Material[] = [];
        styr.current.realistisk = (på) => { obj.updateMatrixWorld(true);
          if (på && !himmel) { const cv = document.createElement("canvas"); cv.width = 2; cv.height = 256; const g2 = cv.getContext("2d")!; const gr = g2.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, "#9fb8d6"); gr.addColorStop(0.6, "#dfe6ef"); gr.addColorStop(1, "#eceff3"); g2.fillStyle = gr; g2.fillRect(0, 0, 2, 256); himmel = new THREE.CanvasTexture(cv); himmel.colorSpace = THREE.SRGBColorSpace; }
          scene.background = på ? himmel : null; renderer.toneMapping = på ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping; renderer.toneMappingExposure = på ? 1.05 : 1;
          if (på && !terrengMat.length) terrengMat.push(new THREE.MeshStandardMaterial({ map: tekstur("gress"), color: new THREE.Color().setRGB(0.42, 0.6, 0.29, THREE.SRGBColorSpace), roughness: 0.95, side: THREE.DoubleSide }),
            new THREE.MeshStandardMaterial({ map: tekstur("jord"), color: new THREE.Color().setRGB(0.42, 0.3, 0.2, THREE.SRGBColorSpace), roughness: 1, side: THREE.DoubleSide }));
          obj.traverse((c) => { const me = c as THREE.Mesh; if (!me.isMesh || me.userData.klasse !== "IFCSITE" || !me.userData.mat) return; if (på) { delTopp(me); boksUv(me); me.material = terrengMat; } else me.material = me.userData.mat; }); const mat = new Map<THREE.MeshStandardMaterial, { meshes: THREE.Mesh[]; navn: string[] }>();
          obj.traverse((c) => { const me = c as THREE.Mesh; const m = me.userData?.mat as THREE.MeshStandardMaterial | undefined; if (!me.isMesh || !m) return; const x = mat.get(m) ?? { meshes: [], navn: [] }; x.meshes.push(me); if (me.userData.matNavn) x.navn.push(me.userData.matNavn); mat.set(m, x); });
          for (const [m, x] of mat) { const u = m.userData; if (!u.org) u.org = { farge: m.color.clone(), map: m.map, rough: m.roughness, metal: m.metalness, transp: m.transparent, opac: m.opacity };
            if (!på) { m.color.copy(u.org.farge); m.map = u.org.map; m.roughness = u.org.rough; m.metalness = u.org.metal; m.transparent = u.org.transp; m.opacity = u.org.opac; m.needsUpdate = true; continue; }
            if (u.slag === undefined) u.slag = slagFor(String(u.stil ?? "")) ?? (u.org.opac < 0.9 && !x.meshes.every((me) => me.userData.gruppe === "Rom (soner)") ? "glass" : slagFor(x.navn.join(" "), true)); /* gjennomsiktig i fila = glass */ const sl = u.slag as Slag | null; if (!sl) continue; // glass bare fra overflatenavnet (vinduskarmer er også «glass» i materiallista)
            const t = tekstur(sl); if (t) for (const me of x.meshes) boksUv(me);
            m.map = t; if (sl === "gress") m.color.setRGB(0.42, 0.6, 0.29, THREE.SRGBColorSpace);
            m.roughness = sl === "glass" ? 0.05 : sl === "metall" ? 0.35 : 0.9; m.metalness = sl === "metall" ? 0.6 : sl === "glass" ? 0.1 : 0;
            if (sl === "glass") { m.transparent = true; m.opacity = 0.55; m.color.setRGB(0.16, 0.22, 0.28, THREE.SRGBColorSpace); m.metalness = 0.9; m.roughness = 0.05; } m.needsUpdate = true; }
          scene.traverse((c) => { const mm = (c as THREE.Mesh).material; if (mm) (Array.isArray(mm) ? mm : [mm]).forEach((x) => { x.needsUpdate = true; }); }); }; // ny fargegjengivelse
        styr.current.skygger = (på) => { sol.castShadow = på; skyggeGulv!.visible = på; obj.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = på; c.receiveShadow = på; } }); };
        // Lag i vegger og dekker: vis lagene (standard) eller hele vegger/dekker
        { let finnes = false; obj.traverse((c) => { if (c.userData.lag) finnes = true; }); setHarLag(finnes);
          if (finnes) obj.traverse((c) => { if ((c as THREE.Mesh).isMesh && (c.userData.lag || c.userData.harLag)) c.visible = lagSynlig(c); }); }
        styr.current.lag = (på) => { visLagRef.current = på; if (sisteFilter) (styr.current.filtrer as any)(...sisteFilter); else obj.traverse((c) => { if ((c as THREE.Mesh).isMesh && (c.userData.lag || c.userData.harLag)) c.visible = lagSynlig(c); }); };
        // Kantlinjer rundt delene (som i Dalux og Solibri): lages første gang de slås på, deretter bare av/på. Svært store modeller (over 3 mill. trekanter) får ikke kanter.
        const kantMat = new THREE.LineBasicMaterial({ color: 0x1f2328, transparent: true, opacity: 0.5 }); let kantListe: THREE.LineSegments[] | null = null;
        let trekanter = 0; obj.traverse((c) => { const g = (c as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; if ((c as THREE.Mesh).isMesh && g?.attributes?.position) trekanter += (g.index ? g.index.count : g.attributes.position.count) / 3; });
        styr.current.kanter = (på) => {
          if (på && !kantListe) { if (trekanter > 3_000_000) return false; kantListe = []; const ms: THREE.Mesh[] = []; obj.traverse((c) => { if ((c as THREE.Mesh).isMesh) ms.push(c as THREE.Mesh); });
            const kg = new Map<THREE.BufferGeometry, THREE.EdgesGeometry>();
            for (const me of ms) { const g0 = me.geometry as THREE.BufferGeometry; let e0 = kg.get(g0); if (!e0) { e0 = new THREE.EdgesGeometry(g0, 25); kg.set(g0, e0); } const l = new THREE.LineSegments(e0, kantMat); l.raycast = () => {}; l.userData.kant = true; me.add(l); kantListe.push(l); }
            settKlipp(); }
          kantListe?.forEach((l) => { l.visible = på; }); return true; };
        if (kanterRef.current && !styr.current.kanter(true)) { kanterRef.current = false; setKanter(false); }
        // Origo: filens (0,0,0) med akser (rød X, grønn Y opp, blå Z)
        const o = new THREE.Vector3(...((ifc.v?.origo ?? [0, 0, 0]) as [number, number, number])); obj.localToWorld(o);
        const akser = new THREE.AxesHelper(maks * 0.25); akser.position.copy(o); akser.visible = false; (akser.material as THREE.Material).depthTest = false; akser.renderOrder = 998; scene.add(akser);
        const avstand = o.length();
        styr.current.origo = (på) => { akser.visible = på; setOrigoInfo(på ? (avstand > maks * 3 ? `Origo ligger ${avstand >= 1000 ? fmt(avstand / 1000, 2) + " km" : fmt(avstand, 1) + " m"} fra modellen` : `Origo vist (rød X, grønn Y opp, blå Z)`) : ""); };
        styr.current.wire = (på) => obj.traverse((c) => { const m = (c as THREE.Mesh).material as any; if (m) (Array.isArray(m) ? m : [m]).forEach((x: any) => { x.wireframe = på; }); });
        const d = (x: number) => enhet.tilMm === 1000 ? `${fmt(x, 2)}` : fmt(x);
        setMal(`${d(str.x)} × ${d(str.z)} × ${d(str.y)} ${enhet.tilMm === 1000 ? "m" : enhet.tilMm === 1 ? "mm" : "enheter"}`);
        if (ifc.v) {
          // IFC: delene tegnes sammenslått. Alt slås sammen før modellen vises – å tegne titusenvis av deler hver for seg
          // mens det pågår, gjør de første sekundene hakkete.
          samlet = new SamletVisning(obj, scene); forbereder = true;
          let pause = performance.now();
          while (!samlet.erKlar() && !stopp) { samlet.oppdater(40); if (performance.now() - pause > 40) { setStatus(`Gjør klar visningen … ${Math.round(samlet.andelKlar() * 100)} %`); await new Promise((ok) => setTimeout(ok, 0)); pause = performance.now(); } }
          forbereder = false;
        }
        setStatus("");
      } catch (e: any) { setStatus(e?.message ?? "Kunne ikke vise modellen"); }
    })();
    tegn();
    return () => {
      stopp = true; cancelAnimationFrame(raf); ro.disconnect(); kontroll.dispose(); samlet?.fjern(); samlet = null;
      window.removeEventListener("pointerup", lasNa); window.removeEventListener("pointercancel", lasNa);
      renderer.domElement.removeEventListener("pointerdown", losne); renderer.domElement.removeEventListener("wheel", losne); window.removeEventListener("keydown", vaterTast);
      for (const h of ["pointerup", "keyup", "input", "change"]) window.removeEventListener(h, kanHaEndret, true);
      window.removeEventListener("keydown", tastNedG); window.removeEventListener("keyup", tastOppG); window.removeEventListener("blur", tomG); renderer.domElement.removeEventListener("pointerdown", seNed); window.removeEventListener("pointermove", seFlytt); window.removeEventListener("pointerup", seOpp); renderer.domElement.removeEventListener("dblclick", hoppTil);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerdown", flyttNed, true); el.removeEventListener("pointermove", flyttFlytt, true); el.removeEventListener("pointerup", flyttOpp, true); el.removeEventListener("pointercancel", flyttOpp, true);
      maling.forEach(fjernMaling); forste?.el.remove(); hover.remove(); renderer.dispose();
      onIfcRef.current?.(null);
      for (const k of ifc.alle) { try { k.api.CloseModel(k.id); } catch { /* allerede lukket */ } }
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [kildeNokkel]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { styr.current.filtrer?.(skjulTyper, visEtasjer, skjulte, skjulUnder, isolert, skjulModeller, skjulFag); }, [skjulTyper, visEtasjer, skjulte, skjulUnder, ifcInfo, isolert, skjulModeller, skjulFag]);
  useEffect(() => { styr.current.tegnEl?.(); }, [elektro, ifcInfo, modellNavn]); // elektro: symbolene på nytt
  // mobil (appen): menyene ligger på én linje og rulles sidelengs, i stedet for å bryte over flere linjer oppå hverandre
  const knapp: React.CSSProperties = mobil ? { fontSize: 13, padding: "6px 10px", flex: "0 0 auto", whiteSpace: "nowrap" } : { fontSize: 13, padding: "4px 10px" };
  const sideRull: React.CSSProperties = { overflowX: "auto", flexWrap: "nowrap", touchAction: "pan-x", WebkitOverflowScrolling: "touch", scrollbarWidth: "none", overscrollBehavior: "contain" } as React.CSSProperties;
  const byttFullskjerm = () => { if (document.fullscreenElement) document.exitFullscreen(); else ramme.current?.requestFullscreen?.(); };
  return (
    <div ref={ramme} style={{ position: "relative", width: "100%", height: "100%", background: lys ? "#eef0f3" : "#1e1e24" }}>
      <div ref={boks} style={{ position: "absolute", inset: 0, borderRadius: fullskjerm ? 0 : 8, overflow: "hidden", touchAction: "none" }} />
      <canvas ref={tegneRef} onPointerDown={markup ? mNed : undefined} onPointerMove={markup ? mFlytt : undefined} onPointerUp={markup ? mOpp : undefined}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: markup ? "auto" : "none", cursor: markup ? (mVerktoy === "tekst" ? "text" : "crosshair") : "default", zIndex: 2 }} />
      <div style={mobil ? { position: "absolute", top: 8, left: 0, right: 0, display: "flex", gap: 6, alignItems: "center", padding: "0 10px", zIndex: 3, ...sideRull } : { position: "absolute", top: 10, left: 10, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button className="secondary" style={knapp} onClick={() => { const v = !rutenett; setRutenett(v); if (styr.current.rutenett) styr.current.rutenett.visible = v; }}>▦ Rutenett {rutenett ? "av" : "på"}</button>
        <button className="secondary" style={knapp} onClick={() => { const v = !wire; setWire(v); styr.current.wire?.(v); }}>△ Wireframe {wire ? "av" : "på"}</button>
        <button className={kanter ? "" : "secondary"} style={knapp} title="Tynne linjer rundt delene" onClick={() => { const v = !kanter; if (styr.current.kanter && !styr.current.kanter(v)) { alert("Modellen er for stor til kantlinjer"); return; } setKanter(v); kanterRef.current = v; localStorage.setItem("modell3d_kanter", v ? "1" : "0"); }}>✏️ Kanter {kanter ? "av" : "på"}</button>
        {harLag && <button className={visLag ? "" : "secondary"} style={knapp} title="Vegger og dekker er delt i lag i modellen: vis hvert lag (synes i snitt) eller hele vegger og dekker" onClick={() => { const v = !visLag; setVisLag(v); localStorage.setItem("modell3d_lag", v ? "1" : "0"); styr.current.lag?.(v); }}>🧱 {visLag ? "Lag i veggene" : "Hele vegger"}</button>}
        {malTilKalk && <MalTilKalkyle lengder={malTilKalk} lukk={() => setMalTilKalk(null)} />}
        {(maler || antall > 0) && <button className="secondary" style={knapp} onClick={() => styr.current.angre?.()}>↶ Angre</button>}
        {antall > 0 && <button className="secondary" style={knapp} onClick={() => styr.current.fjernAlle?.()}>🗑 Fjern mål ({antall})</button>}
        {antall > 0 && !enkel && <button style={knapp} title="Send målene (møne, takfot, vindski …) som løpemeter til en kalkyle" onClick={() => setMalTilKalk(styr.current.lengder?.() ?? [])}>➕ Mål til kalkyle</button>}
        <button className="secondary" style={knapp} onClick={() => { const v = !lys; setLys(v); lysRef.current = v; localStorage.setItem("modell3d_lys", v ? "1" : "0"); styr.current.bakgrunn?.(v); }}>{lys ? "🌙 Mørk bakgrunn" : "☀️ Lys bakgrunn"}</button>
        <button className={skygger ? "" : "secondary"} style={knapp} onClick={() => { const v = !skygger; setSkygger(v); styr.current.skygger?.(v); }}>🌤 Skygger {skygger ? "av" : "på"}</button>
        <button className={real ? "" : "secondary"} style={knapp} title="Teksturer etter materialet i modellen (tre, gress, betong, tegl, glass …). Kontroll går raskere uten." onClick={() => { const v = !real; setReal(v); styr.current.realistisk?.(v); }}>🎨 Realistisk {real ? "av" : "på"}</button>
        <button className={gaaPaa ? "" : "secondary"} style={knapp} title="Gå rundt i modellen med piltastene" onClick={() => { const v = !gaaPaa; setGaaPaa(v); styr.current.gaa?.(v); }}>🚶 {gaaPaa ? "Avslutt gåtur" : "Gå"}</button>
        <button className="secondary" style={knapp} title="Rett opp modellen igjen – opp blir opp (tast V)" onClick={() => styr.current.vater?.()}>⊥ Vater</button>
        <button className={visOrigo ? "" : "secondary"} style={knapp} onClick={() => { const v = !visOrigo; setVisOrigo(v); styr.current.origo?.(v); }}>⊕ Origo {visOrigo ? "av" : "på"}</button>
        <button className="secondary" style={knapp} onClick={byttFullskjerm}>⛶ {fullskjerm ? "Avslutt fullskjerm" : "Fullskjerm"}</button>
      </div>
      {hMeny && (() => {
        const eid = hMeny.eid; const alle = delerRef.current ?? new Map<number, IfcDel>(); const del = eid != null ? alle.get(eid) : undefined;
        const sammeType = del ? [...alle.entries()].filter(([, x]) => x.type === del.type && x.modell === del.modell).map(([e]) => e) : [];
        const visAlt = () => { setIsolert(null); setSkjulte(new Set()); setSkjulTyper(new Set()); setSkjulUnder(new Set()); setVisEtasjer(null); setSkjulModeller(new Set()); };
        const kopier = (t: string) => { navigator.clipboard?.writeText(t).catch(() => {}); };
        return <Hoyremeny x={hMeny.x} y={hMeny.y} tittel={eid != null ? `${egRef.current?.tittel ?? "Del"}${del?.type ? ` · ${del.type}` : ""}` : "Modellen"} lukk={() => setHMeny(null)}
          valg={eid != null ? [
            { tekst: "Zoom til delen", ikon: "🔍", onClick: () => (styr.current as any).merk?.([eid], true) },
            { tekst: "Vis bare denne delen", ikon: "🎯", onClick: () => setIsolert(new Set([eid])) },
            { tekst: `Vis bare samme type (${sammeType.length})`, ikon: "🎯", av: !sammeType.length, onClick: () => setIsolert(new Set(sammeType)) },
            "skille",
            { tekst: "Skjul delen", ikon: "🙈", onClick: () => { styr.current.fjernValg?.(); setSkjulte((s2) => new Set([...s2, eid])); } },
            { tekst: `Skjul samme type (${sammeType.length})`, ikon: "🙈", av: !sammeType.length, onClick: () => { styr.current.fjernValg?.(); setSkjulte((s2) => new Set([...s2, ...sammeType])); } },
            { tekst: "Vis alt", ikon: "👁", onClick: visAlt },
            "skille",
            { tekst: "Kopier GlobalId", ikon: "📋", onClick: () => { const g = egRef.current?.grupper[0]?.rader.find((x) => x[0] === "GlobalId")?.[1]; if (g) kopier(g); else alert("Fant ingen GlobalId på delen"); } },
            { tekst: "Kopier egenskapene", ikon: "📋", onClick: () => { const e2 = egRef.current; if (e2) kopier([e2.tittel, ...e2.grupper.flatMap((g) => [`[${g.navn}]`, ...g.rader.map((x) => `${x[0]}: ${x[1]}`)])].join("\n")); } },
          ] : [{ tekst: "Vis alt", ikon: "👁", onClick: visAlt }, { tekst: "Tilbake til start", ikon: "⌂", onClick: () => styr.current.reset?.() }]} />;
      })()}
      {isolert && <div style={{ position: "absolute", top: 46, left: "50%", transform: "translateX(-50%)", zIndex: 3, display: "flex", gap: 8, alignItems: "center", background: "rgba(29,78,216,0.92)", color: "#fff", fontSize: 12, padding: "4px 6px 4px 10px", borderRadius: 6 }}>
        Viser bare {isolert.size} {isolert.size === 1 ? "del" : "deler"} fra tabellen<button className="secondary" style={{ fontSize: 11, padding: "1px 8px" }} onClick={() => setIsolert(null)}>Vis alt</button></div>}
      {gaaPaa && <div style={{ position: "absolute", top: 46, left: "50%", transform: "translateX(-50%)", zIndex: 3, background: "rgba(0,0,0,0.72)", color: "#fff", padding: "6px 12px", borderRadius: 8, fontSize: 12, whiteSpace: "nowrap", pointerEvents: "none" }}>🚶 ↑ ↓ gå · ← → snu · E / Q opp og ned · dra med musa for å se · Shift = løp · dobbeltklikk på et gulv for å gå dit · Esc avslutter</div>}
      {origoInfo && <div style={{ position: "absolute", top: 46, right: 10, background: "rgba(0,0,0,0.65)", color: "#fff", fontSize: 12, padding: "4px 8px", borderRadius: 6, zIndex: 3 }}>⊕ {origoInfo}</div>}
      {/* Verktøy nederst: Home, Orbit, Pan, Snitt, Explode og Mål */}
      <div style={mobil ? { position: "absolute", bottom: 8, left: 8, right: 8, display: "flex", gap: 4, background: "rgba(255,255,255,0.95)", borderRadius: 10, padding: 4, boxShadow: "0 2px 10px rgba(0,0,0,.4)", zIndex: 3, ...sideRull } : { position: "absolute", bottom: 34, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 4, background: "rgba(255,255,255,0.95)", borderRadius: 10, padding: 4, boxShadow: "0 2px 10px rgba(0,0,0,.4)" }}>
        {([
          ["🏠", "Home", false, () => styr.current.reset?.()],
          ["🔄", "Orbit", verktoy === "orbit", () => { setVerktoy("orbit"); styr.current.pan?.(false); }],
          ["✋", "Pan", verktoy === "pan", () => { setVerktoy("pan"); styr.current.pan?.(true); }],
          ["✂️", "Snitt", !!snittAkse, () => { const a = snittAkse ? "" : "x"; setSnittAkse(a); styr.current.snitt?.(a, snittAndel, snittSnu); }],
          ["💥", "Explode", visExplode, () => setVisExplode(!visExplode)],
          ["📏", "Mål", maler, () => { const v = !maler; setMaler(v); maleModus.current = v; styr.current.modus?.(v); }],
          ["✏️", "Markup", markup, () => byttMarkup(!markup)],
          ...(ifcInfo ? [["🧩", "Filter", visFilter, () => setVisFilter(!visFilter)]] : []),
        ] as [string, string, boolean, () => void][]).map(([ik, t, paa, f]) => (
          <button key={t} onClick={f} title={t} style={{ flex: "0 0 auto", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, padding: "5px 12px", border: 0, borderRadius: 8, cursor: "pointer", background: paa ? "#dbeafe" : "transparent", color: paa ? "#1d4ed8" : "#222", fontSize: 11, fontWeight: 600 }}>
            <span style={{ fontSize: 16 }}>{ik}</span>{t}
          </button>
        ))}
      </div>
      {markup && (
        <div style={{ position: "absolute", top: 50, left: "50%", transform: "translateX(-50%)", zIndex: 4, display: "flex", gap: 6, alignItems: "center", background: "rgba(255,255,255,0.95)", color: "#111", borderRadius: 10, padding: "6px 10px", boxShadow: "0 2px 10px rgba(0,0,0,.4)", fontSize: 12, flexWrap: "wrap" }}>
          <b>✏️ Markup</b>
          {([["penn", "✏️ Penn"], ["pil", "➚ Pil"], ["boks", "▭ Boks"], ["tekst", "T Tekst"]] as [Strek["type"], string][]).map(([v, t]) => (
            <button key={v} className={mVerktoy === v ? "" : "secondary"} style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => setMVerktoy(v)}>{t}</button>
          ))}
          {["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#111111", "#ffffff"].map((f) => (
            <span key={f} onClick={() => setMFarge(f)} title="Farge" style={{ width: 18, height: 18, borderRadius: "50%", background: f, border: mFarge === f ? "3px solid #3b82f6" : "1px solid #999", cursor: "pointer", display: "inline-block" }} />
          ))}
          <button className="secondary" style={{ fontSize: 12, padding: "2px 8px" }} disabled={!antStreker} onClick={() => { streker.current.pop(); setAntStreker(streker.current.length); tegnMarkup(); }}>↶ Angre</button>
          <button className="secondary" style={{ fontSize: 12, padding: "2px 8px" }} disabled={!antStreker} onClick={() => { streker.current = []; setAntStreker(0); tegnMarkup(); }}>🗑 Tøm</button>
          <button style={{ fontSize: 12, padding: "2px 8px" }} onClick={lagreMarkup}>💾 Lagre bilde</button>
          <button className="secondary" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => byttMarkup(false)}>Ferdig</button>
        </div>
      )}
      {(snittAkse || visExplode) && (
        <div style={{ position: "absolute", bottom: mobil ? 84 : 100, ...(mobil ? { left: 8, right: 8 } : { left: "50%", transform: "translateX(-50%)", minWidth: 300 }), background: "rgba(0,0,0,0.75)", color: "#fff", borderRadius: 8, padding: "8px 12px", display: "grid", gap: 6, fontSize: 12, zIndex: 4 }}>
          {snittAkse && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: mobil ? "wrap" : "nowrap" }}>
            <span>✂️ Snitt</span>
            {(["x", "y", "z"] as const).map((a) => <button key={a} className={snittAkse === a ? "" : "secondary"} style={{ fontSize: 11, padding: "1px 8px" }} onClick={() => { setSnittAkse(a); styr.current.snitt?.(a, snittAndel, snittSnu); }}>{a === "y" ? "Høyde" : a === "x" ? "Lengde" : "Bredde"}</button>)}
            <input type="range" min={0} max={100} value={snittAndel} onChange={(e) => { const v = Number(e.target.value); setSnittAndel(v); styr.current.snitt?.(snittAkse, v, snittSnu); }} style={{ flex: mobil ? "1 1 160px" : 1 }} />
            <button className="secondary" style={{ fontSize: 11, padding: "1px 8px" }} onClick={() => { const v = !snittSnu; setSnittSnu(v); styr.current.snitt?.(snittAkse, snittAndel, v); }}>⇄ Snu</button>
          </div>}
          {visExplode && <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span>💥 Explode</span>
            <input type="range" min={0} max={100} value={explode} onChange={(e) => { const v = Number(e.target.value); setExplode(v); styr.current.explode?.(v / 50); }} style={{ flex: 1 }} />
            <button className="secondary" style={{ fontSize: 11, padding: "1px 8px" }} onClick={() => { setExplode(0); styr.current.explode?.(0); }}>Nullstill</button>
          </div>}
        </div>
      )}
      {visFilter && ifcInfo && (
        <div style={{ position: "absolute", top: 56, left: 10, bottom: mobil ? 72 : 34, width: "min(460px, 70%)", background: "rgba(255,255,255,0.97)", color: "#111", borderRadius: 10, boxShadow: "0 2px 12px rgba(0,0,0,0.3)", zIndex: 5, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", padding: "10px 12px", borderBottom: "1px solid #e5e7eb" }}><b style={{ flex: 1 }}>🧩 Filter</b>
            <button className="secondary" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => { setSkjulTyper(new Set()); setSkjulUnder(new Set()); setVisEtasjer(null); setSkjulte(new Set()); setIsolert(null); setSkjulModeller(new Set()); setSkjulFag(new Set()); }}>Vis alt</button>
            <button className="secondary" style={{ fontSize: 12, padding: "2px 8px", marginLeft: 6 }} onClick={() => setVisFilter(false)}>✕</button></div>
          <div style={{ overflowY: "auto", padding: "8px 12px", fontSize: 13, display: "grid", gap: 4 }}>
            {modellNavn.length > 1 && <>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#6b7280", letterSpacing: 0.4, marginTop: 2 }}>MODELLER</div>
              {modellNavn.map((n, i) => <label key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: "auto" }} checked={!skjulModeller.has(i)} onChange={(x) => setSkjulModeller((s) => { const m = new Set(s); if (x.target.checked) m.delete(i); else m.add(i); return m; })} /><span style={{ flex: 1, wordBreak: "break-word" }}>{n}</span></label>)}
              <div style={{ height: 8 }} />
            </>}
            {ifcInfo.fag.length > 1 && <>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#6b7280", letterSpacing: 0.4, marginTop: 2 }}>FAG</div>
              {ifcInfo.fag.map((f) => <label key={f.navn} style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: "auto" }} checked={!skjulFag.has(f.navn)} onChange={(x) => setSkjulFag((s) => { const m = new Set(s); if (x.target.checked) m.delete(f.navn); else m.add(f.navn); return m; })} /><span style={{ flex: 1 }}>{f.navn}</span><span style={{ color: "#9ca3af", fontSize: 11 }}>{f.antall}</span></label>)}
              <div style={{ height: 8 }} />
            </>}
            <div style={{ fontSize: 11, fontWeight: 800, color: "#6b7280", letterSpacing: 0.4, marginTop: 2 }}>ETASJER</div>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="radio" style={{ width: "auto" }} checked={!visEtasjer} onChange={() => setVisEtasjer(null)} /> Alle etasjer</label>
            {ifcInfo.etasjer.map((e) => <label key={e.id} style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" style={{ width: "auto" }} checked={!!visEtasjer?.has(e.id)} onChange={(x) => { const n = new Set(visEtasjer ?? []); if (x.target.checked) n.add(e.id); else n.delete(e.id); setVisEtasjer(n.size ? n : null); }} />
              <span style={{ flex: 1 }}>{e.navn}</span><span style={{ color: "#9ca3af", fontSize: 11 }}>{e.antall}</span></label>)}
            <div style={{ display: "flex", alignItems: "center", marginTop: 10 }}><span style={{ flex: 1, fontSize: 11, fontWeight: 800, color: "#6b7280", letterSpacing: 0.4 }}>BYGNINGSDELER</span>
              <a href="#" style={{ fontSize: 11 }} onClick={(e) => { e.preventDefault(); setSkjulTyper(new Set()); setSkjulUnder(new Set()); }}>alle</a><span style={{ margin: "0 4px", color: "#9ca3af" }}>·</span><a href="#" style={{ fontSize: 11 }} onClick={(e) => { e.preventDefault(); setSkjulTyper(new Set()); setSkjulUnder(new Set(ifcInfo.typer.flatMap((g) => g.typer.map((t) => `${g.navn}|${t.navn}`)))); }}>ingen</a></div>
            {ifcInfo.typer.map((t) => { const apen = apneGrupper.has(t.navn); const av = t.typer.filter((u) => skjulUnder.has(`${t.navn}|${u.navn}`)).length; const alleAv = av === t.typer.length;
              return <div key={t.navn}>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <button type="button" onClick={() => setApneGrupper((s) => { const n = new Set(s); if (n.has(t.navn)) n.delete(t.navn); else n.add(t.navn); return n; })} title={apen ? "Skjul typene" : "Vis typene"} style={{ border: "none", background: "transparent", cursor: "pointer", width: 16, padding: 0, color: "#6b7280" }}>{apen ? "▾" : "▸"}</button>
                  <input type="checkbox" style={{ width: "auto" }} title={alleAv ? "Vis alle typene" : "Skjul alle typene"} checked={!alleAv} ref={(el) => { if (el) el.indeterminate = av > 0 && !alleAv; }}
                    onChange={() => setSkjulUnder((s) => { const n = new Set(s); for (const u of t.typer) { const k = `${t.navn}|${u.navn}`; if (alleAv) n.delete(k); else n.add(k); } return n; })} />
                  <span style={{ flex: 1, cursor: "pointer" }} onClick={() => setApneGrupper((s) => { const n = new Set(s); if (n.has(t.navn)) n.delete(t.navn); else n.add(t.navn); return n; })}>{t.navn}{t.typer.length > 1 ? <span style={{ color: "#9ca3af", fontSize: 11 }}> · {t.typer.length} typer</span> : null}</span><span style={{ color: "#9ca3af", fontSize: 11 }}>{t.antall}</span>
                </div>
                {apen && <div style={{ display: "grid", gap: 2, padding: "2px 0 4px 38px" }}>{t.typer.map((u) => { const k = `${t.navn}|${u.navn}`;
                  return <label key={k} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                    <input type="checkbox" style={{ width: "auto" }} checked={!skjulUnder.has(k)} onChange={(x) => setSkjulUnder((s) => { const n = new Set(s); if (x.target.checked) n.delete(k); else n.add(k); return n; })} />
                    <span style={{ flex: 1, minWidth: 0, wordBreak: "break-word" }} title={u.navn}>{u.navn}</span><span style={{ color: "#9ca3af", fontSize: 11 }}>{u.antall}</span></label>; })}</div>}
              </div>; })}
            {skjulte.size > 0 && <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 6 }}><span style={{ flex: 1, fontSize: 12 }}>🙈 {skjulte.size} skjulte deler</span><button className="secondary" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => setSkjulte(new Set())}>Vis igjen</button></div>}
          </div>
        </div>
      )}
      {egenskaper && (
        <div style={{ position: "absolute", top: mobil ? 48 : 10, right: 10, bottom: mobil ? 72 : 34, width: mobil ? "min(360px, 80%)" : "min(360px, 45%)", background: "rgba(255,255,255,0.97)", color: "#111", borderRadius: 10, boxShadow: "0 2px 12px rgba(0,0,0,.4)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid #e5e7eb" }}>
            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{egenskaper.tittel}</div>{egenskaper.type && <div style={{ fontSize: 11, color: "#6b7280" }}>{egenskaper.type}</div>}</div>
            {ifcInfo && valgtEid.current != null && <button className="secondary" title="Skjul denne delen (Vis alt i filteret viser den igjen)" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => { const e = valgtEid.current; if (e == null) return; styr.current.fjernValg?.(); setSkjulte((s) => new Set([...s, e])); }}>🙈 Skjul</button>}
            <button className="secondary" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => styr.current.fjernValg?.()}>✕</button>
          </div>
          <div style={{ overflowY: "auto", padding: "6px 12px 12px", fontSize: 12 }}>
            {egenskaper.grupper.map((g, k) => (
              <div key={k} style={{ marginTop: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 12, color: "#374151", marginBottom: 2 }}>{g.navn}</div>
                {g.rader.map(([n, v], j) => <div key={j} style={{ display: "flex", gap: 8, padding: "2px 0", borderBottom: "1px solid #f3f4f6" }}><span style={{ color: "#6b7280", flex: "0 0 45%", overflowWrap: "anywhere" }}>{n}</span><span style={{ flex: 1, overflowWrap: "anywhere" }}>{v}</span></div>)}
              </div>
            ))}
          </div>
        </div>
      )}
      {maler && <div style={{ position: "absolute", top: mobil ? 48 : 46, left: 10, ...(mobil ? { right: 10 } : {}), background: "rgba(0,0,0,0.65)", color: "#fff", fontSize: 12, padding: "4px 8px", borderRadius: 6, zIndex: 3 }}>
        {mobil ? "Trykk to punkter." : "Klikk to punkter."} Ringen viser hva punktet fester seg til: <span style={{ color: FARGE.hjorne }}>● hjørne</span> · <span style={{ color: FARGE.kant }}>● kant</span> · <span style={{ color: FARGE.flate }}>● flate</span>. Dra et rødt punkt for å flytte det. Dra ellers for å vri.
        {mobil && <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <button className="secondary" style={{ fontSize: 12, padding: "4px 10px" }} onClick={() => styr.current.angre?.()}>↶ Angre</button>
          <button className="secondary" style={{ fontSize: 12, padding: "4px 10px" }} disabled={!antall} onClick={() => styr.current.fjernAlle?.()}>🗑 Nullstill mål{antall ? ` (${antall})` : ""}</button>
        </div>}
      </div>}
      {mal && !(mobil && maler) && <div style={{ position: "absolute", ...(mobil ? { top: 48 } : { bottom: 10 }), left: 10, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 12, padding: "4px 8px", borderRadius: 6 }}>Mål (B × D × H): {mal}</div>}
      {!mobil && <div style={{ position: "absolute", bottom: 10, right: 24, color: lys ? "#555" : "#aaa", fontSize: 11 }}>Klikk på en del for egenskaper · Vri: venstre mus · Zoom: hjul · Flytt: hold hjulet inne eller høyre mus</div>}
      {status && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 15 }}>{status}</div>}
    </div>
  );
}

// Mål fra 3D-viseren til kalkylen: summen av målene (eller én post per mål) som løpemeter under «Mål fra 3D-modellen»
function MalTilKalkyle({ lengder, lukk }: { lengder: number[]; lukk: () => void }) {
  const [liste, setListe] = useState<{ id: string; navn: string }[] | null>(null); const [valgt, setValgt] = useState(""); const [tekst, setTekst] = useState("Møne"); const [hver, setHver] = useState(false); const [jobber, setJobber] = useState(false);
  useEffect(() => { api("/kalkyle/mine").then((r) => (r.ok ? r.json() : [])).then((x) => { setListe(x); if (x[0]) setValgt((v) => v || x[0].id); }).catch(() => setListe([])); }, []);
  const sum = lengder.reduce((a, x) => a + x, 0); const m3 = (n: number) => Math.round(n * 1000) / 1000; const vis = (n: number) => n.toLocaleString("nb-NO", { maximumFractionDigits: 2 });
  const legg = async () => { if (!valgt || !tekst.trim()) return; setJobber(true); try {
    const r = await api(`/kalkyle/${valgt}`); if (!r.ok) { alert("Fant ikke kalkylen"); return; } const k = await r.json(); const poster = [...k.data.poster];
    const ny = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    let gi = poster.findIndex((p: any) => p.gruppe && p.niva === 0 && p.tekst === "Mål fra 3D-modellen"); if (gi < 0) { poster.push({ id: ny(), niva: 0, gruppe: true, kode: "", tekst: "Mål fra 3D-modellen", enhet: "", mengde: null, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0 }); gi = poster.length - 1; }
    const post = (t: string, m: number, merk: string) => ({ id: ny(), niva: 1, gruppe: false, kode: "", tekst: t, enhet: "m", mengde: m3(m), svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, merknad: merk });
    const nye = hver ? lengder.map((x, i) => post(`${tekst.trim()} ${i + 1}`, x, "Målt i 3D-viseren")) : [post(tekst.trim(), sum, `Målt i 3D-viseren: ${lengder.map(vis).join(" + ")} m`)];
    let j = gi + 1; while (j < poster.length && poster[j].niva > 0) j++; poster.splice(j, 0, ...nye);
    const p = await api(`/kalkyle/${valgt}`, { method: "PUT", body: JSON.stringify({ data: { ...k.data, poster }, navn: k.navn }) }); if (!p.ok) { alert("Kunne ikke lagre i kalkylen"); return; }
    alert(`${nye.length === 1 ? `«${tekst.trim()}» ${vis(sum)} m er` : `${nye.length} mål er`} lagt i kalkylen «${k.navn}» under «Mål fra 3D-modellen».`); lukk();
  } finally { setJobber(false); } };
  return <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 950, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={lukk}>
    <div className="card" style={{ width: "min(460px, 94vw)", margin: 0, display: "grid", gap: 10, fontSize: 14 }} onClick={(e) => e.stopPropagation()}>
      <b style={{ fontSize: 16 }}>📏 Mål til kalkyle</b>
      <span>{lengder.length} mål · til sammen <b>{vis(sum)} m</b>{lengder.length > 1 ? ` (${lengder.map(vis).join(" + ")})` : ""}</span>
      <label style={{ display: "grid", gap: 3 }}>Hva er målt<input list="mal-navn" value={tekst} onChange={(e) => setTekst(e.target.value)} /></label>
      <datalist id="mal-navn">{["Møne", "Takfot / gesims", "Vindski", "Grat", "Kilrenne", "Takrenne", "Beslag", "Sokkel", "Hjørnekasse", "Listverk"].map((x) => <option key={x} value={x} />)}</datalist>
      {lengder.length > 1 && <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: "auto" }} checked={hver} onChange={(e) => setHver(e.target.checked)} /> Én post per mål (ellers én post med summen)</label>}
      <label style={{ display: "grid", gap: 3 }}>Kalkyle{liste === null ? <span>…</span> : !liste.length ? <span>Ingen kalkyler – lag en under Kalkyle først.</span> : <select value={valgt} onChange={(e) => setValgt(e.target.value)}>{liste.map((x) => <option key={x.id} value={x.id}>{x.navn}</option>)}</select>}</label>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button className="secondary" onClick={lukk}>Avbryt</button><button disabled={jobber || !valgt || !tekst.trim()} onClick={legg}>{jobber ? "Legger inn …" : "➕ Legg i kalkylen"}</button></div>
    </div>
  </div>;
}

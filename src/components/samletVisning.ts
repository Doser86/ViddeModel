// Rask visning av store modeller (IFC): i stedet for å tegne hver bygningsdel for seg (titusenvis av tegnekall per bilde)
// slås delene sammen i biter – én geometri per materiale per bit. Delene selv ligger urørt (for valg, mål, mengder og filter),
// men tegnes ikke. Endres noe på en del (skjult, merket, annet materiale, kanter, skygge), tegnes biten med delene direkte
// til den er slått sammen på nytt – noen få biter per bilde, så visningen aldri henger.
// Delene sjekkes ikke mens kameraet beveger seg (da endres ikke noe annet), men i en kort periode etter endret() og ellers
// fire ganger i sekundet: å sjekke titusenvis av deler i hvert bilde ga hakking. treff() finner det pekeren eller en stråle
// treffer via små celler av deler som ligger nær hverandre, i stedet for å prøve alle delene.
import * as THREE from "three";
import * as BGU from "three/examples/jsm/utils/BufferGeometryUtils.js";

const flett: (g: THREE.BufferGeometry[], grupper?: boolean) => THREE.BufferGeometry | null = (BGU as any).mergeGeometries ?? (BGU as any).mergeBufferGeometries;
export const SKJULT_LAG = 1; // delene ligger her: med i valg (strålene ser alle lag), men tegnes ikke

type Bit = { deler: THREE.Mesh[]; sig: number; plass: number; ut: THREE.Object3D[]; klar: boolean; feil?: boolean };
type Celle = { deler: THREE.Mesh[]; boks: THREE.Box3 | null };
const CELLE = 200; // deler per celle i treff(); går opp i bitstørrelsen, så hver bit eier hele celler
const ETTER_ENDRING_MS = 400, SJEKK_HVER_MS = 250;
const tB = new THREE.Box3(), tP = new THREE.Vector3();

const synlig = (o: THREE.Object3D, rot: THREE.Object3D) => { for (let x: THREE.Object3D | null = o; x; x = x.parent) { if (!x.visible) return false; if (x === rot) break; } return true; };
const kantAv = (me: THREE.Mesh) => me.children.find((c) => c.userData.kant) as THREE.LineSegments | undefined;

export class SamletVisning {
  private biter: Bit[] = [];
  private celler: Celle[] = [];
  private str: number;
  private erDel = new Map<THREE.Object3D, number>(); // delen → plassen den har når treet gås gjennom (rekkefølgen ved like avstander)
  private andreAv = new Map<THREE.Object3D, { n: number; liste: THREE.Object3D[] }>();
  private sjekkTil = 0; private sistSjekk = 0;
  private gruppe = new THREE.Group();
  private scene: THREE.Scene;
  private rot: THREE.Object3D;
  constructor(rot: THREE.Object3D, scene: THREE.Scene, str = 1200) {
    this.rot = rot; this.scene = scene; this.str = Math.max(CELLE, Math.round(str / CELLE) * CELLE);
    const alle: THREE.Mesh[] = [];
    rot.updateMatrixWorld(true);
    rot.traverse((c) => { const me = c as THREE.Mesh; if (me.isMesh && me.userData.expressID != null) alle.push(me); });
    // Biter som henger sammen i rommet (så biter utenfor skjermen hoppes over)
    const midt = new Map<THREE.Mesh, THREE.Vector3>(); const v = new THREE.Vector3(); const boks = new THREE.Box3().setFromObject(rot); const s = boks.getSize(v.clone());
    const rute = Math.max(s.x, s.z, 1) / 12;
    for (const me of alle) { const g = me.geometry as THREE.BufferGeometry; if (!g.boundingSphere) g.computeBoundingSphere(); midt.set(me, (g.boundingSphere?.center ?? new THREE.Vector3()).clone().applyMatrix4(me.matrixWorld)); }
    alle.sort((a, b) => { const pa = midt.get(a)!, pb = midt.get(b)!; return Math.floor(pa.x / rute) - Math.floor(pb.x / rute) || Math.floor(pa.z / rute) - Math.floor(pb.z / rute) || pa.y - pb.y; });
    for (let i = 0; i < alle.length; i += this.str) this.biter.push({ deler: alle.slice(i, i + this.str), sig: NaN, plass: NaN, ut: [], klar: false });
    for (let i = 0; i < alle.length; i += CELLE) this.celler.push({ deler: alle.slice(i, i + CELLE), boks: null });
    { let n = 0; rot.traverse((c) => { if ((c as THREE.Mesh).isMesh && c.userData.expressID != null) this.erDel.set(c, n++); }); }
    for (const me of alle) if (!me.geometry.boundingBox) me.geometry.computeBoundingBox();
    this.gruppe.name = "samlet-visning"; this.gruppe.matrixAutoUpdate = false; scene.add(this.gruppe);
  }

  // Tilstanden til biten: synlighet, materiale, skygge, kanter, geometri og plassering (plassering også for seg, til cellene i treff())
  private signatur(b: Bit): number {
    let h = 2166136261, p = 2166136261;
    const mix = (x: number) => { h = Math.imul(h ^ (x | 0), 16777619); };
    for (const me of b.deler) {
      const vis = synlig(me, this.rot); mix(vis ? 1 : 0); if (!vis) continue;
      const m = me.material as any; mix(Array.isArray(m) ? -1 : Number(m?.id ?? 0)); mix((me.castShadow ? 1 : 0) | (me.receiveShadow ? 2 : 0));
      const g = me.geometry as THREE.BufferGeometry; mix((g as any).id); mix(g.attributes.uv ? 1 : 0);
      const k = kantAv(me); mix(k ? (k.visible ? 2 : 1) : 0);
      const e = me.matrixWorld.elements; const x = Math.round((e[12] + e[13] * 3 + e[14] * 7 + e[0] * 11 + e[2] * 13) * 1000); mix(x); p = Math.imul(p ^ x, 16777619);
    }
    if (p !== b.plass) { if (!Number.isNaN(b.plass)) { const i0 = this.biter.indexOf(b) * (this.str / CELLE); for (let i = i0; i < i0 + this.str / CELLE && i < this.celler.length; i++) this.celler[i].boks = null; } b.plass = p; }
    return h >>> 0;
  }

  private tom(b: Bit) { for (const o of b.ut) { this.gruppe.remove(o); (o as THREE.Mesh).geometry?.dispose(); } b.ut = []; }
  private direkte(b: Bit, ja: boolean) { // delene tegnes selv (ja) eller via den sammenslåtte biten (nei)
    for (const me of b.deler) { const arr = Array.isArray(me.material); me.layers.set(ja || arr ? 0 : SKJULT_LAG); const k = kantAv(me); if (k) k.layers.set(ja || arr ? 0 : SKJULT_LAG); }
  }

  private bygg(b: Bit) {
    this.tom(b);
    const grupper = new Map<string, { mat: THREE.Material; geo: THREE.BufferGeometry[]; skygge: boolean; mottar: boolean }>();
    const kanter = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const me of b.deler) {
      if (!synlig(me, this.rot) || Array.isArray(me.material)) continue; // flere materialer (terreng): tegnes selv
      const g0 = me.geometry as THREE.BufferGeometry; const nav = ["position", "normal", ...(g0.attributes.uv ? ["uv"] : [])];
      if (!g0.attributes.position || !g0.attributes.normal) continue;
      const g = new THREE.BufferGeometry(); for (const a of nav) g.setAttribute(a, (g0.attributes as any)[a].clone()); if (g0.index) g.setIndex(g0.index.clone());
      g.applyMatrix4(me.matrixWorld);
      const mat = me.material as THREE.Material; const nokkel = `${(mat as any).id}|${nav.join(",")}|${g0.index ? 1 : 0}|${me.castShadow ? 1 : 0}${me.receiveShadow ? 1 : 0}`;
      const x = grupper.get(nokkel) ?? { mat, geo: [], skygge: me.castShadow, mottar: me.receiveShadow }; x.geo.push(g); grupper.set(nokkel, x);
      const k = kantAv(me); if (k?.visible) { const kg = (k.geometry as THREE.BufferGeometry).clone(); for (const n of Object.keys(kg.attributes)) if (n !== "position") kg.deleteAttribute(n); kg.applyMatrix4(me.matrixWorld);
        const km = k.material as THREE.Material; const l = kanter.get(km) ?? []; l.push(kg); kanter.set(km, l); }
    }
    for (const x of grupper.values()) {
      const m = x.geo.length === 1 ? x.geo[0] : flett(x.geo, false); for (const g of x.geo) if (g !== m) g.dispose(); if (!m) continue;
      m.computeBoundingSphere(); m.computeBoundingBox();
      const me = new THREE.Mesh(m, x.mat); me.castShadow = x.skygge; me.receiveShadow = x.mottar; me.matrixAutoUpdate = false; me.raycast = () => {}; me.userData.samlet = true;
      this.gruppe.add(me); b.ut.push(me);
    }
    for (const [km, l] of kanter) {
      const m = l.length === 1 ? l[0] : flett(l, false); for (const g of l) if (g !== m) g.dispose(); if (!m) continue;
      m.computeBoundingSphere(); const ls = new THREE.LineSegments(m, km); ls.matrixAutoUpdate = false; ls.raycast = () => {}; ls.userData.samlet = true; this.gruppe.add(ls); b.ut.push(ls);
    }
  }

  erKlar() { return this.biter.every((b) => b.klar || b.feil); } // en bit som ikke lot seg slå sammen, tegnes delvis direkte
  andelKlar() { return this.biter.length ? this.biter.filter((b) => b.klar).length / this.biter.length : 1; }

  // Kall når noe kan ha endret seg (skjult, merket, flyttet): delene sjekkes i hvert bilde en kort stund
  endret() { this.sjekkTil = performance.now() + ETTER_ENDRING_MS; }

  // Kalles før hvert bilde. Biter som er endret, tegnes direkte med en gang; inntil `ms` millisekunder går med til å slå sammen på nytt.
  oppdater(ms = 10, kameraBeveger = false) {
    if (!kameraBeveger) ms = Math.max(ms, 30); // står kameraet stille, kan det brukes mer tid på å slå sammen
    const t0 = performance.now();
    if (t0 >= this.sjekkTil && this.biter.every((b) => b.klar) && (kameraBeveger || t0 - this.sistSjekk < SJEKK_HVER_MS)) return;
    this.sistSjekk = t0;
    for (const b of this.biter) {
      const s = this.signatur(b);
      if (s === b.sig && b.klar) continue;
      // Endret: den gamle sammenslåingen vises til den nye er klar (et øyeblikk). Å tegne delene direkte imens ga titusenvis av tegnekall.
      if (s !== b.sig && b.klar) b.klar = false;
      b.sig = s;
      if (performance.now() - t0 < ms) { try { this.bygg(b); this.direkte(b, false); b.klar = true; b.feil = false; } catch { this.tom(b); this.direkte(b, true); b.feil = true; } }
      else if (!b.klar && !b.ut.length) this.direkte(b, true); // aldri slått sammen ennå
    }
  }

  // Som raycaster.intersectObject(rot, true), men bare delene i cellene strålen går gjennom prøves
  treff(ray: THREE.Raycaster, rot: THREE.Object3D = this.rot): THREE.Intersection[] {
    const ut: THREE.Intersection[] = []; const plass: number[] = [];
    // intersectObject sorterer listen den får, så hver del prøves i en egen liste som så legges til
    const tmp: THREE.Intersection[] = [];
    const legg = (p: number) => { for (let i = 0; i < tmp.length; i++) { ut.push(tmp[i]); plass.push(p + i * 1e-6); } tmp.length = 0; };
    for (const c of this.celler) {
      if (!c.boks) { c.boks = new THREE.Box3(); for (const me of c.deler) { me.updateWorldMatrix(true, false); c.boks.union(tB.copy(me.geometry.boundingBox!).applyMatrix4(me.matrixWorld)); } c.boks.expandByScalar(1e-6); }
      if (c.boks.isEmpty()) continue;
      const p = ray.ray.intersectBox(c.boks, tP); if (!p) continue;
      if (ray.ray.origin.distanceTo(p) > ray.far) continue;
      for (const me of c.deler) { ray.intersectObject(me, true, tmp); if (tmp.length) legg(this.erDel.get(me)!); }
    }
    // Alt annet i treet (elektrosymboler o.l.): gjennomgangen av hver gruppe huskes til antallet barn endres
    let ekstra = 1e9;
    const andre = (o: THREE.Object3D) => {
      let a = this.andreAv.get(o); if (!a || a.n !== o.children.length) { a = { n: o.children.length, liste: o.children.filter((c) => !this.erDel.has(c)) }; this.andreAv.set(o, a); }
      for (const c of a.liste) { if (c.layers.test(ray.layers)) c.raycast(ray, tmp); if (tmp.length) legg(ekstra++); andre(c); }
    };
    if (rot.layers.test(ray.layers)) rot.raycast(ray, tmp); if (tmp.length) legg(-1); andre(rot);
    const rekke = ut.map((x, i) => ({ x, d: x.distance, p: plass[i] }));
    rekke.sort((a, b) => a.d - b.d || a.p - b.p);
    return rekke.map((r) => r.x);
  }

  fjern() { for (const b of this.biter) { this.tom(b); this.direkte(b, true); } this.scene.remove(this.gruppe); this.biter = []; }
}

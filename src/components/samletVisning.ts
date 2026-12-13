// Rask visning av store modeller (IFC): i stedet for å tegne hver bygningsdel for seg (titusenvis av tegnekall per bilde)
// slås delene sammen i biter – én geometri per materiale per bit. Delene selv ligger urørt (for valg, mål, mengder og filter),
// men tegnes ikke. Endres noe på en del (skjult, merket, annet materiale, kanter, skygge), tegnes biten med delene direkte
// til den er slått sammen på nytt – noen få biter per bilde, så visningen aldri henger.
import * as THREE from "three";
import * as BGU from "three/examples/jsm/utils/BufferGeometryUtils.js";

const flett: (g: THREE.BufferGeometry[], grupper?: boolean) => THREE.BufferGeometry | null = (BGU as any).mergeGeometries ?? (BGU as any).mergeBufferGeometries;
export const SKJULT_LAG = 1; // delene ligger her: med i valg (strålene ser alle lag), men tegnes ikke

type Bit = { deler: THREE.Mesh[]; sig: number; ut: THREE.Object3D[]; klar: boolean };

const synlig = (o: THREE.Object3D, rot: THREE.Object3D) => { for (let x: THREE.Object3D | null = o; x; x = x.parent) { if (!x.visible) return false; if (x === rot) break; } return true; };
const kantAv = (me: THREE.Mesh) => me.children.find((c) => c.userData.kant) as THREE.LineSegments | undefined;

export class SamletVisning {
  private biter: Bit[] = [];
  private gruppe = new THREE.Group();
  private scene: THREE.Scene;
  private rot: THREE.Object3D;
  constructor(rot: THREE.Object3D, scene: THREE.Scene, str = 1200) {
    this.rot = rot; this.scene = scene;
    const alle: THREE.Mesh[] = [];
    rot.updateMatrixWorld(true);
    rot.traverse((c) => { const me = c as THREE.Mesh; if (me.isMesh && me.userData.expressID != null) alle.push(me); });
    // Biter som henger sammen i rommet (så biter utenfor skjermen hoppes over)
    const midt = new Map<THREE.Mesh, THREE.Vector3>(); const v = new THREE.Vector3(); const boks = new THREE.Box3().setFromObject(rot); const s = boks.getSize(v.clone());
    const rute = Math.max(s.x, s.z, 1) / 12;
    for (const me of alle) { const g = me.geometry as THREE.BufferGeometry; if (!g.boundingSphere) g.computeBoundingSphere(); midt.set(me, (g.boundingSphere?.center ?? new THREE.Vector3()).clone().applyMatrix4(me.matrixWorld)); }
    alle.sort((a, b) => { const pa = midt.get(a)!, pb = midt.get(b)!; return Math.floor(pa.x / rute) - Math.floor(pb.x / rute) || Math.floor(pa.z / rute) - Math.floor(pb.z / rute) || pa.y - pb.y; });
    for (let i = 0; i < alle.length; i += str) this.biter.push({ deler: alle.slice(i, i + str), sig: NaN, ut: [], klar: false });
    this.gruppe.name = "samlet-visning"; this.gruppe.matrixAutoUpdate = false; scene.add(this.gruppe);
  }

  // Tilstanden til biten: synlighet, materiale, skygge, kanter, geometri og plassering
  private signatur(b: Bit): number {
    let h = 2166136261;
    const mix = (x: number) => { h = Math.imul(h ^ (x | 0), 16777619); };
    for (const me of b.deler) {
      const vis = synlig(me, this.rot); mix(vis ? 1 : 0); if (!vis) continue;
      const m = me.material as any; mix(Array.isArray(m) ? -1 : Number(m?.id ?? 0)); mix((me.castShadow ? 1 : 0) | (me.receiveShadow ? 2 : 0));
      const g = me.geometry as THREE.BufferGeometry; mix((g as any).id); mix(g.attributes.uv ? 1 : 0);
      const k = kantAv(me); mix(k ? (k.visible ? 2 : 1) : 0);
      const e = me.matrixWorld.elements; mix(Math.round((e[12] + e[13] * 3 + e[14] * 7 + e[0] * 11 + e[2] * 13) * 1000));
    }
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

  // Kalles før hvert bilde. Biter som er endret, tegnes direkte med en gang; inntil `ms` millisekunder går med til å slå sammen på nytt.
  oppdater(ms = 10) {
    const t0 = performance.now();
    for (const b of this.biter) {
      const s = this.signatur(b);
      if (s === b.sig && b.klar) continue;
      if (s !== b.sig && b.klar) { b.klar = false; this.tom(b); this.direkte(b, true); } // den gamle sammenslåingen er utdatert
      b.sig = s;
      if (performance.now() - t0 < ms) { try { this.bygg(b); this.direkte(b, false); b.klar = true; } catch { this.tom(b); this.direkte(b, true); } }
      else if (!b.klar) this.direkte(b, true);
    }
  }

  fjern() { for (const b of this.biter) { this.tom(b); this.direkte(b, true); } this.scene.remove(this.gruppe); this.biter = []; }
}

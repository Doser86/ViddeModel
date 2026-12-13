// Rotasjon som i Solibri, Navisworks og Dalux: venstre-dra sidelengs snurrer rundt den loddrette aksen, opp/ned vipper modellen.
// Modellen blir aldri skjev (ingen rulling), og det går fortsatt an å snurre over toppen og under modellen (ingen stopp).
// TrackballControls brukes videre til zoom og flytt (hjul, høyre knapp, to fingre). Fjernes når kontrollen fjernes (dispose).
import * as THREE from "three";
export function rettSnurr(kontroll: any, kamera: THREE.Camera, el: HTMLElement) {
  kontroll.noRotate = true;
  const aktive = new Set<number>(); let sist: { x: number; y: number } | null = null;
  const loddrett = new THREE.Vector3(0, 1, 0), hoyre = new THREE.Vector3(), off = new THREE.Vector3(), q = new THREE.Quaternion();
  const ned = (e: PointerEvent) => { aktive.add(e.pointerId); sist = aktive.size === 1 && e.button === 0 && kontroll.enabled && kontroll.mouseButtons?.LEFT === THREE.MOUSE.ROTATE ? { x: e.clientX, y: e.clientY } : null; };
  const opp = (e: PointerEvent) => { aktive.delete(e.pointerId); sist = null; };
  const flytt = (e: PointerEvent) => {
    if (!sist || aktive.size !== 1 || !kontroll.enabled) return;
    const dx = e.clientX - sist.x, dy = e.clientY - sist.y; sist = { x: e.clientX, y: e.clientY }; if (!dx && !dy) return;
    const fart = (1.6 * Math.PI) / Math.max(300, el.clientHeight); // én skjermhøyde ≈ 290 grader
    off.copy(kamera.position).sub(kontroll.target);
    q.setFromAxisAngle(loddrett, -dx * fart); off.applyQuaternion(q); kamera.up.applyQuaternion(q); // sidelengs: rundt loddrett akse
    hoyre.crossVectors(kamera.up, off).normalize();
    if (hoyre.lengthSq() > 0) { q.setFromAxisAngle(hoyre, -dy * fart); off.applyQuaternion(q); kamera.up.applyQuaternion(q); } // opp/ned: rundt skjermens vannrette akse
    kamera.position.copy(kontroll.target).add(off); kamera.lookAt(kontroll.target); kontroll.update?.();
  };
  el.addEventListener("pointerdown", ned); window.addEventListener("pointermove", flytt); window.addEventListener("pointerup", opp); window.addEventListener("pointercancel", opp);
  const dispose = kontroll.dispose?.bind(kontroll);
  kontroll.dispose = () => { el.removeEventListener("pointerdown", ned); window.removeEventListener("pointermove", flytt); window.removeEventListener("pointerup", opp); window.removeEventListener("pointercancel", opp); dispose?.(); };
}

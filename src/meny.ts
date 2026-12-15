// Kobler programmenyen (electron/meny.cjs) til skjermbildet: en komponent melder hvilke menyvalg den kan utføre nå,
// og menyen viser bare de som aktive. Den sist monterte komponenten som melder et valg, får det.
import { useEffect, useRef } from "react";

type Bro = { status: (s: { sprak: string; kommandoer: string[] }) => void; onKommando: (cb: (id: string) => void) => void };
const bro = (): Bro | undefined => (window as unknown as { viddeMeny?: Bro }).viddeMeny;
const utforere = new Map<string, (() => void)[]>();
let tidtaker = 0;

function meld() {
  window.clearTimeout(tidtaker);
  tidtaker = window.setTimeout(() => bro()?.status({ sprak: localStorage.getItem("mtn_sprak") || document.documentElement.lang || "nb", kommandoer: [...utforere.keys()] }), 60);
}
bro()?.onKommando((id) => { const l = utforere.get(id); l?.[l.length - 1]?.(); });
window.addEventListener("mtn-sprak-endret", meld);
window.addEventListener("storage", meld);
meld();

/** Melder menyvalgene komponenten kan utføre. Et valg med verdien false/undefined er ikke tilgjengelig nå. */
export function useMeny(valg: Record<string, (() => void) | false | undefined | null>) {
  const siste = useRef(valg); siste.current = valg;
  const nokler = Object.keys(valg).filter((k) => !!valg[k]).sort().join(",");
  useEffect(() => {
    const ider = nokler ? nokler.split(",") : [];
    const kall = new Map(ider.map((id) => [id, () => { const f = siste.current[id]; if (f) f(); }] as const));
    for (const [id, f] of kall) utforere.set(id, [...(utforere.get(id) ?? []), f]);
    meld();
    return () => { for (const [id, f] of kall) { const l = (utforere.get(id) ?? []).filter((x) => x !== f); if (l.length) utforere.set(id, l); else utforere.delete(id); } meld(); };
  }, [nokler]);
}

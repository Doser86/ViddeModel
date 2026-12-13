// Høyreklikkmeny (som i MS Project): vises der musa er, holdes innenfor vinduet og lukkes ved klikk utenfor, Esc, rulling eller valg.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type MenyValg =
  | { tekst: string; ikon?: string; onClick: () => void; av?: boolean; farlig?: boolean; hint?: string }
  | { rad: { tekst: string; onClick: () => void; av?: boolean }[]; tekst: string }
  | "skille";

export default function Hoyremeny({ x, y, tittel, valg, lukk }: { x: number; y: number; tittel?: string; valg: MenyValg[]; lukk: () => void }) {
  const ref = useRef<HTMLDivElement>(null); const [pos, setPos] = useState({ x, y });
  useLayoutEffect(() => { const el = ref.current; if (!el) return; const r = el.getBoundingClientRect();
    setPos({ x: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) }); }, [x, y]);
  useEffect(() => {
    const ned = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) lukk(); };
    const tast = (e: KeyboardEvent) => { if (e.key === "Escape") lukk(); };
    const rull = (e: Event) => { if (!ref.current?.contains(e.target as Node)) lukk(); };
    window.addEventListener("mousedown", ned, true); window.addEventListener("keydown", tast); window.addEventListener("scroll", rull, true); window.addEventListener("resize", lukk);
    return () => { window.removeEventListener("mousedown", ned, true); window.removeEventListener("keydown", tast); window.removeEventListener("scroll", rull, true); window.removeEventListener("resize", lukk); };
  }, [lukk]);
  const knapp = { display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left" as const, background: "transparent", border: 0, borderRadius: 6, padding: "6px 10px", fontSize: 13, fontWeight: 500, cursor: "pointer", color: "var(--text)" };
  return (
    <div ref={ref} role="menu" onContextMenu={(e) => e.preventDefault()}
      style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 1000, minWidth: 230, maxWidth: 320, background: "var(--card-bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 10px 28px rgba(0,0,0,.22)", padding: 4 }}>
      {tittel && <div style={{ padding: "6px 10px 4px", fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tittel}</div>}
      {valg.map((v, i) => v === "skille" ? <div key={i} style={{ height: 1, background: "var(--border)", margin: "4px 6px" }} />
        : "rad" in v ? <div key={i} style={{ display: "flex", alignItems: "center", gap: 4, padding: "4px 10px", fontSize: 13 }}><span style={{ flex: 1 }}>{v.tekst}</span>
            {v.rad.map((b) => <button key={b.tekst} className="secondary" disabled={b.av} style={{ padding: "1px 6px", fontSize: 12 }} onClick={() => { b.onClick(); lukk(); }}>{b.tekst}</button>)}</div>
        : <button key={i} role="menuitem" disabled={v.av} title={v.hint} onClick={() => { v.onClick(); lukk(); }}
            onMouseEnter={(e) => { if (!v.av) e.currentTarget.style.background = "var(--row-hover)"; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
            style={{ ...knapp, opacity: v.av ? 0.4 : 1, cursor: v.av ? "default" : "pointer", color: v.farlig ? "#dc2626" : "var(--text)" }}>
            <span style={{ width: 18, textAlign: "center" }}>{v.ikon ?? ""}</span>{v.tekst}</button>)}
    </div>
  );
}

// 3D-viser (portalen, som i Backend-siden): åpne en modell (IFC, STL, OBJ, GLB/GLTF, 3MF) rett fra PC-en ved å dra den inn eller velge den.
// Filen leses bare i nettleseren – den lastes ikke opp til serveren. De siste filene huskes i nettleseren (IndexedDB)
// så de kan åpnes igjen med ett klikk. Vinduet kan gjøres større/mindre ved å dra i kanten (huskes), som i Filer.
import { useMeny } from "../meny";
import { useEffect, useRef, useState } from "react";
import Modell3D, { er3d, MODELL_TYPER, type IfcTilgang, type Kilde3D } from "../components/Modell3D";
import IfcTabeller from "../components/IfcTabeller";
import { hentInnloggetKontakt, api, API_URL } from "../api";

// Modeller koblet til bygg i prosjektene (Prosjektoppsett → Lokasjoner)
type ProsjektModell = { byggId: string; bygg: string; prosjekt: string; nummer: string | null; fil: string };

type Nylig = { id: string; navn: string; storrelse: number; apnet: number; blob: Blob; eier?: string };
const eier = () => { const k = hentInnloggetKontakt(); return k?.kundeId && k?.id ? `${k.kundeId}:${k.id}` : ""; }; // kunde og bruker
const MAKS_ANTALL = 10, MAKS_BYTES = 600 * 1024 * 1024;
const apneDb = () => new Promise<IDBDatabase>((ok, feil) => {
  const r = indexedDB.open("mtn-3d-viser", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("filer", { keyPath: "id" });
  r.onsuccess = () => ok(r.result); r.onerror = () => feil(r.error);
});
async function hentNylige(): Promise<Nylig[]> {
  const db = await apneDb();
  const alle = await new Promise<Nylig[]>((ok) => { const q = db.transaction("filer").objectStore("filer").getAll(); q.onsuccess = () => ok(q.result as Nylig[]); q.onerror = () => ok([]); });
  const gamle = alle.filter((x) => !x.eier); if (gamle.length) await new Promise<void>((ok) => { const t = db.transaction("filer", "readwrite"); gamle.forEach((x) => t.objectStore("filer").delete(x.id)); t.oncomplete = () => ok(); t.onerror = () => ok(); });
  const e = eier(); return e ? alle.filter((x) => x.eier === e).sort((a, b) => b.apnet - a.apnet) : [];
}
async function lagreNylig(f: File) {
  const e = eier(); if (!e) return; const db = await apneDb(); const id = `${e}|${f.name}|${f.size}|${f.lastModified}`;
  await new Promise<void>((ok) => { const t = db.transaction("filer", "readwrite"); t.objectStore("filer").put({ id, navn: f.name, storrelse: f.size, apnet: Date.now(), blob: f, eier: e }); t.oncomplete = () => ok(); t.onerror = () => ok(); });
  // Bare de siste 10 (og maks 600 MB) huskes – de eldste fjernes
  const l = await hentNylige(); let sum = 0; const fjern: string[] = [];
  l.forEach((x, i) => { sum += x.storrelse; if (i >= MAKS_ANTALL || sum > MAKS_BYTES) fjern.push(x.id); });
  if (fjern.length) await new Promise<void>((ok) => { const t = db.transaction("filer", "readwrite"); fjern.forEach((id) => t.objectStore("filer").delete(id)); t.oncomplete = () => ok(); t.onerror = () => ok(); });
}
async function fjernNylig(id: string) {
  const db = await apneDb();
  await new Promise<void>((ok) => { const t = db.transaction("filer", "readwrite"); t.objectStore("filer").delete(id); t.oncomplete = () => ok(); t.onerror = () => ok(); });
}
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
// Én modell i visningen: en fil fra PC-en eller en modell fra et prosjekt. Flere IFC-filer kan vises samtidig (fagmodeller).
type Valgt = { id: string; navn: string; fil?: File; pm?: ProsjektModell };
const erIfcNavn = (n: string) => n.toLowerCase().endsWith(".ifc");

export default function Modellviser() {
  const [enkel, setEnkel] = useState(false); // ikke byggekunde: bare visningen
  useEffect(() => { api("/kunde-auth/meg").then((r) => (r.ok ? r.json() : null)).then((k) => setEnkel(!!k && !["bygg", "unik"].includes(String(k.type)))).catch(() => {}); }, []);
  const [valgte, setValgte] = useState<Valgt[]>([]);
  const [modeller, setModeller] = useState<ProsjektModell[]>([]);
  const [ifc, setIfc] = useState<IfcTilgang | null>(null); const [valgtEid, setValgtEid] = useState<number | null>(null);
  useEffect(() => { api("/modell-eksport/modeller").then((r) => (r.ok ? r.json() : [])).then((l) => setModeller(Array.isArray(l) ? l : [])).catch(() => {}); }, []);
  const kildeNavn = valgte.length === 1 ? (valgte[0].pm ? `${valgte[0].pm.nummer ? `${valgte[0].pm.nummer} ` : ""}${valgte[0].pm.prosjekt} – ${valgte[0].pm.bygg}` : valgte[0].navn)
    : valgte.length > 1 ? `${valgte.length} modeller (${valgte.map((v) => v.navn.replace(/\.ifc$/i, "")).join(", ")})` : "";
  const kilder: Kilde3D[] = valgte.map((v) => (v.pm ? { navn: v.navn, url: `${API_URL}/prosjekt-lokasjoner/bygg/${v.pm.byggId}/modell` } : { navn: v.navn, fil: v.fil }));
  const nokkel = valgte.map((v) => v.id).join("§");
  const [over, setOver] = useState(false);
  const [feil, setFeil] = useState("");
  const [nylige, setNylige] = useState<Nylig[]>([]);
  const [str, setStr] = useState<{ b: number; h: number }>(() => { try { return JSON.parse(localStorage.getItem("modellviser_storrelse") ?? "") ?? { b: 100, h: 80 }; } catch { return { b: 100, h: 80 }; } });
  const rot = useRef<HTMLDivElement>(null);
  // IFC: modell og tabeller deler vinduet (ved siden av hverandre på brede skjermer, ellers over/under) – skillet kan dras
  const erIfc = valgte.length > 0 && valgte.every((v) => erIfcNavn(v.navn));
  const splitRef = useRef<HTMLDivElement>(null); const [splitH, setSplitH] = useState(600);
  const [side, setSide] = useState<boolean | null>(() => { const x = localStorage.getItem("modellviser_side"); return x == null ? null : x === "1"; });
  const [bredSkjerm, setBredSkjerm] = useState(() => window.innerWidth >= 1500); const sideVed = side ?? bredSkjerm;
  const [andel, setAndel] = useState<number>(() => Number(localStorage.getItem("modellviser_andel")) || 58);
  // Mengder og materialer tar mye plass – vises bare når man ber om det (valget huskes)
  const [tabeller, setTabeller] = useState(() => localStorage.getItem("modellviser_tabeller") === "1");
  useEffect(() => {
    const m = () => { const t = (splitRef.current?.getBoundingClientRect().top ?? 150) + window.scrollY; setSplitH(Math.max(420, window.innerHeight - t - 16)); setBredSkjerm(window.innerWidth >= 1500); };
    m(); window.addEventListener("resize", m); return () => window.removeEventListener("resize", m);
  }, [erIfc, nokkel]);
  const draSkille = (e: React.PointerEvent) => {
    e.preventDefault(); const r = splitRef.current!.getBoundingClientRect();
    const flytt = (ev: PointerEvent) => { const a = sideVed ? ((ev.clientX - r.left) / r.width) * 100 : ((ev.clientY - r.top) / r.height) * 100; setAndel(Math.min(90, Math.max(10, a))); };
    const slipp = () => { window.removeEventListener("pointermove", flytt); window.removeEventListener("pointerup", slipp); setAndel((a) => { localStorage.setItem("modellviser_andel", String(Math.round(a))); return a; }); };
    window.addEventListener("pointermove", flytt); window.addEventListener("pointerup", slipp);
  };
  const [venstre, setVenstre] = useState(0);
  useEffect(() => { const m = () => setVenstre(Math.round(rot.current?.getBoundingClientRect().left ?? 0)); m(); window.addEventListener("resize", m); return () => window.removeEventListener("resize", m); }, []);
  const tilgjengelig = () => Math.max(300, window.innerWidth - venstre - 40);
  const breddeCss = `calc((100vw - ${venstre}px - 40px) * ${str.b / 100})`;
  const oppdater = () => hentNylige().then(setNylige).catch(() => setNylige([]));
  useEffect(() => { oppdater(); }, []);
  // IFC legges til det som er åpent (flere fagmodeller); andre filtyper erstatter. «Velg fil» erstatter alltid.
  const leggTil = (nye: Valgt[], erstatt: boolean) => {
    if (!nye.length) return; setFeil(""); setIfc(null); setValgtEid(null);
    setValgte((gml) => { const ifcAlle = nye.every((v) => erIfcNavn(v.navn)); const ny = !erstatt && ifcAlle && gml.length && gml.every((v) => erIfcNavn(v.navn)) ? [...gml, ...nye.filter((v) => !gml.some((g) => g.id === v.id))] : ifcAlle ? nye : [nye[0]]; return ny; });
  };
  const velgFiler = (l: FileList | File[] | null | undefined, erstatt: boolean) => {
    const filer = [...(l ?? [])]; const ikke = filer.filter((f) => !er3d(f.name));
    if (ikke.length) { setFeil(`«${ikke[0].name}» er ikke en 3D-fil (${MODELL_TYPER.join(", ")})`); return; }
    filer.forEach((f) => lagreNylig(f).then(oppdater).catch(() => {}));
    leggTil(filer.map((f) => ({ id: `fil|${f.name}|${f.size}|${f.lastModified}`, navn: f.name, fil: f })), erstatt);
  };
  const fjern = (id: string) => { setIfc(null); setValgtEid(null); setValgte((l) => l.filter((v) => v.id !== id)); };
  const apneNylig = (n: Nylig) => velgFiler([new File([n.blob], n.navn, { lastModified: Number(n.id.split("|")[2]) || Date.now() })], false);
  // Dra i kanten (eller hjørnet) for å endre størrelsen, som i Filer
  const dra = (e: React.PointerEvent, hvilken: "b" | "h" | "bh") => {
    e.preventDefault(); e.stopPropagation();
    const bredde = tilgjengelig();
    const start = { x: e.clientX, y: e.clientY, ...str };
    const flytt = (ev: PointerEvent) => {
      const b = hvilken === "h" ? start.b : Math.min(100, Math.max(30, start.b + ((ev.clientX - start.x) / bredde) * 100));
      const h = hvilken === "b" ? start.h : Math.min(100, Math.max(30, start.h + ((ev.clientY - start.y) / window.innerHeight) * 100));
      setStr({ b, h });
    };
    const slipp = () => { window.removeEventListener("pointermove", flytt); window.removeEventListener("pointerup", slipp); setStr((s) => { localStorage.setItem("modellviser_storrelse", JSON.stringify(s)); return s; }); };
    window.addEventListener("pointermove", flytt); window.addEventListener("pointerup", slipp);
  };
  const NyligListe = ({ kompakt }: { kompakt?: boolean }) => nylige.length === 0 ? null : (
    <div className="card" style={{ marginTop: kompakt ? 0 : 16, padding: 12, width: valgte.length ? breddeCss : undefined, maxWidth: "none", boxSizing: "border-box" }}>
      <b style={{ fontSize: 14 }}>Nylig åpnet</b>
      <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
        {nylige.map((n) => (
          <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <button className="secondary" style={{ flex: 1, textAlign: "left", padding: "4px 8px", fontWeight: valgte.some((v) => v.navn === n.navn) ? 700 : 400 }} onClick={() => apneNylig(n)} title={erIfcNavn(n.navn) && erIfc ? "Legg til i visningen" : "Åpne igjen"}>🧊 {n.navn}</button>
            <span style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{mb(n.storrelse)} · {new Date(n.apnet).toLocaleString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            <button className="secondary" style={{ padding: "2px 8px", fontSize: 12 }} title="Fjern fra lista" onClick={() => fjernNylig(n.id).then(oppdater)}>✕</button>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6 }}>Huskes bare i denne nettleseren (de siste {MAKS_ANTALL}) – ingenting lastes opp. Er en IFC-modell åpen, legges en IFC herfra til i visningen.</div>
    </div>
  );
  const modellEl = valgte.length ? <Modell3D key={nokkel} kilder={kilder} navn={valgte[0].navn} onIfc={setIfc} onValgtDel={setValgtEid} enkel={enkel} /> : null;
  const knapp: React.CSSProperties = { display: "inline-block", padding: "6px 12px", border: "1px solid var(--border)", borderRadius: 8, cursor: "pointer", fontWeight: 600 };
  const byttTabeller = () => { const x = !tabeller; setTabeller(x); localStorage.setItem("modellviser_tabeller", x ? "1" : "0"); };
  const byttSide = () => { const x = !sideVed; setSide(x); localStorage.setItem("modellviser_side", x ? "1" : "0"); };
  useMeny({ lukkAlle: valgte.length > 0 && (() => { setIfc(null); setValgtEid(null); setValgte([]); }), tabeller: erIfc && !enkel && byttTabeller, side: erIfc && !enkel && tabeller && byttSide });
  return (
    <div ref={rot} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); velgFiler(e.dataTransfer.files, false); }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ margin: 0 }}>3D-viser</h1>
        <label className="secondary" style={knapp} title="Åpne fil(er) – erstatter det som er åpent">
          📂 Velg fil<input type="file" multiple accept={MODELL_TYPER.join(",")} style={{ display: "none" }} onChange={(e) => { velgFiler(e.target.files, true); e.target.value = ""; }} />
        </label>
        {erIfc && <label className="secondary" style={knapp} title="Legg til en fagmodell (ARK, RIB, RIV …) i samme visning">
          ➕ Legg til modell<input type="file" multiple accept=".ifc" style={{ display: "none" }} onChange={(e) => { velgFiler(e.target.files, false); e.target.value = ""; }} />
        </label>}
        {modeller.length > 0 && <select value="" style={{ width: "auto", padding: "6px 10px" }} title="Modell fra et prosjekt (koblet til bygget i Lokasjoner)"
          onChange={(e) => { const m = modeller.find((x) => x.byggId === e.target.value); if (m) leggTil([{ id: `pm|${m.byggId}`, navn: m.fil.split("/").pop() ?? m.fil, pm: m }], false); }}>
          <option value="">🏗️ {erIfc ? "Legg til modell fra prosjekt …" : "Modell fra prosjekt …"}</option>
          {modeller.map((m) => <option key={m.byggId} value={m.byggId}>{m.nummer ? `${m.nummer} ` : ""}{m.prosjekt} – {m.bygg}</option>)}
        </select>}
        {erIfc && !enkel && <button className="secondary" style={{ padding: "6px 12px" }} title="Mengder, materialer, dør- og vindusskjema og kontroll"
          onClick={byttTabeller}>{tabeller ? "✕ Skjul mengder og materialer" : "📊 Vis mengder og materialer"}</button>}
        {erIfc && !enkel && tabeller && <button className="secondary" style={{ padding: "6px 12px" }} title="Bytt mellom tabellene ved siden av eller under modellen"
          onClick={byttSide}>{sideVed ? "⇅ Tabeller under" : "⇆ Tabeller ved siden"}</button>}
        {feil && <span style={{ color: "#dc2626", fontSize: 13 }}>{feil}</span>}
      </div>
      {valgte.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8, fontSize: 13 }}>
        {valgte.map((v) => <span key={v.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 4px 3px 10px", border: "1px solid var(--border)", borderRadius: 999 }}>
          {v.pm ? "🏗️" : "🧊"} {v.navn}{v.fil ? <span style={{ color: "var(--text-muted)" }}>{mb(v.fil.size)}</span> : null}
          <button className="secondary" style={{ padding: "0 7px", fontSize: 12, borderRadius: 999 }} title="Fjern fra visningen" onClick={() => fjern(v.id)}>✕</button></span>)}
        {valgte.length > 1 && <span style={{ color: "var(--text-muted)", alignSelf: "center" }}>Alle modellene lastes på nytt når en legges til eller fjernes.</span>}
      </div>}
      {valgte.length && erIfc && !enkel ? (
        <>
          <div ref={splitRef} style={{ display: "flex", flexDirection: sideVed ? "row" : "column", height: splitH, width: `calc(100vw - ${venstre}px - 40px)`, maxWidth: "none" }}>
            <div style={{ position: "relative", flex: `0 0 ${tabeller ? andel : 100}%`, minWidth: 0, minHeight: 0, borderRadius: 8, overflow: "hidden", outline: over ? "3px dashed #3b82f6" : "none" }}>{modellEl}</div>
            <div onPointerDown={draSkille} title="Dra for å endre fordelingen mellom modell og tabeller" style={{ display: tabeller ? "flex" : "none", flex: "0 0 12px", cursor: sideVed ? "col-resize" : "row-resize", alignItems: "center", justifyContent: "center", touchAction: "none" }}>
              <div style={{ width: sideVed ? 4 : 48, height: sideVed ? 48 : 4, borderRadius: 2, background: "var(--border)" }} />
            </div>
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: tabeller ? "flex" : "none", flexDirection: "column" }}>
              {ifc ? <IfcTabeller t={ifc} kilde={kildeNavn} valgtEid={valgtEid} fyll byggId={valgte.length === 1 ? valgte[0].pm?.byggId : undefined} fil={valgte.length === 1 ? valgte[0].fil : undefined} />
                : <div className="card" style={{ flex: 1, margin: 0, maxWidth: "none", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>Mengder, dør- og vindusskjema og kontroll kommer når modellene er lest inn …</div>}
            </div>
          </div>
          <NyligListe />
        </>
      ) : valgte.length ? (
        <>
          <div style={{ position: "relative", width: breddeCss, maxWidth: "none", height: `${str.h}vh`, minHeight: 320, borderRadius: 8, overflow: "hidden", outline: over ? "3px dashed #3b82f6" : "none" }}>
            {modellEl}
            <div onPointerDown={(e) => dra(e, "b")} title="Dra for å endre bredden" style={{ position: "absolute", top: 0, right: 0, width: 10, height: "100%", cursor: "ew-resize", zIndex: 5 }} />
            <div onPointerDown={(e) => dra(e, "h")} title="Dra for å endre høyden" style={{ position: "absolute", left: 0, bottom: 0, height: 10, width: "100%", cursor: "ns-resize", zIndex: 5 }} />
            <div onPointerDown={(e) => dra(e, "bh")} title="Dra for å endre størrelsen" style={{ position: "absolute", right: 0, bottom: 0, width: 18, height: 18, cursor: "nwse-resize", zIndex: 6, background: "linear-gradient(135deg, transparent 50%, rgba(255,255,255,.6) 50%)", borderBottomRightRadius: 8 }} />
          </div>
          <NyligListe />
        </>
      ) : (
        <>
          <div style={{ height: nylige.length ? "45vh" : "calc(100vh - 150px)", minHeight: 260, border: `3px dashed ${over ? "#3b82f6" : "var(--border)"}`, borderRadius: 12, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, color: "var(--text-muted)", background: over ? "rgba(59,130,246,0.06)" : "transparent" }}>
            <div style={{ fontSize: 48 }}>🧊</div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>Dra en eller flere 3D-filer hit</div>
            <div style={{ fontSize: 13 }}>IFC, STL, OBJ, GLB/GLTF eller 3MF · filene leses bare i nettleseren og lastes ikke opp</div>
            <div style={{ fontSize: 13 }}>Flere IFC-filer (ARK, RIB, RIV …) vises sammen – med mengder, dør- og vindusskjema og kollisjonskontroll</div>
          </div>
          <NyligListe />
        </>
      )}
    </div>
  );
}

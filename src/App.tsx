// ViddeModel: portalens 3D-viser (Modellviser) i eget vindu. Toppen har innlogging til MTN-reg, språk og tema.
import { useEffect, useRef, useState } from "react";
import logo from "./logo.png";
import hoveSort from "./hove-logo-sort.png";
import hoveHvit from "./hove-logo-hvit.png";
import Modellviser from "./pages/Modellviser";
import { MtnInnlogging } from "./components/MtnInnlogging";
import { UpdateBanner, type UpdateInfo } from "./components/UpdateBanner";
import { SPRAK_LISTE, settSprak, useSprak } from "./sprak";
import { useMeny } from "./meny";

const nm = () => (window as any).nordmodel;
type FilInn = { navn: string; data: Uint8Array; sist: number };
type Bruker = { navn?: string; kunde?: { navn?: string } } | null;

export function App() {
  const [tema, setTema] = useState<string>(document.documentElement.dataset.theme || "dark");
  const byttTema = () => { const ny = tema === "light" ? "dark" : "light"; localStorage.setItem("nordmodel.tema", ny); document.documentElement.dataset.theme = ny; setTema(ny); };
  const sprak = useSprak();
  const [bruker, setBruker] = useState<Bruker>(null); const [innlogget, setInnlogget] = useState(false);
  const [visInnlogging, setVisInnlogging] = useState(false); const [visKonto, setVisKonto] = useState(false);
  const [nokkel, setNokkel] = useState(0); // laster viseren på nytt etter inn-/utlogging (prosjektmodeller og kalkyler)
  const status = async () => { const s = await nm().mtn.status(); setInnlogget(!!s.connected); setBruker(s.user ?? null); };
  useEffect(() => { status(); nm().mtn.onLoggedOut(() => { setInnlogget(false); setBruker(null); setNokkel((n) => n + 1); }); }, []);

  // Filer fra PC-en (Åpne-knappen, dobbeltklikk på en .ifc-fil): legges inn i viseren som om de ble dratt inn
  const viser = useRef<HTMLDivElement>(null);
  const leggInn = (l: FilInn[]) => {
    if (!l?.length || !viser.current) return;
    const dt = new DataTransfer(); for (const f of l) dt.items.add(new File([f.data as BlobPart], f.navn, { lastModified: f.sist }));
    const mal = viser.current.firstElementChild; if (!mal) return;
    mal.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  };
  useEffect(() => { nm().startfiler().then((l: FilInn[]) => setTimeout(() => leggInn(l), 300)); nm().onFiler((l: FilInn[]) => leggInn(l)); }, []);
  const aapne = async () => leggInn(await nm().aapne());

  const [update, setUpdate] = useState<UpdateInfo | null>(null); const [prog, setProg] = useState<number | null>(null);
  useEffect(() => { nm().update.onAvailable((i: UpdateInfo) => setUpdate(i)); nm().update.onProgress((p: number) => setProg(p)); }, []);
  const installer = async () => {
    setProg(0);
    try { const r = await nm().update.install();
      if (r?.how === "opened") alert("Installasjonen er startet. Følg veiledningen, og start ViddeModel på nytt etterpå.");
      else if (r?.how === "appimage") alert("Den nye versjonen ligger i Nedlastinger. Start den derfra.");
      else if (r?.file) alert("Filen er lastet ned til Nedlastinger. Dobbeltklikk den for å installere.");
      setUpdate(null);
    } catch { alert("Kunne ikke laste ned oppdateringen."); }
    setProg(null);
  };

  const loggUt = async () => { await nm().mtn.logout(); setVisKonto(false); setInnlogget(false); setBruker(null); setNokkel((n) => n + 1); };
  useMeny({ aapne, tema: byttTema, loggInn: !innlogget && (() => setVisInnlogging(true)), loggUt: innlogget && loggUt });

  return (
    <div className="nm-skall">
      <div className="nm-topp">
        <img src={logo} alt="" className="nm-logo" /><b>ViddeModel</b>
        <button className="secondary" onClick={aapne}>📂 Åpne modell</button>
        <span className="nm-rom" />
        {innlogget
          ? <button className="secondary" onClick={() => setVisKonto(true)} title="MTN-reg">✓ {bruker?.navn || "MTN-reg"}{bruker?.kunde?.navn ? ` · ${bruker.kunde.navn}` : ""}</button>
          : <button className="secondary" onClick={() => setVisInnlogging(true)}>🔒 Logg inn med MTN-reg</button>}
        <select className="nm-sprak" value={sprak} title="Språk / Language" onChange={(e) => settSprak(e.target.value as any)}>
          {SPRAK_LISTE.map((s) => <option key={s.kode} value={s.kode}>{s.flagg} {s.navn}</option>)}
        </select>
        <button className="secondary" title="Bytt tema" onClick={byttTema}>{tema === "light" ? "☽ Mørkt" : "☀ Lyst"}</button>
      </div>
      <div className="nm-innhold" ref={viser}><Modellviser key={nokkel} /></div>
      <div className="nm-bunn"><span>Utviklet av</span><img src={tema === "light" ? hoveSort : hoveHvit} className="nm-hove" alt="Høve Automasjon & Design" /></div>

      {visInnlogging && <div className="nm-overlegg" onClick={() => setVisInnlogging(false)}>
        <div className="card nm-dialog" onClick={(e) => e.stopPropagation()}>
          <h3>Logg inn med MTN-reg</h3>
          <MtnInnlogging onInnlogget={() => { setVisInnlogging(false); status(); setNokkel((n) => n + 1); }} />
          <div className="np-dialog-knapper"><button className="secondary" onClick={() => setVisInnlogging(false)}>Lukk</button></div>
        </div>
      </div>}
      {visKonto && <div className="nm-overlegg" onClick={() => setVisKonto(false)}>
        <div className="card nm-dialog" onClick={(e) => e.stopPropagation()}>
          <h3>MTN-reg</h3>
          <p className="mtn-info">Innlogget som {bruker?.navn}{bruker?.kunde?.navn ? ` (${bruker.kunde.navn})` : ""}. Modeller fra prosjektene og kalkylene dine er tilgjengelige i viseren.</p>
          <div className="np-dialog-knapper">
            <button className="secondary" onClick={loggUt}>Logg ut</button>
            <button className="secondary" onClick={() => setVisKonto(false)}>Lukk</button>
          </div>
        </div>
      </div>}
      {update && <UpdateBanner info={update} progress={prog} onInstall={installer} onLater={() => setUpdate(null)} onSkip={() => { nm().update.skip(update.version); setUpdate(null); }} />}
    </div>
  );
}

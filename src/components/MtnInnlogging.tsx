import { useState } from "react";

const np = () => (window as any).nordmodel;
type Kunde = { kontaktId: string; kundeNavn: string };

// Innlogging med e-post og passord (samme som i portalen). Har brukeren flere kunder, velges kunden her.
export function MtnInnlogging({ onInnlogget }: { onInnlogget: () => void }) {
  const [epost, setEpost] = useState(""); const [passord, setPassord] = useState("");
  const [kunder, setKunder] = useState<{ liste: Kunde[]; valgToken: string } | null>(null);
  const [busy, setBusy] = useState(false); const [feil, setFeil] = useState("");
  async function loggInn(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setFeil("");
    const r = await np().mtn.login(epost.trim(), passord); setBusy(false);
    if (r?.feil) { setFeil(r.feil); return; }
    setPassord("");
    if (r?.velg) { setKunder({ liste: r.velg, valgToken: r.valgToken }); return; }
    onInnlogget();
  }
  async function velg(k: Kunde) {
    if (!kunder) return; setBusy(true); setFeil("");
    const r = await np().mtn.chooseCustomer(k.kontaktId, kunder.valgToken); setBusy(false);
    if (r?.feil) { setFeil(r.feil); setKunder(null); return; }
    onInnlogget();
  }
  if (kunder) return (
    <>
      <p className="mtn-info">Du har tilgang til flere kunder. Velg hvilken ViddeModel skal kobles til:</p>
      {feil && <p className="mtn-feil">{feil}</p>}
      <div className="mtn-liste">
        {kunder.liste.map((k) => <div key={k.kontaktId} className="c-row static"><div style={{ flex: 1, minWidth: 0 }}>{k.kundeNavn}</div><button className="np-knapp" disabled={busy} onClick={() => velg(k)}>Velg</button></div>)}
      </div>
    </>
  );
  return (
    <form onSubmit={loggInn} className="mtn-skjema">
      <p className="mtn-info">Logg inn med samme e-post og passord som i MTN-reg-portalen. PC-en blir koblet til portalen, og koblingen kan fjernes i portalen under Min profil.</p>
      <label>E-post<input type="email" autoFocus required value={epost} onChange={(e) => setEpost(e.target.value)} /></label>
      <label>Passord<input type="password" required value={passord} onChange={(e) => setPassord(e.target.value)} /></label>
      {feil && <p className="mtn-feil">{feil}</p>}
      <div className="np-dialog-knapper"><button type="submit" className="primary" disabled={busy}>{busy ? "Logger inn …" : "Logg inn"}</button></div>
    </form>
  );
}


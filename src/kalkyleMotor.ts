// Kalkyle for byggebransjen: datamodell og utregning (brukes av kalkylesiden og av 3D-viseren).
// En post: mengde × (1 + svinn) × (timer × timesats + materiell + UE + utstyr per enhet), hver kategori med sitt påslag.
// Grupper (overskrifter) summerer postene under seg (lavere i strukturen, som i fremdriftsplanen).
// Kilde i 3D-modellen: utvalget (felt = overskrift, nokkel = feltet i modellen) og mengden. forrige = mengden før siste oppdatering fra modellen (vises som endring til den er kvittert).
export type Kilde3d = { modell: string; byggId?: string; faktor?: number; lag?: string; utvalg: { felt: string; nokkel?: string; verdi: string }[]; mengdeFelt: string; mengdeNavn: string; mengde: number; hentet: string; forrige?: number | null; endret?: string | null };
export type Post = { id: string; niva: number; gruppe?: boolean; linjer?: Linje[]; kode: string; ns3420?: string; tekst: string; enhet: string; mengde: number | null; svinn: number;
  timerPerEnhet: number; materiellPerEnhet: number; uePerEnhet: number; utstyrPerEnhet: number; merknad?: string; kilde3d?: Kilde3d | null; ns3459Id?: string | null; oppskriftId?: string | null; varenr?: string | null; liste?: string | null; forbruk?: number | null;
  sone?: string | null; co2PerEnhet?: number | null;
  // fradrag: elementet er netto – brutto (formel eller «brutto») minus mengden til postene med disse id-ene (f.eks. vinduer fra veggen)
  // element: en gruppe med egen mengde (f.eks. «YV 148+48 m²»), postene under regnes per enhet av elementet (perElement). formel: mengden som regnestykke.
  // ifc: objektene i modellen elementet gjelder (GlobalId) og navnet i modellen. dim: dimensjon. linjer: varer og arbeid posten er bygd opp av.
  kildePdf?: KildePdf | null; element?: boolean; fradrag?: string[] | null; brutto?: number | null; formel?: string | null; perElement?: number | null; fag?: string | null; fase?: number | null; fraMal?: string | null; ifc?: { ref?: string; guider: string[] } | null; dim?: string | null }; // sone: etasje eller område (fordeling per sone); co2PerEnhet: kg CO₂e per enhet (klimagass)
// kildePdf: posten er laget av mål i en tegning (PDF lagret med kalkylen) – gruppene i tegningen og eventuelt siden (0 = første)
export type KildePdf = { tegning: string; grupper: string[]; side?: number | null; maal?: "areal" | "vegg" | "lengde" | "antall" | null }; // maal: hvilket mål i gruppen linja er
export type Struktur = "ns3451" | "ns3420" | "begge" | "egen";
export type KalkyleData = { prisbok?: string | null; struktur: Struktur; timesats: number; paslag: { arbeid: number; materiell: number; ue: number; utstyr: number };
  rigg: number; risiko: number; fortjeneste: number; mva: number; bta: number | null; poster: Post[]; tilbud?: Tilbud | null; tidstillegg?: number | null; kilde?: string | null; arealer?: ArealSone[] | null; btaGrunnlag?: BtaGrunnlag | null;
  egenskaper?: Record<string, string> | null; byggtype?: string | null; kontroll?: Kontroll | null;
  endringer?: { kilde: string; dato: string; poster: Record<string, string[]>; slettet?: string[] } | null }; // endringer: postene som er tatt inn fra en annen versjon (📥 Oppdater fra fil) – merkes ✎ til de fjernes
// Tilbudsbrevet til kunden (lagres med kalkylen)
export type Tilbud = { nr: string; dato: string; gyldig: string; kunde: string; adresse: string; kontakt: string; epost: string; prosjekt: string; innledning: string; omfang: string;
  visning: "hovedgrupper" | "grupper" | "alle" | "poster" | "sum"; inklMva: boolean; forbehold: string; betingelser: string; opsjoner: { tekst: string; belop: number }[]; avslutning: string; underskrift: string; tittel: string;
  visEnhetspris?: boolean; regning?: { vis: boolean; rader: { tekst: string; pris: number; enhet: string }[] } | null }; // à-pris i «Alle poster» (standard på); priser for regningsarbeid
export type Beregnet = { timer: number; arbeid: number; materiell: number; ue: number; utstyr: number; sum: number; mengdeMedSvinn: number; co2: number };

export const nyId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const tomPost = (niva = 0, gruppe = false): Post => ({ id: nyId(), niva, gruppe, kode: "", tekst: gruppe ? "Ny gruppe" : "", enhet: "m²", mengde: gruppe ? null : 0, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0 });
export const tomKalkyle = (struktur: Struktur): KalkyleData => ({ struktur, timesats: 650, paslag: { arbeid: 0, materiell: 10, ue: 5, utstyr: 0 }, rigg: 8, risiko: 3, fortjeneste: 7, mva: 25, bta: null,
  poster: struktur === "ns3451" || struktur === "begge" ? ns3451Mal() : [] });

// NS 3451 bygningsdelstabellen: hovedgrupper og bygningsdeler (to siffer)
export const NS3451: [string, string][] = [
  ["2", "Bygning"], ["21", "Grunn og fundamenter"], ["22", "Bæresystemer"], ["23", "Yttervegger"], ["24", "Innervegger"], ["25", "Dekker"], ["26", "Yttertak"], ["27", "Fast inventar"], ["28", "Trapper, balkonger m.m."], ["29", "Andre bygningsmessige deler"],
  ["3", "VVS-installasjoner"], ["31", "Sanitær"], ["32", "Varme"], ["33", "Brannslukking"], ["34", "Gass og trykkluft"], ["35", "Prosesskjøling"], ["36", "Luftbehandling"], ["37", "Komfortkjøling"], ["38", "Vannbehandling"], ["39", "Andre VVS-installasjoner"],
  ["4", "Elkraft"], ["41", "Basisinstallasjoner for elkraft"], ["42", "Høyspent forsyning"], ["43", "Lavspent forsyning"], ["44", "Lys"], ["45", "Elvarme"], ["46", "Reservekraft"], ["49", "Andre elkraftinstallasjoner"],
  ["5", "Tele og automatisering"], ["51", "Basisinstallasjoner for tele og automatisering"], ["52", "Integrert kommunikasjon"], ["53", "Telefoni og personsøking"], ["54", "Alarm- og signalsystemer"], ["55", "Lyd- og bildesystemer"], ["56", "Automatisering"], ["57", "Instrumentering"], ["59", "Andre installasjoner for tele og automatisering"],
  ["6", "Andre installasjoner"], ["61", "Prefabrikkerte rom"], ["62", "Person- og varetransport"], ["63", "Transportanlegg for småvarer"], ["64", "Sceneteknisk utstyr"], ["65", "Avfall og støvsuging"], ["66", "Fastmontert spesialutrustning"], ["67", "Løs spesialutrustning"], ["69", "Andre tekniske installasjoner"],
  ["7", "Utendørs"], ["71", "Bearbeidet terreng"], ["72", "Utendørs konstruksjoner"], ["73", "Utendørs VVS"], ["74", "Utendørs elkraft"], ["75", "Utendørs tele og automatisering"], ["76", "Veier og plasser"], ["77", "Parker og hager"], ["78", "Utendørs infrastruktur"], ["79", "Andre utendørs anlegg"],
];
export function ns3451Mal(): Post[] { return NS3451.map(([k, t]) => ({ ...tomPost(k.length === 1 ? 0 : 1, true), kode: k, tekst: t })); }
export const ENHETER = ["m²", "m", "m³", "stk", "kg", "tonn", "t", "RS", "lm", "pakke"];

const tall = (x: unknown) => { const n = Number(x); return isFinite(n) ? n : 0; };
export function beregnPost(p: Post, d: KalkyleData): Beregnet {
  const m = tall(p.mengde) * (1 + tall(p.svinn) / 100);
  const timer = m * tall(p.timerPerEnhet) * (1 + tall(d.tidstillegg) / 100); // tidstillegget (%) gjelder alle timer
  const arbeid = timer * tall(d.timesats) * (1 + tall(d.paslag.arbeid) / 100);
  const materiell = m * tall(p.materiellPerEnhet) * (1 + tall(d.paslag.materiell) / 100);
  const ue = m * tall(p.uePerEnhet) * (1 + tall(d.paslag.ue) / 100);
  const utstyr = m * tall(p.utstyrPerEnhet) * (1 + tall(d.paslag.utstyr) / 100);
  return { timer, arbeid, materiell, ue, utstyr, sum: arbeid + materiell + ue + utstyr, mengdeMedSvinn: m, co2: m * tall(p.co2PerEnhet) };
}
// Summer for alle rader: en gruppe får summen av radene under seg (til neste rad på samme eller høyere nivå)
export function beregnAlle(d0: KalkyleData): Beregnet[] {
  const d = medMengder(d0);
  const r = d.poster.map((p) => (p.gruppe ? { timer: 0, arbeid: 0, materiell: 0, ue: 0, utstyr: 0, sum: 0, mengdeMedSvinn: 0, co2: 0 } : beregnPost(p, d)));
  for (let i = d.poster.length - 1; i >= 0; i--) {
    const p = d.poster[i]; if (!p.gruppe) continue;
    for (let j = i + 1; j < d.poster.length && d.poster[j].niva > p.niva; j++) {
      if (d.poster[j].gruppe) continue; // undergrupper telles via postene sine
      const b = r[j]; r[i] = { timer: r[i].timer + b.timer, arbeid: r[i].arbeid + b.arbeid, materiell: r[i].materiell + b.materiell, ue: r[i].ue + b.ue, utstyr: r[i].utstyr + b.utstyr, sum: r[i].sum + b.sum, mengdeMedSvinn: 0, co2: r[i].co2 + b.co2 };
    }
  }
  return r;
}
export function totaler(d: KalkyleData) {
  const r = beregnAlle(d); const poster = d.poster.map((p, i) => ({ p, b: r[i] })).filter((x) => !x.p.gruppe);
  const sum = (f: keyof Beregnet) => poster.reduce((n, x) => n + x.b[f], 0);
  const direkte = sum("sum"); const rigg = direkte * tall(d.rigg) / 100; const risiko = (direkte + rigg) * tall(d.risiko) / 100;
  const fortjeneste = (direkte + rigg + risiko) * tall(d.fortjeneste) / 100; const eksMva = direkte + rigg + risiko + fortjeneste; const mva = eksMva * tall(d.mva) / 100;
  return { rader: r, timer: sum("timer"), arbeid: sum("arbeid"), materiell: sum("materiell"), ue: sum("ue"), utstyr: sum("utstyr"), direkte, rigg, risiko, fortjeneste, eksMva, mva, inklMva: eksMva + mva,
    perBta: d.bta ? eksMva / d.bta : null, topp: [...poster].sort((a, b) => b.b.sum - a.b.sum).slice(0, 10),
    co2: sum("co2"), co2PerBta: d.bta ? sum("co2") / d.bta : null,
    // Per sone (etasje eller område): direkte kostnad, timer og klimagass for postene med sone
    soner: [...poster.reduce((m, x) => { const k = (x.p.sone ?? "").trim() || "(uten sone)"; const v = m.get(k) ?? { sone: k, sum: 0, timer: 0, co2: 0, poster: 0 }; v.sum += x.b.sum; v.timer += x.b.timer; v.co2 += x.b.co2; v.poster++; m.set(k, v); return m; }, new Map<string, { sone: string; sum: number; timer: number; co2: number; poster: number }>()).values()].sort((a, b) => a.sone.localeCompare(b.sone, "nb", { numeric: true })) };
}
export const kr = (n: number) => `${Math.round(n).toLocaleString("nb-NO")} kr`;
export const t1 = (n: number, d = 1) => n.toLocaleString("nb-NO", { maximumFractionDigits: d });

// ---------- Prisbibliotek: firmaets oppskrifter (priser per enhet, gjerne bygd opp av linjer) ----------
export type LinjeType = "arbeid" | "materiell" | "ue" | "utstyr";
export type Linje = { id: string; type: LinjeType; tekst: string; mengde: number; enhet: string; pris: number; dim?: string | null; formel?: string | null; varenr?: string; liste?: string; co2?: number | null; kapp?: number; mal?: { type: "stender" | "cc" | "kledning" | "tmk" | "plate" | "pakke"; cc?: number; vegghoyde?: number; medSvill?: boolean; dekk?: number | null; overlapp?: number } | null }; // kapp: % på linjen; mal: forbruket regnes fra varenavnet // co2: kg CO₂e per enhet av linjen // varenr/liste: hentet fra en prisliste // mengde per enhet av oppskriften; pris per enhet av linjen (arbeid: timer, pris ignoreres)
export type Oppskrift = { id: string; kategori: string; navn: string; kode: string; ns3420?: string; enhet: string; svinn: number;
  timerPerEnhet: number; materiellPerEnhet: number; uePerEnhet: number; utstyrPerEnhet: number; merknad?: string; linjer?: Linje[]; endret?: string; co2PerEnhet?: number | null };
export type Svinnregel = { ord: string; prosent: number }; // svinn i % for poster der navnet inneholder ordet
// Svinn fra tabellen: regelen med lengst ord som finnes i postens navn
export function svinnFor(tekst: string, regler: Svinnregel[] | undefined): number | null { const t = String(tekst ?? "").toLowerCase(); let best: Svinnregel | null = null; for (const r of regler ?? []) { const o = String(r.ord ?? "").trim().toLowerCase(); if (o && t.includes(o) && (!best || o.length > best.ord.trim().length)) best = r; } return best ? Number(best.prosent) || 0 : null; }
export type Bibliotek = { svinn?: Svinnregel[]; oppskrifter: Oppskrift[]; koblinger?: Record<string, string>; elementer?: ElementMal[]; tidsfaktorer?: { navn: string; prosent: number }[]; sjekkliste?: { grunnlag: string[]; punkter: { del: string; tekst: string }[] } | null; oppsett?: KalkyleOppsett | null };
// Standard oppsett for nye kalkyler (fra en kalkyle: «💾 Standard for nye kalkyler» under Påslag og oppsett)
export type KalkyleOppsett = { timesats: number; paslag: { arbeid: number; materiell: number; ue: number; utstyr: number }; rigg: number; risiko: number; fortjeneste: number; mva: number; tidstillegg: number; byggtype: string | null }; // koblinger: postnavn → oppskrift (det biblioteket har lært)
// Med linjer regnes prisene per enhet ut fra dem; uten linjer brukes tallene som står på oppskriften
export function perEnhet(o: Oppskrift) {
  if (!o.linjer?.length) return { timerPerEnhet: tall(o.timerPerEnhet), materiellPerEnhet: tall(o.materiellPerEnhet), uePerEnhet: tall(o.uePerEnhet), utstyrPerEnhet: tall(o.utstyrPerEnhet) };
  const s = (t: LinjeType) => o.linjer!.filter((l) => l.type === t).reduce((n, l) => n + tall(l.mengde) * (t === "arbeid" ? 1 : (1 + tall(l.kapp) / 100) * tall(l.pris)), 0); // kapp % per linje
  return { timerPerEnhet: s("arbeid"), materiellPerEnhet: s("materiell"), uePerEnhet: s("ue"), utstyrPerEnhet: s("utstyr") };
}
// Klimagass per enhet av oppskriften: fra linjene (mengde × kg CO₂e) når de har tall, ellers tallet på oppskriften
export function co2PerEnhet(o: Oppskrift): number | null { const l = (o.linjer ?? []).filter((x) => x.co2 != null); return l.length ? l.reduce((n, x) => n + tall(x.mengde) * (1 + tall(x.kapp) / 100) * tall(x.co2), 0) : o.co2PerEnhet ?? null; }
export const tomOppskrift = (): Oppskrift => ({ id: nyId(), kategori: "", navn: "", kode: "", enhet: "m²", svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, linjer: [] });

export const tomtTilbud = (navn: string, firma: string): Tilbud => { const d = new Date(); const g = new Date(d.getTime() + 30 * 864e5); const iso = (x: Date) => x.toISOString().slice(0, 10);
  return { nr: "", dato: iso(d), gyldig: iso(g), kunde: "", adresse: "", kontakt: "", epost: "", prosjekt: navn, tittel: "Tilbud", innledning: "Vi takker for forespørselen og har gleden av å gi følgende tilbud:",
    omfang: "", visning: "hovedgrupper", inklMva: false, opsjoner: [],
    forbehold: "Tilbudet forutsetter fri og ryddig adkomst til byggeplassen.\nArbeider som ikke er beskrevet, utføres etter regning.\nVi tar forbehold om prisendringer på materialer fra leverandør etter tilbudets gyldighet.",
    betingelser: "Tilbudet bygger på NS 8406 (forenklet norsk bygge- og anleggskontrakt).\nBetaling: 14 dager netto etter faktura. Fakturering etter fremdrift.", avslutning: "Vi håper tilbudet er av interesse og ser frem til et godt samarbeid.", underskrift: firma }; };

// ---------- Mengdeformler og elementer ----------
// Regnestykke i mengdefeltet: + − × ÷ og parenteser, komma eller punktum som desimaltegn, f.eks. 2,8*(9*2+18*2).
// OPP(x) runder opp til helt tall, NED(x) ned, AVRUND(x;n) til n desimaler. «#ROUNDUPRESULT» foran (fra SmartKalk) = svaret rundes opp.
// Henvisning til en annen post (som en celle i Excel): {id} i regnestykket = mengden på den posten. Vises som [tekst] i feltet.
export function regnFormel(f: string | null | undefined, ref?: (id: string) => number | null | undefined): number | null {
  let s = String(f ?? "").trim(); if (!s) return null; let opp = false;
  const refs: string[] = []; s = s.replace(/\{([A-Za-z0-9_-]{4,40})\}/g, (_m, id: string) => `{${refs.push(id) - 1}}`);
  if (/^#ROUNDUPRESULT/i.test(s)) { opp = true; s = s.replace(/^#ROUNDUPRESULT/i, ""); }
  s = s.replace(/^=/, "").replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").toUpperCase();
  if (!s || s.length > 500) return null; let i = 0;
  const feil = () => { throw new Error("formel"); };
  const tallV = (): number => { const m = /^\d+(?:[.,]\d+)?/.exec(s.slice(i)); if (!m) return feil(); i += m[0].length; return Number(m[0].replace(",", ".")); };
  const uttrykk = (): number => { let v = ledd(); while (s[i] === "+" || s[i] === "-") { const o = s[i++]; const w = ledd(); v = o === "+" ? v + w : v - w; } return v; };
  const ledd = (): number => { let v = faktor(); while (s[i] === "*" || s[i] === "/") { const o = s[i++]; const w = faktor(); v = o === "*" ? v * w : v / w; } return v; };
  const faktor = (): number => {
    if (s[i] === "-") { i++; return -faktor(); } if (s[i] === "+") { i++; return faktor(); }
    if (s[i] === "(") { i++; const v = uttrykk(); if (s[i] !== ")") feil(); i++; return v; }
    if (s[i] === "{") { const m = /^\{(\d+)\}/.exec(s.slice(i)); if (!m || !ref) return feil(); i += m[0].length; const v = ref(refs[Number(m[1])]); if (v == null || !isFinite(Number(v))) return feil(); return Number(v); }
    const fn = /^(OPP|NED|AVRUND)\(/.exec(s.slice(i));
    if (fn) { i += fn[0].length; const a = uttrykk(); let n = 0; if (s[i] === ";") { i++; n = uttrykk(); } if (s[i] !== ")") feil(); i++;
      if (fn[1] === "OPP") return Math.ceil(a - 1e-9); if (fn[1] === "NED") return Math.floor(a + 1e-9); const k = 10 ** Math.max(0, Math.min(6, Math.round(n))); return Math.round(a * k) / k; }
    return tallV();
  };
  try { let v = uttrykk(); if (i !== s.length || !isFinite(v)) return null; if (opp) v = Math.ceil(v - 1e-9); return Math.round(v * 1e6) / 1e6; } catch { return null; }
}
// Er teksten et regnestykke (og ikke bare et tall)?
export const erFormel = (f: string | null | undefined) => { const s = String(f ?? "").trim(); return !!s && !/^-?\d+(?:[.,]\d+)?$/.test(s); };
// Mengdene som følger av formlene og elementene: elementets mengde fra formelen, postene under = mengde per element-enhet × elementets mengde.
// Kalles før utregningen (og når kalkylen endres), så mengden som står på posten alltid stemmer.
export const harRef = (f: string | null | undefined) => /\{[A-Za-z0-9_-]{4,40}\}/.test(String(f ?? ""));
// Regnestykker som viser til andre poster regnes om til de står stille (en post kan vise til en som selv er regnet ut)
export function utledMengder(poster: Post[]): Post[] {
  let p = utledEn(poster); if (!poster.some((x) => harRef(x.formel))) return p;
  for (let n = 0; n < 12; n++) { const q = utledEn(p); if (q === p) break; p = q; }
  return p;
}
function utledEn(poster: Post[]): Post[] {
  const mengdeAv = new Map(poster.map((p) => [p.id, p.mengde])); const ref = (id: string) => { const v = mengdeAv.get(id); return v == null ? null : Number(v); };
  const rf = (f: string | null | undefined) => regnFormel(f, ref);
  let endret = false; const ut = poster.slice(); const stakk: { niva: number; m: number | null }[] = [];
  // Fradrag (netto): et element kan trekke fra andre elementer/poster (f.eks. vinduer fra veggen). Brutto er regnestykket eller «brutto», netto blir mengden.
  const trengs = new Set(poster.flatMap((p) => p.fradrag ?? [])); const verdi = new Map<string, number>();
  if (trengs.size) for (const p of poster) if (trengs.has(p.id)) verdi.set(p.id, p.element && !p.fradrag?.length ? rf(p.formel) ?? tall(p.mengde) : tall(p.mengde));
  for (let i = 0; i < ut.length; i++) {
    let p = ut[i]; while (stakk.length && stakk[stakk.length - 1].niva >= p.niva) stakk.pop();
    if (p.gruppe) {
      if (p.element) { const f = rf(p.formel); const br = f ?? (p.brutto != null ? tall(p.brutto) : null);
        if (p.fradrag?.length && br != null) { const n = Math.max(0, Math.round((br - p.fradrag.reduce((s, id) => s + (verdi.get(id) ?? 0), 0)) * 1e6) / 1e6); if (n !== p.mengde) { p = { ...p, mengde: n }; ut[i] = p; endret = true; } }
        else if (f != null && f !== p.mengde) { p = { ...p, mengde: f }; ut[i] = p; endret = true; } }
      stakk.push({ niva: p.niva, m: p.element ? tall(p.mengde) : null }); continue;
    }
    let el: number | null = null; for (let k = stakk.length - 1; k >= 0; k--) if (stakk[k].m != null) { el = stakk[k].m; break; }
    let ny: number | null = null; let pe: number | null = p.perElement ?? null;
    if (pe != null && el != null) { const f = rf(p.formel); if (f != null) pe = f; ny = Math.round(pe * el * 1e6) / 1e6; }
    else { const f = rf(p.formel); if (f != null) ny = f; }
    if ((ny != null && ny !== p.mengde) || pe !== (p.perElement ?? null)) { ut[i] = { ...p, ...(ny != null ? { mengde: ny } : {}), perElement: pe }; endret = true; }
  }
  return endret ? ut : poster;
}
export function medMengder(d: KalkyleData): KalkyleData { const p = utledMengder(d.poster); return p === d.poster ? d : { ...d, poster: p }; }

// ---------- Fag (håndverkerfag) på postene: til sortering, timeverk per fag og bemanning i fremdriften ----------
const FAG_ORD_GAMMEL: [RegExp, string][] = [
  [/prosjekter|kalkul|byggesøknad|ansv\.?\s*søk|prosjektled|byggeled|ferdigattest|tegning|situasjonsplan|sitplan|statiske/i, "Prosjektering og ledelse"],
  [/kjøkken|garderobe|innredning|benkeplate|hvitevare/i, "Fast bygginnredning"], // før rigg («kjøkkenkran» er ikke en kran)
  [/rigg|stillas|container|conteiner|byggjerde|brakke|frakt|kran|avfall|sikkerhetsstill/i, "Rigg og drift"],
  [/graving|drenering|tilbakefyll|fylling|masse|pukk|grøft|sprenging|planering/i, "Grunnarbeid"],
  [/betong|fundament|ringmur|støp|armering|thermomur|gulv på grunn|såle|plate på mark|l-element|avretting/i, "Betong"],
  [/\bstål|hea\s*\d|heb\s*\d|ipe\s*\d|stålbjelke|stålsøyle|sveis/i, "Stål"],
  [/\bmur|teglstein|leca|lettklinker|puss|skifer/i, "Murer"],
  [/takstein|takpapp|takfolie|shingel|takbelegg|takteks|undertak|lekter for tak|sløyfe.*tak/i, "Taktekker"],
  [/beslag|takrenne|nedløp|blikk/i, "Blikkenslager"],
  [/maling|maler|sparkel|lakk|beis|grunning|lady|flekk/i, "Maler"],
  [/parkett|gulvbelegg|vinyl|linoleum|laminat|teppe/i, "Gulvlegger"],
  [/flis|membran|våtrom|baderomspanel/i, "Flislegger"],
  [/rør|sanitær|vvs|avløp|vannrør|wc|servant|dusj|varmtvann/i, "Rørlegger"],
  [/ventilasjon|kanal|aggregat|avtrekk|ventil\b/i, "Ventilasjon"],
  [/elektr|\bel\b|el-|lys|stikk|kabel|sikring|tavle/i, "Elektro"],
  [/tømrer|snekker|montering|bindingsverk|stender|kledning|lekt|gips|isolasjon|vindu|dør|trapp|rekkverk|takstol|sperr|bjelkelag|undergulv|sponplate|vindsperre|dampsperre|lister|foring|utforing/i, "Tømrer"],
];
const FAG_DEL_GAMMEL: Record<string, string> = { "10": "Prosjektering og ledelse", "11": "Rigg og drift", "21": "Betong", "22": "Tømrer", "23": "Tømrer", "24": "Tømrer", "25": "Tømrer", "26": "Tømrer", "27": "Fast bygginnredning", "28": "Tømrer", "29": "Tømrer", "36": "Ventilasjon", "71": "Grunnarbeid", "72": "Grunnarbeid", "76": "Grunnarbeid" };
// Den gamle regelen (før 23.11.2026): bare for å kjenne igjen fag som ble gjettet, så de kan rettes. Faget til en post var: arbeidslinjene først (f.eks. «Betongarbeider», «Malerarbeid»), så teksten på posten, så bygningsdelen (NS 3451)
function fagForGammel(p: { tekst?: string | null; linjer?: { type: string; tekst?: string }[] | null }, del?: string | null): string {
  for (const l of p.linjer ?? []) if (l.type === "arbeid") { const f = FAG_ORD_GAMMEL.find(([re]) => re.test(String(l.tekst ?? ""))); if (f && f[1] !== "Tømrer") return f[1]; }
  const t = String(p.tekst ?? ""); for (const [re, f] of FAG_ORD_GAMMEL) if (re.test(t)) return f;
  for (const l of p.linjer ?? []) if (l.type === "arbeid" && /tømrer|snekker|montering/i.test(String(l.tekst ?? ""))) return "Tømrer";
  const d = String(del ?? "").replace(/\D/g, "").slice(0, 2);
  return FAG_DEL_GAMMEL[d] ?? (d.startsWith("3") ? "Rørlegger" : d.startsWith("4") || d.startsWith("5") ? "Elektro" : d.startsWith("7") ? "Grunnarbeid" : "Annet");
}
export const FAG = ["Prosjektering og ledelse", "Rigg og drift", "Grunnarbeid", "Betong", "Tømrer", "Fast bygginnredning", "Stål", "Murer", "Pipe og ildsted", "Taktekker", "Blikkenslager", "Maler", "Gulvlegger", "Flislegger", "Rørlegger", "Ventilasjon", "Elektro", "Annet"];
const FAG_ORD: [RegExp, string][] = [
  // Tømrerarbeid som ellers ville truffet ord for andre fag («membran», «betong», «stål», «stikk», «lakk»)
  [/feielist|svillemembran|baderomspanel|rupanel|membranplate|sløyfelekt|sløyflekt|bunnsvill|hjørneprofil|stikkbjelk|takutstikk|spikerslag|gulvunderlag/i, "Tømrer"],
  [/stålpipe|peisovn|\bpeis\b|ildsted|røykrør|^tl-|^ext-tl|tl-ext/i, "Pipe og ildsted"],
  [/prosjekter|kalkul|byggesøknad|ansv\.?\s*søk|prosjektled|byggeled|ferdigattest|tegning|situasjonsplan|sitplan|statiske/i, "Prosjektering og ledelse"],
  [/kjøkken|garderobe|innredning|benkeplate|hvitevare/i, "Fast bygginnredning"], // før rigg («kjøkkenkran» er ikke en kran)
  [/rigg|stillas|container|conteiner|byggjerde|brakke|frakt|kran|avfall|sikkerhetsstill/i, "Rigg og drift"],
  [/graving|drenering|tilbakefyll|fylling|masse|pukk|grøft|sprenging|planering/i, "Grunnarbeid"],
  [/betong|fundament|ringmur|støp|armering|thermomur|gulv på grunn|såle|plate på mark|l-element|avretting/i, "Betong"],
  [/\bmur|teglstein|leca|lettklinker|puss|skifer/i, "Murer"],
  [/takstein|takpapp|takfolie|shingel|takbelegg|takteks|undertak|lekter for tak|sløyfe.*tak/i, "Taktekker"],
  [/beslag|takrenne|nedløp|blikk/i, "Blikkenslager"],
  [/\bstål|hea\s*\d|heb\s*\d|ipe\s*\d|stålbjelke|stålsøyle|sveis/i, "Stål"], // etter blikkenslager: «takrenne av stål»
  [/maling|maler|sparkel|sparkl|lakk|beis|grunning|lady|flekk/i, "Maler"],
  [/parkett|gulvbelegg|vinyl|linoleum|laminat|teppe/i, "Gulvlegger"],
  [/\bflis|sokkelflis|våtromsmembran|smøremembran|våtrom/i, "Flislegger"],
  [/rør|sanitær|vvs|avløp|vannrør|wc|servant|dusj|varmtvann/i, "Rørlegger"],
  [/ventilasjon|kanal|aggregat|avtrekk|ventil\b/i, "Ventilasjon"],
  [/\belektr|\bel\b|\bel-|\blys\b|belysning|lyspunkt|stikkontakt|\bkabel|\bsikring|sikringsskap|tavle/i, "Elektro"],
  [/tømrer|snekker|montering|bindingsverk|stender|kledning|lekt|gips|isolasjon|vindu|dør|trapp|rekkverk|takstol|sperr|bjelkelag|undergulv|sponplate|vindsperre|dampsperre|lister|foring|utforing/i, "Tømrer"],
];
const FAG_DEL: Record<string, string> = { "10": "Prosjektering og ledelse", "11": "Rigg og drift", "21": "Betong", "22": "Tømrer", "23": "Tømrer", "24": "Tømrer", "25": "Tømrer", "26": "Tømrer", "27": "Fast bygginnredning", "28": "Tømrer", "29": "Tømrer", "36": "Ventilasjon", "71": "Grunnarbeid", "72": "Grunnarbeid", "76": "Grunnarbeid" };
// SmartKalk sitt fagnummer (TradeNrInternal) står som 4. ledd i postnummeret (BB.EE.RR.FF.GG.NNN). Numrene som ikke står her (0, 1, 3, 90 …) er blandet – da gjettes faget
const FAG_SK: Record<string, string> = { "5": "Betong", "7": "Stål", "9": "Betong", "10": "Flislegger", "12": "Tømrer", "14": "Tømrer", "15": "Tømrer", "17": "Taktekker", "18": "Blikkenslager", "21": "Maler" };
const PIPE_SK = /stålpipe|peisovn|\bpeis\b|ildsted|røykrør|startrør|glassplate|dekkplate|^tl-|^ext-|tl-ext|overbeslag rund|beslagsats rund/i; // stålpipe-pakken ligger under 18 i SmartKalk
// Faget til en post: SmartKalk-nummeret først, så arbeidslinjene (f.eks. «Betongarbeider», «Malerarbeid»), så teksten på posten, så bygningsdelen (NS 3451). Usikkert: Tømrer
export function fagFor(p: { tekst?: string | null; kode?: string | null; linjer?: { type: string; tekst?: string }[] | null }, del?: string | null): string {
  const sk = /^\d{2}\.\d{2}\.\d{2}\.(\d{2})\.\d{2}\.\d{3}$/.exec(String(p.kode ?? "").trim()); const fsk = sk ? FAG_SK[String(Number(sk[1]))] : undefined;
  if (fsk) { const t0 = String(p.tekst ?? ""); if (fsk === "Blikkenslager" && PIPE_SK.test(t0)) return "Pipe og ildsted"; if (fsk === "Blikkenslager" && /spikerslag|\bkloss/i.test(t0)) return "Tømrer"; return fsk; }
  for (const l of p.linjer ?? []) if (l.type === "arbeid") { const f = FAG_ORD.find(([re]) => re.test(String(l.tekst ?? ""))); if (f && f[1] !== "Tømrer") return f[1]; }
  const t = String(p.tekst ?? ""); for (const [re, f] of FAG_ORD) if (re.test(t)) return f;
  for (const l of p.linjer ?? []) if (l.type === "arbeid" && /tømrer|snekker|montering/i.test(String(l.tekst ?? ""))) return "Tømrer";
  const d = String(del ?? "").replace(/\D/g, "").slice(0, 2);
  return FAG_DEL[d] ?? (d.startsWith("3") ? "Rørlegger" : d.startsWith("4") || d.startsWith("5") ? "Elektro" : d.startsWith("7") ? "Grunnarbeid" : d.startsWith("6") ? "Annet" : "Tømrer");
}
// Rett faget på en post: tomt eller det gamle gjettet → ny regel. Fag satt for hånd (noe annet enn det gamle gjettet) beholdes
export function rettFag(p: { fag?: string | null; tekst?: string | null; kode?: string | null; linjer?: { type: string; tekst?: string }[] | null }, del?: string | null): string {
  return !p.fag || p.fag === fagForGammel(p, del) ? fagFor(p, del) : p.fag;
}
// Hele kalkylen (når den åpnes): bygningsdelen er koden på toppgruppa over posten. Poster uten fag røres ikke
export function medRettFag(d: KalkyleData): KalkyleData {
  if (!d || !Array.isArray(d.poster)) return d; let del = ""; let endret = false;
  const poster = d.poster.map((p) => { if (p.niva === 0 && p.gruppe) del = String(p.kode ?? ""); if (p.gruppe || !p.fag) return p; const f = rettFag(p, del); if (f === p.fag) return p; endret = true; return { ...p, fag: f }; });
  return endret ? { ...d, poster } : d;
}

// ---------- Elementmaler i prisbiblioteket: et element (f.eks. «YV 148+48 Sdf») med postene under, per enhet av elementet ----------
// Brukes når en kalkyle lages fra IFC: typen i modellen (ifcNavn) får elementet med alle postene, varer og timer.
export type ElementMalPost = { tekst: string; kode?: string; enhet: string; perElement: number; formel?: string | null; svinn: number; timerPerEnhet: number; materiellPerEnhet: number; uePerEnhet: number; utstyrPerEnhet: number; linjer?: Linje[]; fag?: string | null; co2PerEnhet?: number | null; dim?: string | null;
  varenr?: string | null; liste?: string | null; forbruk?: number | null; oppskriftId?: string | null }; // koblingen til prislisten og prisbiblioteket
export type ElementMal = { id: string; navn: string; enhet: string; kode?: string; ifcNavn?: string[]; ifcVekt?: Record<string, number>; poster: ElementMalPost[]; endret?: string;
  maling?: boolean; fast?: boolean; mengde?: number | null; romMaal?: RomMaal | null; modellMaal?: { antall: number; areal: number; lengde: number } | null }; // modellMaal: objektene malen var koblet til // fast: ikke koblet til modellen (kommer med fast mengde); romMaal: hvilket mål i rommet elementet følger
export type RomMaal = "gulv" | "himling" | "vegg" | "omkrets";
export const ROM_MAAL_NAVN: Record<RomMaal, string> = { gulv: "gulvarealet", himling: "himlingsarealet", vegg: "veggarealet", omkrets: "omkretsen" };
// Målene til et rom i modellen (IfcSpace): fra mengdene i fila; veggflaten = omkrets × høyde når den ikke står der
export function romMaalAv(felt: (navn: string[]) => number, areal?: number | null): Record<RomMaal, number> {
  const gulv = felt(["NetFloorArea", "GrossFloorArea", "Netto gulvareal", "Area"]) || Number(areal) || 0; const himling = felt(["NetCeilingArea", "GrossCeilingArea"]) || gulv;
  const o0 = felt(["GrossPerimeter", "NetPerimeter", "Perimeter"]); const omkrets = o0 > 200 ? o0 / 1000 : o0; // omkretsen står ofte i mm
  const h0 = felt(["Height", "FinishCeilingHeight", "Høyde"]); const h = h0 > 20 ? h0 / 1000 : h0; const v0 = felt(["NetWallArea", "GrossWallArea"]); const vo = omkrets && h ? omkrets * h : 0;
  return { gulv, himling, vegg: v0 && !(vo && v0 < vo * 0.5) ? v0 : vo, omkrets }; // omkrets × høyde når vegg-arealet i fila er urimelig lite (under halvparten)
}
// Typenavnet til en del i modellen – samme regel når malen lagres og når kalkylen lages fra IFC (uten type: kategori og materiale)
export function typeNavnAv(e: { type?: string; kategori?: string; klasse?: string; materiale?: string }): string {
  const t0 = String(e.type ?? "").trim(); if (t0 && t0 !== "(uten type)") return t0;
  const kat = String(e.kategori || String(e.klasse ?? "").replace(/^IFC/, "").replace(/STANDARDCASE$/, "").toLowerCase()).trim(); return `${kat}${e.materiale ? ` – ${e.materiale}` : ""}`;
}
// Lik skrivemåte for navn (typenavn i modellen og navn i biblioteket)
export const normNokkel = (t: string | null | undefined) => String(t ?? "").toLowerCase().replace(/[–\-_/,.()]/g, " ").replace(/\s+/g, " ").trim();
// Elementet i kalkylen (gruppe i) og postene under det blir en mal
export function elementSomMal(poster: Post[], i: number, modellNavn: string[] = [], ekstra: { romMaal?: RomMaal | null; modellMaal?: { antall: number; areal: number; lengde: number } | null } = {}): ElementMal | null {
  const e = poster[i]; if (!e?.gruppe || !e.element) return null; const em = Number(e.mengde) || 0; const ut: ElementMalPost[] = [];
  for (let j = i + 1; j < poster.length && poster[j].niva > e.niva; j++) { const p = poster[j]; if (p.gruppe) continue;
    const pe = p.perElement ?? (em ? (Number(p.mengde) || 0) / em : 0);
    ut.push({ tekst: p.tekst, kode: p.kode, enhet: p.enhet, perElement: Math.round(pe * 1e9) / 1e9, formel: p.perElement != null ? p.formel ?? null : null, svinn: p.svinn, timerPerEnhet: p.timerPerEnhet, materiellPerEnhet: p.materiellPerEnhet,
      uePerEnhet: p.uePerEnhet, utstyrPerEnhet: p.utstyrPerEnhet, linjer: p.linjer?.map((l) => ({ ...l })), fag: p.fag ?? null, co2PerEnhet: p.co2PerEnhet ?? null, dim: p.dim ?? null, varenr: p.varenr ?? null, liste: p.liste ?? null, forbruk: p.forbruk ?? null, oppskriftId: p.oppskriftId ?? null }); }
  return { id: nyId(), navn: e.tekst, enhet: e.enhet, kode: e.kode, ifcNavn: [...new Set([e.ifc?.ref, e.tekst, ...modellNavn].filter(Boolean).map((x) => normNokkel(x)))].filter(Boolean),
    ifcVekt: modellNavn.reduce((v, n) => { const k = normNokkel(n); if (k) v[k] = (v[k] ?? 0) + 1; return v; }, {} as Record<string, number>), poster: ut,
    fast: !e.ifc?.guider?.length, mengde: Number(e.mengde) || null, romMaal: ekstra.romMaal ?? null, modellMaal: ekstra.modellMaal ?? null, endret: new Date().toISOString() };
}

// ---------- Egenskaper på kalkylen (vises i rapportene og i kontrollen) ----------
export const EGENSKAPER: [string, string][] = [["kontakt", "Kontaktperson"], ["oppdragsgiver", "Oppdragsgiver"], ["hustype", "Hustype"], ["tegningsnr", "Tegningsnummer"], ["tegningsdato", "Tegningsdato"],
  ["revidert", "Sist revidert"], ["selger", "Selger"], ["byggeleder", "Byggeleder"], ["beskrivelse", "Beskrivelse"]];
export const egenskaperListe = (d: KalkyleData): [string, string][] => EGENSKAPER.map(([k, t]) => [t, String(d.egenskaper?.[k] ?? "").trim()] as [string, string]).filter(([, v]) => v);

// ---------- Kontroll av kalkylen: sjekkliste (egenkontroll eller sidemannskontroll) ----------
export type SjekkStatus = "" | "ok" | "avvik" | "ia";
export type SjekkPunkt = { id: string; del: string; tekst: string; status: SjekkStatus; merknad?: string };
export type Kontroll = { type: "egenkontroll" | "sidemannskontroll"; av?: string; dato?: string | null; grunnlag: SjekkPunkt[]; punkter: SjekkPunkt[]; merknad?: string };
export const SJEKK_STATUS: [SjekkStatus, string, string][] = [["", "–", "Ikke sjekket"], ["ok", "✓", "I orden"], ["avvik", "✗", "Ikke i orden – skriv merknad"], ["ia", "IA", "Ikke aktuelt"]];
// Vår standard – firmaet kan lagre sin egen (Kontroll → «Lagre som firmaets sjekkliste»)
export const STANDARD_GRUNNLAG = ["Byggebeskrivelse", "Plantegninger", "Snitt", "Fasader", "Dør- og vindusskjema", "IFC-modell", "Situasjonsplan", "Statiske beregninger"];
export const STANDARD_SJEKKLISTE: [string, string][] = [
  ["10", "Prosjektering, byggesøknad og ansvarsrett er med"], ["10", "Prosjektledelse og kalkulasjon er med"], ["10", "Frakt og kran/kranbil er vurdert"],
  ["11", "Rigg og drift passer byggets størrelse og byggetid"], ["11", "Stillas, container, byggjerde og avfall er med"], ["11", "Tetthetsmåling, sluttrengjøring og ferdigbefaring er vurdert"],
  ["21", "Fundamenter under bærende vegger stemmer med tegning (antall m, hjørner)"], ["21", "Isolasjon, radonsperre og drenering er med"],
  ["22", "Bjelker og søyler stemmer med statiske beregninger (dimensjon og kvalitet)"], ["22", "Stolper/oppleggsklosser der bjelker går inn i vegger"],
  ["23", "Arealet på ytterveggene er kontrollert (vindusareal medtatt eller trukket fra etter praksis)"], ["23", "Svill, hjørner og avslutninger er med"], ["23", "Vinduer og ytterdører er priset fra leverandør"],
  ["24", "Bærevegger og lettvegger har riktig oppbygging"], ["24", "Innerdører i riktig størrelse og type"], ["24", "Våtrom: membran og flis eller baderomsplater"],
  ["25", "Gulvbelegg per rom (tørre rom og våtrom)"], ["25", "Bjelkelag/dekke er dimensjonert"], ["25", "Himling med riktig overflate"],
  ["26", "Taktekking med tilbehør (snøfanger, stigetrinn, beslag)"], ["26", "Takstoler/sperrer stemmer med tegning"], ["26", "Takrenner og nedløp er med"],
  ["27", "Kjøkken, garderobe og baderomsinnredning er med eller uttrykkelig utelatt"], ["27", "Ildsted, pipe og ventilasjonsanlegg er avklart"],
  ["28", "Trapper og rekkverk stemmer med tegning"], ["28", "Terrasser, balkonger og adkomst er med"],
  ["30", "Rør/VVS er priset (tilbud fra underentreprenør)"], ["40", "Elektro er priset (tilbud fra underentreprenør)"], ["70", "Utomhus (terreng, avkjørsel, tilkobling) er avklart"]];
const kid = () => Math.random().toString(36).slice(2, 10);
export function nyKontroll(mal?: { grunnlag: string[]; punkter: { del: string; tekst: string }[] } | null): Kontroll {
  const g = mal?.grunnlag?.length ? mal.grunnlag : STANDARD_GRUNNLAG; const p = mal?.punkter?.length ? mal.punkter.map((x) => [x.del, x.tekst] as [string, string]) : STANDARD_SJEKKLISTE;
  return { type: "egenkontroll", av: "", dato: null, grunnlag: g.map((t) => ({ id: kid(), del: "", tekst: t, status: "" })), punkter: p.map(([del, tekst]) => ({ id: kid(), del, tekst, status: "" })) };
}

// ---------- Automatisk kontroll: det programmet selv kan se i kalkylen ----------
export type AutoFunn = { id: string; niva: "ok" | "info" | "advarsel"; tekst: string; antall: number; eksempler: string[] };
export function kontrollAuto(d0: KalkyleData): AutoFunn[] {
  const d = medMengder(d0); const b = beregnAlle(d); const ut: AutoFunn[] = [];
  const poster = d.poster.map((p, i) => ({ p, b: b[i] })).filter((x) => !x.p.gruppe);
  const navn = (p: Post) => `${p.kode ? `${p.kode} ` : ""}${p.tekst || "(uten tekst)"}`;
  const legg = (id: string, niva: AutoFunn["niva"], tekstOk: string, tekst: string, l: Post[]) => ut.push(l.length ? { id, niva, tekst, antall: l.length, eksempler: l.slice(0, 5).map(navn) } : { id, niva: "ok", tekst: tekstOk, antall: 0, eksempler: [] });
  legg("pris", "advarsel", "Alle poster har pris", "poster uten pris", poster.filter((x) => !x.b.sum && Number(x.p.mengde)).map((x) => x.p));
  legg("mengde", "advarsel", "Alle poster har mengde", "poster uten mengde", poster.filter((x) => !Number(x.p.mengde)).map((x) => x.p));
  // Bygningsdel: posten selv eller en gruppe over har en NS 3451-kode
  const stakk: Post[] = []; const utenKode: Post[] = [];
  for (const p of d.poster) { while (stakk.length && stakk[stakk.length - 1].niva >= p.niva) stakk.pop(); if (p.gruppe) { stakk.push(p); continue; } if (![p, ...stakk].some((x) => String(x.kode ?? "").replace(/\D/g, "").length >= 2)) utenKode.push(p); }
  legg("kode", "advarsel", "Alle poster ligger under en bygningsdel", "poster uten bygningsdel (NS 3451)", utenKode);
  legg("fag", "info", "Alle poster med timer har fag", "poster med timer uten fag", poster.filter((x) => x.b.timer && !x.p.fag).map((x) => x.p));
  legg("svinn", "info", "Materialene har svinn", "poster med materiell uten svinn (og uten varelinjer med forbruk)", poster.filter((x) => x.b.materiell && !Number(x.p.svinn) && !((x.p as any).linjer ?? []).length).map((x) => x.p));
  legg("modell", "advarsel", "Ingen mengder er endret av modellen uten å være kvittert", "mengder endret av modellen (ikke kvittert)", poster.filter((x) => x.p.kilde3d && x.p.kilde3d.forrige != null && x.p.kilde3d.forrige !== x.p.mengde).map((x) => x.p));
  legg("framal", "info", "Ingen poster er kopiert fra en malkalkyle uten kontroll", "poster kopiert fra malkalkyle – kontroller mengdene (fjern merket med «✓ Kontrollert» når de er sjekket)", poster.filter((x) => x.p.fraMal).map((x) => x.p));
  const pa = d.paslag; const null0 = [!pa.arbeid && "lønn", !pa.materiell && "materiell", !pa.ue && "UE", !d.fortjeneste && "fortjeneste", !d.rigg && "rigg og drift"].filter(Boolean) as string[];
  ut.push(null0.length ? { id: "paslag", niva: "info", tekst: `Påslag på 0 %: ${null0.join(", ")}`, antall: null0.length, eksempler: [] } : { id: "paslag", niva: "ok", tekst: "Påslagene er fylt ut", antall: 0, eksempler: [] });
  ut.push(Number(d.tidstillegg) ? { id: "tid", niva: "ok", tekst: `Tidstillegg ${d.tidstillegg} %${d.byggtype ? ` (${d.byggtype})` : ""}`, antall: 0, eksempler: [] } : { id: "tid", niva: "info", tekst: "Tidstillegg er 0 % – velg type bygg under Påslag og oppsett", antall: 1, eksempler: [] });
  const mangler = EGENSKAPER.filter(([k]) => ["kontakt", "tegningsnr", "tegningsdato"].includes(k) && !String(d.egenskaper?.[k] ?? "").trim()).map(([, t]) => t);
  ut.push(mangler.length ? { id: "egenskaper", niva: "info", tekst: `Egenskaper mangler: ${mangler.join(", ")}`, antall: mangler.length, eksempler: [] } : { id: "egenskaper", niva: "ok", tekst: "Egenskapene er fylt ut", antall: 0, eksempler: [] });
  return ut;
}

// ---------- Arealsonene i modellen (IfcSpace med BTA eller BRA i navnet, NS 3940) ----------
// Summert per sonenavn (f.eks. «BRA oppvarmet» for begge boenhetene). Bare det som står i fila – BTA regnes aldri ut av programmet.
export type ArealSone = { navn: string; m2: number; antall: number; etasjer?: string[] };
export function arealSoner(el: { klasse: string; navn?: string; merke?: string; etasje?: string; felt?: Record<string, unknown>; areal?: number | null }[]): ArealSone[] {
  const fv = (e: { felt?: Record<string, unknown> }, navn: string[]) => { for (const n of navn) for (const [k, x] of Object.entries(e.felt ?? {})) if (String(k.split(" › ").pop()).toLowerCase() === n.toLowerCase()) { const v = Number(x); if (v) return v; } return 0; };
  const m = new Map<string, ArealSone>();
  for (const e of el) { if (e.klasse !== "IFCSPACE") continue; const deler = [e.navn, e.merke].map((x) => String(x ?? "").trim());
    const typ = deler.some((x) => /\bBTA\b/i.test(x)) ? "BTA" : deler.some((x) => /\bBRA\b/i.test(x)) ? "BRA" : null; if (!typ) continue;
    const a = fv(e, ["GrossFloorArea", "NetFloorArea", "Area"]) || Number(e.areal) || 0; if (!(a > 0)) continue;
    const navn = deler.find((x) => new RegExp(`\\b${typ}\\b`, "i").test(x)) ?? typ; const v = m.get(navn) ?? { navn, m2: 0, antall: 0, etasjer: [] }; v.m2 += a; v.antall++; if (e.etasje && !v.etasjer!.includes(e.etasje)) v.etasjer!.push(e.etasje); m.set(navn, v); }
  return [...m.values()].map((v) => ({ ...v, m2: Math.round(v.m2 * 100) / 100 })).filter((v) => v.m2 >= 0.01).sort((a, b) => a.navn.localeCompare(b.navn, "nb")); // 0 m² (tomme soner) vises ikke
}
// BTA fra modellen: summen av BTA-sonene, eller null når modellen ikke har noen
export const btaFraSoner = (s: ArealSone[]): number | null => { const l = s.filter((x) => /\bBTA\b/i.test(x.navn)); return l.length ? Math.round(l.reduce((n, x) => n + x.m2, 0) * 100) / 100 : null; };
// ---------- BTA regnet ut fra modellen (når den ikke har en BTA-sone) ----------
// NS 3940: BTA måles til utsiden av ytterveggene. Her: BRA-sonene som er med + planarealet av ytterveggene (lengde × tykkelse) i etasjene sonene ligger i.
export type BtaGrunnlag = { vegger: Record<string, number>; utenom: string[]; fra: "sone" | "beregnet" };
export const BTA_UTENOM = (navn: string) => /overdekt|åpen|apen/i.test(navn); // åpne, overdekte arealer er ikke innenfor ytterveggene
export function yttervegger(el: { klasse: string; etasje?: string; delAv?: string; nivaa?: string; lengde?: number | null; bredde?: number | null; felt?: Record<string, unknown> }[]): Record<string, number> {
  const ute = (e: { felt?: Record<string, unknown> }) => { for (const [k, x] of Object.entries(e.felt ?? {})) if (/(^|›\s*)(IsExternal|Utvendig)$/i.test(k.trim())) return /^(true|t|ja|yes|1|\.t\.)$/i.test(String(x).trim()); return false; };
  const ut: Record<string, number> = {};
  for (const e of el) { if (!/WALL/.test(e.klasse) || e.delAv || e.nivaa === "lag" || !ute(e)) continue; const a = (Number(e.lengde) || 0) * ((Number(e.bredde) || 0) / 1000); if (a > 0) ut[e.etasje ?? ""] = (ut[e.etasje ?? ""] ?? 0) + a; } // lengde i m, tykkelse i mm
  for (const k of Object.keys(ut)) ut[k] = Math.round(ut[k] * 100) / 100; return ut;
}
export function btaBeregnet(soner: ArealSone[], vegger: Record<string, number>, utenom: string[]): { bta: number; bra: number; med: ArealSone[]; vegger: [string, number][] } | null {
  const med = soner.filter((s) => /\bBRA\b/i.test(s.navn) && !utenom.includes(s.navn)); if (!med.length) return null; const bra = med.reduce((n, s) => n + s.m2, 0);
  const et = [...new Set(med.flatMap((s) => s.etasjer ?? []))]; const v = et.map((e) => [e, vegger[e] ?? 0] as [string, number]).filter(([, a]) => a > 0);
  return { bta: Math.round((bra + v.reduce((n, [, a]) => n + a, 0)) * 100) / 100, bra: Math.round(bra * 100) / 100, med, vegger: v };
}

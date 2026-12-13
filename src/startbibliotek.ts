// Startbibliotek for Prisbibliotek: vanlige byggposter med MTN-regs egne tekster, sortert etter NS 3451.
// Timer og svinn er et utkast som må kontrolleres. Materiell, UE og utstyr er 0 – prisene hentes fra prislistene eller legges inn av firmaet.
// Rør, elektro og ventilasjon ligger som UE-poster uten timer.
// Faste id-er (sb-…), så knappen bare legger inn postene som mangler.
import type { Oppskrift, Svinnregel, Bibliotek, ElementMal } from "./kalkyleMotor";
import { api } from "./api";

const UTKAST = "Utkast – kontroller timer og svinn";
// [id, kode, kategori, navn, enhet, svinn %, timer per enhet]
const RADER: [string, string, string, string, string, number, number][] = [
  ["sb-2101", "21", "Grunn og fundamenter", "Plate på mark, betong 100 mm inkl. armeringsnett", "m²", 3, 0.4],
  ["sb-2102", "21", "Grunn og fundamenter", "Isolasjon EPS under plate på mark, 200 mm", "m²", 5, 0.08],
  ["sb-2103", "21", "Grunn og fundamenter", "Ringmur / grunnmur, element", "m", 3, 1.5],
  ["sb-2104", "21", "Grunn og fundamenter", "Radonsperre med skjøter og gjennomføringer", "m²", 10, 0.06],
  ["sb-2301", "23", "Yttervegger", "Bindingsverk yttervegg 48x198 c/c 600 inkl. svill og toppsvill", "m²", 10, 0.45],
  ["sb-2302", "23", "Yttervegger", "Isolasjon mineralull 200 mm i yttervegg", "m²", 5, 0.08],
  ["sb-2303", "23", "Yttervegger", "Dampsperre 0,15 mm med teip og tetting", "m²", 10, 0.08],
  ["sb-2304", "23", "Yttervegger", "Vindsperre, plate 9 mm", "m²", 8, 0.15],
  ["sb-2305", "23", "Yttervegger", "Vindsperre, duk med teip", "m²", 10, 0.07],
  ["sb-2306", "23", "Yttervegger", "Utlekting 23x48 c/c 600 for kledning", "m²", 10, 0.08],
  ["sb-2307", "23", "Yttervegger", "Stående kledning 19 mm, montert", "m²", 12, 0.6],
  ["sb-2308", "23", "Yttervegger", "Liggende kledning 19 mm, montert", "m²", 12, 0.55],
  ["sb-2309", "23", "Yttervegger", "Gips 12,5 mm innside yttervegg", "m²", 10, 0.25],
  ["sb-2310", "23", "Yttervegger", "Vindu montert inkl. tetting, foring og listing", "stk", 0, 3],
  ["sb-2311", "23", "Yttervegger", "Ytterdør montert inkl. tetting, foring og listing", "stk", 0, 4],
  ["sb-2401", "24", "Innervegger", "Bindingsverk innervegg 48x98 c/c 600", "m²", 10, 0.35],
  ["sb-2402", "24", "Innervegger", "Lydisolasjon mineralull 100 mm i innervegg", "m²", 5, 0.06],
  ["sb-2403", "24", "Innervegger", "Gips 12,5 mm på innervegg, én side", "m²", 10, 0.25],
  ["sb-2404", "24", "Innervegger", "Innerdør montert inkl. karm og listing", "stk", 0, 2.5],
  ["sb-2501", "25", "Dekker", "Bjelkelag 48x223 c/c 600", "m²", 8, 0.4],
  ["sb-2502", "25", "Dekker", "Sponplate gulv 22 mm, limt og skrudd", "m²", 8, 0.2],
  ["sb-2503", "25", "Dekker", "Parkett 14 mm, flytende inkl. underlag", "m²", 8, 0.25],
  ["sb-2504", "25", "Dekker", "Nedlekting og gipshimling 12,5 mm", "m²", 10, 0.45],
  ["sb-2505", "25", "Dekker", "Isolasjon mineralull i bjelkelag, 200 mm", "m²", 5, 0.08],
  ["sb-2601", "26", "Yttertak", "Takstoler montert (målt som takflate)", "m²", 3, 0.3],
  ["sb-2602", "26", "Yttertak", "Undertak, plate eller duk", "m²", 8, 0.12],
  ["sb-2603", "26", "Yttertak", "Sløyfer og lekter for taktekking", "m²", 10, 0.15],
  ["sb-2604", "26", "Yttertak", "Takstein, betong", "m²", 5, 0.35],
  ["sb-2605", "26", "Yttertak", "Takrenner og nedløp", "m", 5, 0.4],
  ["sb-2606", "26", "Yttertak", "Isolasjon mineralull i tak, 300 mm", "m²", 5, 0.1],
  ["sb-2701", "27", "Fast inventar", "Kjøkkeninnredning montert", "m", 0, 2.5],
  ["sb-2702", "27", "Fast inventar", "Garderobeskap montert", "stk", 0, 1.5],
  ["sb-2801", "28", "Trapper, balkonger m.m.", "Innvendig trapp, ferdig montert", "stk", 0, 8],
  ["sb-2802", "28", "Trapper, balkonger m.m.", "Rekkverk terrasse / balkong", "m", 5, 1.2],
  ["sb-2803", "28", "Trapper, balkonger m.m.", "Terrassebord 28x120 på bjelkelag", "m²", 10, 0.7],
  ["sb-2901", "29", "Andre bygningsmessige deler", "Gerikt og listverk", "m", 10, 0.12],
  ["sb-2902", "29", "Andre bygningsmessige deler", "Taklist", "m", 10, 0.1],
  // Flere fag (6.11.2026): grunn, betong, mur, flis, maler, tak, riving, utendørs og rigg
  ["sb-2105", "21", "Grunn og fundamenter", "Graving av byggegrop med maskin", "m³", 0, 0.15],
  ["sb-2106", "21", "Grunn og fundamenter", "Tilbakefylling og komprimering", "m³", 0, 0.2],
  ["sb-2107", "21", "Grunn og fundamenter", "Drenslag pukk under plate", "m³", 5, 0.3],
  ["sb-2108", "21", "Grunn og fundamenter", "Drensrør Ø110 med fiberduk og omfylling", "m", 5, 0.25],
  ["sb-2109", "21", "Grunn og fundamenter", "Fiberduk", "m²", 10, 0.03],
  ["sb-2110", "21", "Grunn og fundamenter", "Forskaling fundament / ringmur", "m²", 5, 0.8],
  ["sb-2111", "21", "Grunn og fundamenter", "Armering, kamstål", "kg", 5, 0.02],
  ["sb-2112", "21", "Grunn og fundamenter", "Støp fundament inkl. vibrering", "m³", 3, 1.2],
  ["sb-2113", "21", "Grunn og fundamenter", "Grunnmur lettklinkerblokk 25 cm", "m²", 5, 0.9],
  ["sb-2114", "21", "Grunn og fundamenter", "Utvendig isolasjon grunnmur, XPS", "m²", 5, 0.12],
  ["sb-2115", "21", "Grunn og fundamenter", "Grunnmursplate med knaster", "m²", 10, 0.08],
  ["sb-2201", "22", "Bæresystemer", "Limtrebjelke montert", "m", 0, 0.4],
  ["sb-2202", "22", "Bæresystemer", "Stålsøyle montert", "stk", 0, 2],
  ["sb-2312", "23", "Yttervegger", "Pussing av mur", "m²", 5, 0.5],
  ["sb-2313", "23", "Yttervegger", "Utvendig maling eller beis, 2 strøk", "m²", 5, 0.3],
  ["sb-2405", "24", "Innervegger", "Sparkling og maling av vegg, 2 strøk", "m²", 5, 0.3],
  ["sb-2406", "24", "Innervegger", "Flislegging vegg våtrom", "m²", 10, 1.2],
  ["sb-2407", "24", "Innervegger", "Membran vegg våtrom", "m²", 10, 0.3],
  ["sb-2408", "24", "Innervegger", "Baderomspanel / våtromsplate", "m²", 10, 0.5],
  ["sb-2506", "25", "Dekker", "Påstøp 50 mm", "m²", 3, 0.25],
  ["sb-2507", "25", "Dekker", "Flytsparkel 10 mm", "m²", 5, 0.08],
  ["sb-2508", "25", "Dekker", "Flislegging gulv", "m²", 10, 1.1],
  ["sb-2509", "25", "Dekker", "Membran gulv våtrom inkl. mansjett", "m²", 10, 0.35],
  ["sb-2510", "25", "Dekker", "Sluk montert", "stk", 0, 1.5],
  ["sb-2511", "25", "Dekker", "Sparkling av gipshimling", "m²", 5, 0.2],
  ["sb-2512", "25", "Dekker", "Maling av himling, 2 strøk", "m²", 5, 0.25],
  ["sb-2513", "25", "Dekker", "Vinylbelegg på gulv", "m²", 10, 0.3],
  ["sb-2514", "25", "Dekker", "Lakk eller olje på tregulv", "m²", 5, 0.15],
  ["sb-2607", "26", "Yttertak", "Takshingel inkl. underlagsbelegg", "m²", 8, 0.35],
  ["sb-2608", "26", "Yttertak", "Takbelegg, to lag", "m²", 10, 0.4],
  ["sb-2609", "26", "Yttertak", "Beslag (gesims, vindski, takfot)", "m", 5, 0.3],
  ["sb-2610", "26", "Yttertak", "Nedløpsrør", "m", 5, 0.3],
  ["sb-2611", "26", "Yttertak", "Taksikring / takstige", "stk", 0, 3],
  ["sb-2804", "28", "Trapper, balkonger m.m.", "Utvendig tretrapp", "stk", 0, 12],
  ["sb-2903", "29", "Andre bygningsmessige deler", "Riving av innervegg", "m²", 0, 0.4],
  ["sb-2904", "29", "Andre bygningsmessige deler", "Riving av gulvbelegg", "m²", 0, 0.3],
  ["sb-2905", "29", "Andre bygningsmessige deler", "Fuging med akryl", "m", 5, 0.05],
  ["sb-7101", "71", "Bearbeidet terreng", "Planering og utlegging av matjord", "m²", 5, 0.05],
  ["sb-7102", "71", "Bearbeidet terreng", "Såing av plen", "m²", 5, 0.02],
  ["sb-7601", "76", "Veier og plasser", "Belegningsstein inkl. settesand", "m²", 5, 0.6],
  ["sb-7602", "76", "Veier og plasser", "Grusdekke", "m²", 5, 0.05],
  ["sb-7701", "77", "Parker og hager", "Tregjerde", "m", 5, 0.8],
  ["sb-r001", "", "Rigg og drift", "Stillas, montering og demontering", "m²", 0, 0.15],
  ["sb-r002", "", "Rigg og drift", "Sluttrengjøring", "m²", 0, 0.08],
  // Næringsbygg, stålbygg og hulldekker (6.11.2026)
  ["sb-2203", "22", "Bæresystemer", "Stålbjelker og -søyler, montering", "tonn", 0, 12],
  ["sb-2205", "22", "Bæresystemer", "Prefabrikkert betongsøyle montert", "stk", 0, 3],
  ["sb-2206", "22", "Bæresystemer", "Prefabrikkert betongbjelke montert", "stk", 0, 4],
  ["sb-2207", "22", "Bæresystemer", "Ankerbolter innstøpt", "stk", 0, 0.3],
  ["sb-2208", "22", "Bæresystemer", "Undergysing av fotplate", "stk", 0, 0.5],
  ["sb-2314", "23", "Yttervegger", "Sandwichpanel vegg montert", "m²", 3, 0.35],
  ["sb-2315", "23", "Yttervegger", "Trapesplater stål på vegg", "m²", 5, 0.25],
  ["sb-2316", "23", "Yttervegger", "Prefabrikkert betongveggelement montert", "m²", 0, 0.15],
  ["sb-2317", "23", "Yttervegger", "Fuging av elementskjøter", "m", 5, 0.12],
  ["sb-2409", "24", "Innervegger", "Stålstender innervegg c/c 600", "m²", 10, 0.3],
  ["sb-2410", "24", "Innervegger", "Ståldør / branndør montert", "stk", 0, 4],
  ["sb-2515", "25", "Dekker", "Fugestøp mellom hulldekker", "m", 3, 0.1],
  ["sb-2516", "25", "Dekker", "Armert påstøp på hulldekker 80 mm", "m²", 3, 0.35],
  ["sb-2517", "25", "Dekker", "Kantforskaling på dekkekant", "m", 5, 0.4],
  ["sb-2518", "25", "Dekker", "Hulltaking i hulldekke", "stk", 0, 1],
  ["sb-2519", "25", "Dekker", "Stålglattet betonggulv", "m²", 0, 0.1],
  ["sb-2520", "25", "Dekker", "Undergulv / oppforing på hulldekke", "m²", 8, 0.3],
  ["sb-2612", "26", "Yttertak", "Trapesplater stål på tak", "m²", 5, 0.2],
  ["sb-2613", "26", "Yttertak", "Sandwichpanel tak montert", "m²", 3, 0.3],
  ["sb-2614", "26", "Yttertak", "Flatt tak: dampsperre", "m²", 10, 0.05],
  ["sb-2615", "26", "Yttertak", "Flatt tak: isolasjon 250 mm med fall", "m²", 5, 0.12],
  ["sb-2616", "26", "Yttertak", "Flatt tak: takbelegg to lag sveiset", "m²", 10, 0.35],
  ["sb-2617", "26", "Yttertak", "Taksluk / nødoverløp", "stk", 0, 2],
  ["sb-2907", "29", "Andre bygningsmessige deler", "Branntetting av fuger", "m", 5, 0.15],
  ["sb-7105", "71", "Bearbeidet terreng", "Grøft for VA og kabler", "m", 0, 0.3],
  ["sb-7604", "76", "Veier og plasser", "Kantstein satt", "m", 5, 0.4],
  // Lært av kalkyle fra IFC (19.11.2026): veggene regnes netto, og hver åpning får sin egen post
  ["sb-2321", "23", "Yttervegger", "Åpninger i veggen", "stk", 5, 1.5], // omramming, losholt, utforing, lister og beslag per vindu/dør – brukes automatisk av kalkyle fra IFC
  ["sb-2413", "24", "Innervegger", "Åpninger i innervegg (dør)", "stk", 5, 0.8],
  ["sb-2414", "24", "Innervegger", "Gips på vegg, sparklet og malt (rom)", "m²", 10, 0.55],
  ["sb-2523", "25", "Dekker", "Laminat på gulv inkl. underlag og lister", "m²", 8, 0.3],
  ["sb-2524", "25", "Dekker", "Flis på gulv våtrom inkl. membran og sokkelflis", "m²", 10, 1.6],
  ["sb-2525", "25", "Dekker", "Himling gips, sparklet og malt (rom)", "m²", 10, 0.6],
];
// Fag og leveranser som vanligvis kommer fra UE eller leies: ingen timer, prisen legges inn av firmaet
const UE_RADER: [string, string, string, string, string][] = [
  ["sb-3101", "31", "Sanitær", "Rørlegger: WC montert", "stk"],
  ["sb-3102", "31", "Sanitær", "Rørlegger: servant med blandebatteri", "stk"],
  ["sb-3103", "31", "Sanitær", "Rørlegger: dusj med garnityr", "stk"],
  ["sb-3104", "31", "Sanitær", "Rørlegger: kjøkkenkum og oppvaskmaskin", "stk"],
  ["sb-3105", "31", "Sanitær", "Rørlegger: varmtvannsbereder", "stk"],
  ["sb-3106", "31", "Sanitær", "Rørlegger: rør-i-rør per tappepunkt", "stk"],
  ["sb-3201", "32", "Varme", "Vannbåren gulvvarme", "m²"],
  ["sb-3601", "36", "Luftbehandling", "Balansert ventilasjonsaggregat montert", "stk"],
  ["sb-3602", "36", "Luftbehandling", "Ventilasjon per ventilpunkt inkl. kanal", "stk"],
  ["sb-4301", "43", "Lavspent forsyning", "Elektriker: sikringsskap", "stk"],
  ["sb-4302", "43", "Lavspent forsyning", "Elektriker: stikkontakt", "stk"],
  ["sb-4303", "43", "Lavspent forsyning", "Elektriker: elbillader montert", "stk"],
  ["sb-4401", "44", "Lys", "Elektriker: lyspunkt", "stk"],
  ["sb-4501", "45", "Elvarme", "Elektriker: varmekabel i gulv", "m²"],
  ["sb-5401", "54", "Alarm- og signalsystemer", "Elektriker: brannvarsler", "stk"],
  ["sb-r003", "", "Rigg og drift", "Avfallscontainer, leie og tømming", "stk"],
  ["sb-2204", "22", "Bæresystemer", "Stålkonstruksjon levert og montert", "tonn"],
  ["sb-2209", "22", "Bæresystemer", "Brannmaling av stål", "m²"],
  ["sb-2521", "25", "Dekker", "Hulldekker levert og montert", "m²"],
  ["sb-2522", "25", "Dekker", "Prefabrikkerte trappeløp og repos", "stk"],
  ["sb-2318", "23", "Yttervegger", "Glass- og aluminiumsfasade", "m²"],
  ["sb-2319", "23", "Yttervegger", "Industriport / leddport", "stk"],
  ["sb-2320", "23", "Yttervegger", "Utvendig solskjerming", "m"],
  ["sb-2411", "24", "Innervegger", "Glassvegg / systemvegg", "m²"],
  ["sb-2412", "24", "Innervegger", "Branntetting av gjennomføringer", "stk"],
  ["sb-2618", "26", "Yttertak", "Røykluke / takluke", "stk"],
  ["sb-2619", "26", "Yttertak", "Fallsikring / livline på tak", "m"],
  ["sb-2703", "27", "Fast inventar", "Kjøkkenleveranse", "stk"],
  ["sb-2806", "28", "Trapper, balkonger m.m.", "Ståltrapp montert", "stk"],
  ["sb-2807", "28", "Trapper, balkonger m.m.", "Rekkverk i stål", "m"],
  ["sb-2908", "29", "Andre bygningsmessige deler", "Lås og beslag per dør", "stk"],
  ["sb-6201", "62", "Person- og varetransport", "Heis levert og montert", "stk"],
  ["sb-7301", "73", "Utendørs VVS", "Vann og avløp i grøft", "m"],
  ["sb-7302", "73", "Utendørs VVS", "Kum", "stk"],
  ["sb-7605", "76", "Veier og plasser", "Asfalt", "m²"],
  ["sb-r004", "", "Rigg og drift", "Mobilkran med fører, leie", "t"],
  ["sb-r005", "", "Rigg og drift", "Lift, leie", "uke"],
  ["sb-r006", "", "Rigg og drift", "Brakkerigg, leie", "mnd"],
];

export const STARTBIBLIOTEK: Oppskrift[] = [
  ...RADER.map(([id, kode, kategori, navn, enhet, svinn, timer]): Oppskrift => ({
    id, kategori, navn, kode, enhet, svinn, timerPerEnhet: timer, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, merknad: UTKAST, linjer: [],
  })),
  ...UE_RADER.map(([id, kode, kategori, navn, enhet]): Oppskrift => ({
    id, kategori, navn, kode, enhet, svinn: 0, timerPerEnhet: 0, materiellPerEnhet: 0, uePerEnhet: 0, utstyrPerEnhet: 0, merknad: "Utkast – vanligvis UE eller leie: legg inn pris per enhet", linjer: [],
  })),
];

// Tidsfaktor per type bygg (Prisbibliotek → ⏱ Tidsfaktor): tillegg i % på alle timer. MTN-regs utkast – firmaet justerer etter egen erfaring.
export const STANDARD_TIDSFAKTORER: { navn: string; prosent: number }[] = [
  { navn: "Enkel bolig (standardhus, rekkehus)", prosent: 0 }, { navn: "Enebolig eller tomannsbolig", prosent: 10 }, { navn: "Stor eller krevende bolig", prosent: 20 },
  { navn: "Arkitekttegnet bolig med mange detaljer", prosent: 30 }, { navn: "Rehabilitering, påbygg og tilbygg", prosent: 35 }, { navn: "Næringsbygg og hall", prosent: 0 },
];
// Svinn i % etter ord i postnavnet (Prisbibliotek → ♻ Svinntabell). MTN-regs utkast – firmaet justerer.
export const STANDARD_SVINN: Svinnregel[] = [
  { ord: "gips", prosent: 10 }, { ord: "kledning", prosent: 12 }, { ord: "panel", prosent: 10 }, { ord: "lekt", prosent: 10 }, { ord: "list", prosent: 10 }, { ord: "isolasjon", prosent: 5 },
  { ord: "dampsperre", prosent: 10 }, { ord: "vindsperre", prosent: 10 }, { ord: "membran", prosent: 10 }, { ord: "flis", prosent: 10 }, { ord: "laminat", prosent: 8 }, { ord: "parkett", prosent: 8 },
  { ord: "sponplate", prosent: 8 }, { ord: "takstein", prosent: 5 }, { ord: "betong", prosent: 3 }, { ord: "armering", prosent: 5 }, { ord: "konstruksjonsvirke", prosent: 8 }, { ord: "terrassebord", prosent: 10 },
];

// Startpakken (lagt inn av MTN-reg, felles for alle kunder): oppskrifter, elementmaler, tidsfaktorer, svinn, koblinger og sjekkliste – uten priser
export async function hentStartpakke(): Promise<Bibliotek | null> { try { const r = await api("/kalkyle/startpakke"); if (!r.ok) return null; const x = await r.json(); return x?.data ?? null; } catch { return null; } }
// Legger startbiblioteket + startpakken inn i biblioteket: bare det som mangler (samme id, eller samme navn og enhet) – ingenting overskrives.
// Elementmalene peker på oppskriftene sine; finnes oppskriften fra før under et annet id, pekes det dit.
export function flettStart(b: Bibliotek, pakke: Bibliotek | null): { ny: Bibliotek; deler: string[] } {
  const n0 = (t: unknown) => String(t ?? "").trim().toLowerCase(); const nokkel = (o: Oppskrift) => `${n0(o.navn)}|${n0(o.enhet)}`; const naa = new Date().toISOString();
  const ops = b.oppskrifter ?? []; const harId = new Set(ops.map((o) => o.id)); const harNavn = new Map(ops.map((o) => [nokkel(o), o.id] as const));
  const omId = new Map<string, string>(); const nye: Oppskrift[] = [];
  for (const o of [...STARTBIBLIOTEK, ...(pakke?.oppskrifter ?? [])]) { if (!o?.id || harId.has(o.id)) continue; const lik = harNavn.get(nokkel(o)); if (lik) { omId.set(o.id, lik); continue; }
    nye.push({ ...o, endret: naa }); harId.add(o.id); harNavn.set(nokkel(o), o.id); }
  const els = b.elementer ?? []; const harEl = new Set(els.map((m) => m.id)); const harElN = new Set(els.map((m) => n0(m.navn))); const nyeEl: ElementMal[] = [];
  for (const m of pakke?.elementer ?? []) { if (!m?.id || harEl.has(m.id) || harElN.has(n0(m.navn))) continue; harEl.add(m.id); harElN.add(n0(m.navn));
    nyeEl.push({ ...m, endret: naa, poster: (m.poster ?? []).map((p) => (p.oppskriftId && omId.has(p.oppskriftId) ? { ...p, oppskriftId: omId.get(p.oppskriftId)! } : p)) }); }
  const tf = [...(b.tidsfaktorer ?? [])]; const harT = new Set(tf.map((x) => n0(x.navn))); let nT = 0;
  for (const x of [...STANDARD_TIDSFAKTORER, ...(pakke?.tidsfaktorer ?? [])]) if (x?.navn && !harT.has(n0(x.navn))) { tf.push(x); harT.add(n0(x.navn)); nT++; }
  const sv = [...(b.svinn ?? [])]; const harS = new Set(sv.map((x) => n0(x.ord))); let nS = 0;
  for (const x of [...STANDARD_SVINN, ...(pakke?.svinn ?? [])]) if (x?.ord && !harS.has(n0(x.ord))) { sv.push(x); harS.add(n0(x.ord)); nS++; }
  const ko = { ...(b.koblinger ?? {}) }; let nK = 0;
  for (const [k, v] of Object.entries(pakke?.koblinger ?? {})) if (!(k in ko)) { ko[k] = omId.get(v) ?? v; nK++; }
  const sj = b.sjekkliste ?? pakke?.sjekkliste ?? null; const nySj = !b.sjekkliste && !!pakke?.sjekkliste;
  const deler = [nye.length && `${nye.length} oppskrifter`, nyeEl.length && `${nyeEl.length} elementmaler`, nT && `${nT} tidsfaktorer (type bygg)`, nS && `${nS} svinnregler`, nK && `${nK} koblinger`, nySj && "sjekklisten"].filter(Boolean) as string[];
  return { ny: { ...b, oppskrifter: [...ops, ...nye], elementer: [...els, ...nyeEl], tidsfaktorer: tf, svinn: sv, koblinger: ko, sjekkliste: sj }, deler };
}

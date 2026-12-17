// Fag for IFC-deler, felles for 3D-filteret og mengdene så de alltid sier det samme:
// NS 3451 (bygningsdelstabellen) når modellen er klassifisert, ellers ut fra IFC-klassen. Fagmodellen (ARK, RIB …) leses av filnavnet.
import * as WebIFC from "web-ifc";

export const NS_HOVED: Record<string, string> = { "2": "Bygning", "3": "VVS", "4": "Elkraft", "5": "Tele og automatisering", "6": "Andre installasjoner", "7": "Utendørs" };
export const fagNavn = (siffer: string) => (NS_HOVED[siffer] ? `${siffer} ${NS_HOVED[siffer]}` : "");

export function fagFraKlasse(k: string): string {
  if (k === "IFCSPACE") return "Rom";
  if (/^IFC(FLOW|PIPE|DUCT|AIRTERMINAL|AIRTOAIR|SANITARY|VALVE|PUMP|FAN|BOILER|TANK|COIL|CHILLER|COOLING|HEATEXCHANGER|HUMIDIFIER|EVAPORAT|CONDENSER|COMPRESSOR|DAMPER|FILTER|FIRESUPPRESSION|SPACEHEATER|UNITARYEQUIPMENT|WASTETERMINAL|INTERCEPTOR|STACKTERMINAL|BURNER|MEDICALDEVICE|ENERGYCONVERSION|DISTRIBUTIONCHAMBER|FLOWMETER|DUCT)/.test(k)) return fagNavn("3");
  if (/^IFC(CABLE|LIGHTFIXTURE|LAMP|ELECTRIC|OUTLET|SWITCHINGDEVICE|PROTECTIVEDEVICE|JUNCTIONBOX|TRANSFORMER|MOTORCONNECTION|SOLARDEVICE)/.test(k)) return fagNavn("4");
  if (/^IFC(ALARM|SENSOR|ACTUATOR|CONTROLLER|COMMUNICATIONSAPPLIANCE|AUDIOVISUAL|UNITARYCONTROL|FLOWINSTRUMENT)/.test(k)) return fagNavn("5");
  if (/^IFC(TRANSPORTELEMENT)/.test(k)) return fagNavn("6");
  if (/^IFC(GEOGRAPHICELEMENT|CIVILELEMENT)/.test(k)) return fagNavn("7");
  return fagNavn("2");
}

// Fagforkortelsene i filnavn (store eller små bokstaver): «26-0293_RIB_bygg.ifc» → RIB
const FAGKODER = ["IARK", "LARK", "ARK", "RIBR", "RIBFY", "RIBYFY", "RIBY", "RIB", "RIVV", "RIVR", "RIVA", "RIV", "RIEN", "RIEL", "RIE", "RIGEO", "RIG", "RIAKU", "RIA", "RIS", "RIT"];
const MODELLFAG = new RegExp(`(^|[^A-Za-zÆØÅæøå])(${FAGKODER.join("|")})(?=[^A-Za-zÆØÅæøå]|$)`, "i");
export const modellfagFra = (filnavn: string) => (MODELLFAG.exec(filnavn)?.[2] ?? "").toUpperCase();

// NS 3451-koden (2–3 siffer) per objekt eller type, fra IfcRelAssociatesClassification
export function nsKoder(a: WebIFC.IfcAPI, id: number): Map<number, string> {
  const v = (x: any): any => (x == null ? null : typeof x === "object" ? ("value" in x ? v(x.value) : null) : x);
  const linje = (x: number) => { try { return a.GetLine(id, x); } catch { return null; } };
  const klassAv = new Map<number, string>(); const kodeCache = new Map<number, string>();
  const kodeFor = (cid: number): string => {
    let k = kodeCache.get(cid); if (k != null) return k; const c = linje(cid); k = "";
    const kode = String(v(c?.Identification) ?? v(c?.ItemReference) ?? "").trim(); const navn = String(v(c?.Name) ?? "");
    let kilde = ""; let src = c?.ReferencedSource?.value; for (let n = 0; src != null && n < 4; n++) { const sl = linje(src); kilde += ` ${v(sl?.Name) ?? ""} ${v(sl?.Source) ?? ""}`; src = sl?.ReferencedSource?.value; }
    const m = /^(\d{2,3})/.exec(kode) ?? /^(\d{2,3})\b/.exec(navn);
    if (m && /^[2-7]/.test(m[1]) && (/3451/.test(kilde + navn) || !/[a-z]/i.test(kilde.replace(/ns|bygningsdel/gi, "")))) k = m[1];
    kodeCache.set(cid, k); return k;
  };
  let rel: { size(): number; get(i: number): number } | null = null;
  try { rel = a.GetLineIDsWithType(id, WebIFC.IFCRELASSOCIATESCLASSIFICATION); } catch { return klassAv; }
  for (let i = 0; i < rel.size(); i++) { const l = linje(rel.get(i)); const c = l?.RelatingClassification?.value; if (c == null) continue; const k = kodeFor(c); if (!k) continue;
    for (const o of l?.RelatedObjects ?? []) if (o?.value != null && !klassAv.has(o.value)) klassAv.set(o.value, k); }
  return klassAv;
}

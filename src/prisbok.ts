// Prisbøker: hovedboken (firmaets) og bøkene brukerne lager selv. Kalkylen velger bok (data.prisbok); alt i kalkylen som henter eller lagrer
// prisbiblioteket bruker den boken via bibUrl(). Tom bok-id = hovedboken.
import { api } from "./api";

export type Prisbok = { id: string; navn: string; hoved: boolean; kanEndre: boolean; egen: boolean; eierNavn: string | null };
let aktiv: string | null = null;
export const settAktivBok = (b?: string | null) => { aktiv = b || null; };
export const bibUrl = (bok: string | null | undefined = aktiv) => `/kalkyle/bibliotek${bok ? `?bok=${encodeURIComponent(bok)}` : ""}`;
export const hentPrisboker = async (): Promise<Prisbok[]> => { try { const r = await api("/kalkyle/bibliotek/boker"); const l = r.ok ? await r.json() : null; return Array.isArray(l) && l.length ? l : [{ id: "", navn: "Hovedbok", hoved: true, kanEndre: false, egen: false, eierNavn: null }]; } catch { return [{ id: "", navn: "Hovedbok", hoved: true, kanEndre: false, egen: false, eierNavn: null }]; } };
export const bokNavn = (b: Prisbok) => (b.hoved ? "📗 Hovedbok" : `📘 ${b.navn}${b.egen ? " (din)" : b.eierNavn ? ` (${b.eierNavn})` : ""}`);

// API-laget til de porterte komponentene fra portalen (samme navn og signaturer som portalens api.ts).
// Kallene går ikke rett til serveren: main.tsx sender dem til hovedprosessen, som legger på MTN-reg-nøkkelen
// når brukeren er logget inn – og ellers svarer selv på det 3D-viseren trenger frakoblet.
export const API_URL = "https://api.mtn-reg.no";
export function hentToken() { return "nordmodel"; } // den ekte nøkkelen blir i hovedprosessen
// «Nylig åpnet» i viseren huskes per bruker; i ViddeModel er det én lokal bruker
export function hentInnloggetKontakt(): { id: string; kundeId: string; rolle: string; navn?: string } | null { return { id: "lokal", kundeId: "lokal", rolle: "eier" }; }
export async function api(path: string, opts: RequestInit = {}): Promise<Response> {
  const headers = opts.body instanceof FormData ? { ...(opts.headers as Record<string, string>) } : { "Content-Type": "application/json", ...(opts.headers as Record<string, string>) };
  return fetch(API_URL + path, { ...opts, headers });
}

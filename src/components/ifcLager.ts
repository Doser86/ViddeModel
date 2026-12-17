// Lagrer de siste IFC-modellene i nettleseren (IndexedDB), så en modell som er åpnet før ikke lastes ned igjen.
// Kopien brukes bare når serveren svarer 304 på If-None-Match: da er fila uendret og brukeren har fortsatt tilgang.
// Holder de nyeste MAKS_ANTALL modellene, til sammen høyst MAKS_BYTE. Feiler lagringen (privat modus, fullt), lastes modellen som før.
// Opplysningene om hver modell ligger for seg, så opprydding aldri leser selve modellene inn i minnet.
const DB = "mtn-ifc-lager";
const MAKS_ANTALL = 6, MAKS_BYTE = 1.5e9;
type Om = { nokkel: string; etag: string; brukt: number; str: number };

function apne(): Promise<IDBDatabase> {
  return new Promise((ok, feil) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const n of ["om", "data"]) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => ok(r.result); r.onerror = () => feil(r.error);
  });
}
const vent = <T>(r: IDBRequest<T>) => new Promise<T>((ok, feil) => { r.onsuccess = () => ok(r.result); r.onerror = () => feil(r.error); });

export async function hentLagret(nokkel: string): Promise<{ etag: string; data: ArrayBuffer } | null> {
  try {
    const db = await apne();
    const om = await vent<Om | undefined>(db.transaction("om").objectStore("om").get(nokkel)); if (!om) return null;
    const data = await vent<ArrayBuffer | undefined>(db.transaction("data").objectStore("data").get(nokkel)); if (!data) return null;
    void vent(db.transaction("om", "readwrite").objectStore("om").put({ ...om, brukt: Date.now() }, nokkel)).catch(() => {});
    return { etag: om.etag, data };
  } catch { return null; }
}

export async function lagre(nokkel: string, etag: string, data: ArrayBuffer) {
  try {
    const db = await apne();
    const t = db.transaction(["om", "data"], "readwrite");
    t.objectStore("data").put(data, nokkel); t.objectStore("om").put({ nokkel, etag, brukt: Date.now(), str: data.byteLength } satisfies Om, nokkel);
    await new Promise<void>((ok, feil) => { t.oncomplete = () => ok(); t.onerror = () => feil(t.error); t.onabort = () => feil(t.error); });
    const alle = await vent<Om[]>(db.transaction("om").objectStore("om").getAll());
    alle.sort((a, b) => b.brukt - a.brukt); let sum = 0; const slett: string[] = [];
    alle.forEach((r, i) => { sum += r.str; if (i >= MAKS_ANTALL || sum > MAKS_BYTE) slett.push(r.nokkel); });
    if (slett.length) { const s = db.transaction(["om", "data"], "readwrite"); for (const k of slett) { s.objectStore("om").delete(k); s.objectStore("data").delete(k); } }
  } catch { /* uten lager: modellen lastes ned neste gang */ }
}

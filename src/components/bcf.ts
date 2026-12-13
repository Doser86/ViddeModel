// BCF 2.1 (BIM Collaboration Format) – funn fra modellkontrollen som Solibri, Revit, Navisworks, Dalux og BIMcollab kan lese.
// Én «topic» per funn, med de to delene (IfcGuid) valgt og farget (A rød, B blå) i et synspunkt. Zip-fila lages her uten eksterne bibliotek.
export type BcfFunn = { tittel: string; beskrivelse: string; status: "Open" | "Closed"; type: string; etiketter: string[]; a: string; b: string | null; aNavn: string; bNavn: string | null };
const e = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]!));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16)));

// --- Minimal zip (lagret, uten komprimering) ---
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (d: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function lagZip(filer: { navn: string; data: Uint8Array }[]): Blob {
  const deler: Uint8Array[] = []; const sentral: Uint8Array[] = []; let pos = 0; const enc = new TextEncoder();
  const na = new Date(); const tid = ((na.getHours() << 11) | (na.getMinutes() << 5) | (na.getSeconds() >> 1)) & 0xffff; const dato = (((na.getFullYear() - 1980) << 9) | ((na.getMonth() + 1) << 5) | na.getDate()) & 0xffff;
  for (const f of filer) {
    const navn = enc.encode(f.navn); const crc = crc32(f.data); const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, tid, true); h.setUint16(12, dato, true);
    h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, navn.length, true); h.setUint16(28, 0, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, tid, true); c.setUint16(14, dato, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, navn.length, true); c.setUint32(42, pos, true);
    deler.push(new Uint8Array(h.buffer), navn, f.data); sentral.push(new Uint8Array(c.buffer), navn); pos += 30 + navn.length + f.data.length;
  }
  const str = sentral.reduce((n, x) => n + x.length, 0); const sl = new DataView(new ArrayBuffer(22)); sl.setUint32(0, 0x06054b50, true); sl.setUint16(8, filer.length, true); sl.setUint16(10, filer.length, true); sl.setUint32(12, str, true); sl.setUint32(16, pos, true);
  return new Blob([...deler, ...sentral, new Uint8Array(sl.buffer)] as BlobPart[], { type: "application/octet-stream" });
}

export function lagBcf(funn: BcfFunn[], prosjektNavn: string, forfatter: string): Blob {
  const enc = new TextEncoder(); const na = new Date().toISOString(); const filer: { navn: string; data: Uint8Array }[] = [];
  filer.push({ navn: "bcf.version", data: enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="2.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><DetailedVersion>2.1</DetailedVersion></Version>`) });
  filer.push({ navn: "project.bcfp", data: enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<ProjectExtension xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Project ProjectId="${uuid()}"><Name>${e(prosjektNavn)}</Name></Project><ExtensionSchema></ExtensionSchema></ProjectExtension>`) });
  for (const f of funn) {
    const t = uuid(), v = uuid();
    const markup = `<?xml version="1.0" encoding="UTF-8"?>
<Markup xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Topic Guid="${t}" TopicType="${e(f.type)}" TopicStatus="${f.status}">
    <Title>${e(f.tittel.slice(0, 200))}</Title>
    ${f.etiketter.map((l) => `<Labels>${e(l)}</Labels>`).join("")}
    <CreationDate>${na}</CreationDate>
    <CreationAuthor>${e(forfatter)}</CreationAuthor>
    <Description>${e(f.beskrivelse)}</Description>
  </Topic>
  <Viewpoints Guid="${v}"><Viewpoint>viewpoint.bcfv</Viewpoint></Viewpoints>
</Markup>`;
    const komp = [f.a, f.b].filter(Boolean) as string[];
    const vp = `<?xml version="1.0" encoding="UTF-8"?>
<VisualizationInfo Guid="${v}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Components>
    <Selection>${komp.map((g) => `<Component IfcGuid="${e(g)}" />`).join("")}</Selection>
    <Visibility DefaultVisibility="true" />
    <Coloring><Color Color="FFFF0000"><Component IfcGuid="${e(f.a)}" /></Color>${f.b ? `<Color Color="FF0000FF"><Component IfcGuid="${e(f.b)}" /></Color>` : ""}</Coloring>
  </Components>
</VisualizationInfo>`;
    filer.push({ navn: `${t}/markup.bcf`, data: enc.encode(markup) }, { navn: `${t}/viewpoint.bcfv`, data: enc.encode(vp) });
  }
  return lagZip(filer);
}

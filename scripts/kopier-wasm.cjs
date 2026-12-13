// Kopierer web-ifc sine wasm-filer til public/wasm, der 3D-viseren henter dem (samme sti som i portalen).
const fs = require("node:fs"), path = require("node:path");
const fra = path.join(__dirname, "..", "node_modules", "web-ifc"), til = path.join(__dirname, "..", "public", "wasm");
fs.mkdirSync(til, { recursive: true });
let n = 0; for (const f of fs.readdirSync(fra)) if (f.endsWith(".wasm")) { fs.copyFileSync(path.join(fra, f), path.join(til, f)); n++; }
if (!n) { console.error("Fant ingen wasm-filer i web-ifc"); process.exit(1); }
console.log(`wasm: ${n} filer kopiert`);

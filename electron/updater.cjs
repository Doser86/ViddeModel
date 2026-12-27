// Ser etter nye versjoner av ViddeModel på GitHub og laster ned riktig fil for maskinen.
const { app, net, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const linux = require("./linuxpakke.cjs");
const REPO = "Doser86/ViddeModel";
const LATEST = () => process.env.NORDMODEL_UPDATE_URL || `https://api.github.com/repos/${REPO}/releases/latest`;

function newer(a, b) {
  const pa = String(a).replace(/^v/, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}
function pickAsset(assets, platform = process.platform, appImage = !!process.env.APPIMAGE, arch = process.arch) {
  const by = (re) => assets.find((a) => re.test(a.name));
  if (platform === "win32") return by(/\.exe$/i);
  if (platform === "darwin") return (arch === "x64" ? by(/(x64|intel).*\.dmg$/i) : by(/(arm64|aarch64).*\.dmg$/i)) || by(/\.dmg$/i);
  if (appImage) return by(/\.AppImage$/i);
  return linux.velgFil(assets);
}
let latest = null;
async function check() {
  const r = await net.fetch(LATEST(), { headers: { Accept: "application/vnd.github+json", "User-Agent": "ViddeModel" } });
  if (!r.ok) throw new Error(`GitHub svarte ${r.status}`);
  const rel = await r.json();
  const version = String(rel.tag_name || "").replace(/^v/, "");
  if (!version || rel.draft || rel.prerelease || !newer(version, app.getVersion())) { latest = null; return null; }
  const asset = pickAsset(rel.assets || []);
  latest = { version, current: app.getVersion(), notes: String(rel.body || "").slice(0, 2000), page: rel.html_url, file: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size } : null };
  return latest;
}
/** Kjører et program og svarer true hvis det avsluttet uten feil (false også hvis det ikke finnes eller brukeren avbrøt). */
function kjor(cmd, args) {
  return new Promise((res) => { const p = spawn(cmd, args, { stdio: "ignore" }); p.on("error", () => res(false)); p.on("exit", (c) => res(c === 0)); });
}

async function install(onProgress) {
  if (!latest) await check();
  if (!latest) return { upToDate: true };
  if (!latest.file) { await shell.openExternal(latest.page); return { opened: "page" }; }
  const dir = app.getPath("downloads"); fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, latest.file.name); const tmp = target + ".part";
  const r = await net.fetch(latest.file.url, { headers: { "User-Agent": "ViddeModel" } });
  if (!r.ok || !r.body) throw new Error(`Nedlastingen feilet (${r.status})`);
  const total = Number(r.headers.get("content-length")) || latest.file.size || 0;
  const out = fs.createWriteStream(tmp); let got = 0, last = 0; const reader = r.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; got += value.length;
    if (!out.write(Buffer.from(value))) await new Promise((res) => out.once("drain", res));
    if (total && Date.now() - last > 200) { last = Date.now(); onProgress?.(got / total); } }
  await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  if (total && got < total) { fs.rmSync(tmp, { force: true }); throw new Error("Nedlastingen ble avbrutt"); }
  fs.renameSync(tmp, target); onProgress?.(1);
  // Installer på plass og start den nye versjonen, som vanlige programmer gjør. Mac (usignert .dmg) og avbrutt/feilet
  // installasjon faller tilbake til å åpne fila.
  if (process.platform === "linux" && process.env.APPIMAGE && /\.AppImage$/i.test(target)) {
    const gammel = process.env.APPIMAGE; const ny = gammel + ".ny";
    fs.copyFileSync(target, ny); fs.chmodSync(ny, 0o755); fs.renameSync(ny, gammel);
    app.relaunch({ execPath: gammel }); app.exit(0); return { file: target, how: "installed" };
  }
  if (process.platform === "linux" && /\.(deb|rpm)$/i.test(target) && (await linux.installerPakke(target))) {
    app.relaunch(); app.exit(0); return { file: target, how: "installed" };
  }
  if (process.platform === "win32" && /\.exe$/i.test(target)) {
    spawn(target, ["/S", "--force-run"], { detached: true, stdio: "ignore" }).unref(); app.exit(0); return { file: target, how: "installed" };
  }
  if (/\.AppImage$/i.test(target)) { fs.chmodSync(target, 0o755); shell.showItemInFolder(target); return { file: target, how: "appimage" }; }
  const err = await shell.openPath(target);
  if (err) { shell.showItemInFolder(target); return { file: target, how: "folder" }; }
  return { file: target, how: "opened" };
}
module.exports = { check, install, newer, pickAsset };

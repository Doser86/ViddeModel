// ViddeModel – 3D-viseren fra MTN-reg som skrivebordsprogram. Modeller åpnes fra PC-en helt frakoblet.
// Er brukeren logget inn med MTN-reg, går portalkallene (prosjektmodeller, kalkyle) via hovedprosessen med nøkkelen.
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, protocol, net } = require("electron");
const { settOppMeny } = require("./meny.cjs");
const { pathToFileURL } = require("node:url");
// Programmet lastes fra app://nordmodel/ (ikke file://), så 3D-viseren kan hente wasm-filene sine med fetch
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const path = require("node:path");
const DIST = path.join(__dirname, "..", "dist");
const fs = require("node:fs");
const updater = require("./updater.cjs");
const mtnreg = require("./mtnreg.cjs");
let mainWin = null;

// Programmet het NordModel før 0.2.0. Første gang kopieres innstillingene fra den gamle datamappen
// (den gamle mappen blir liggende urørt).
try {
  const gammel = path.join(app.getPath("appData"), "NordModel");
  const ny = app.getPath("userData");
  const fil = "nordmodel.json";
  if (gammel !== ny && fs.existsSync(path.join(gammel, fil)) && !fs.existsSync(path.join(ny, fil))) {
    fs.mkdirSync(ny, { recursive: true });
    fs.copyFileSync(path.join(gammel, fil), path.join(ny, fil));
  }
} catch { /* starter med tomme innstillinger */ }

// ---------- innstillinger (fil i appens datamappe) ----------
const PROFIL = () => path.join(app.getPath("userData"), "nordmodel.json");
let profilMinne = null;
function profil() { if (profilMinne) return profilMinne; try { profilMinne = JSON.parse(fs.readFileSync(PROFIL(), "utf8")); } catch { profilMinne = {}; } return profilMinne; }
function settProfil(p) { profilMinne = { ...profil(), ...p }; fs.mkdirSync(path.dirname(PROFIL()), { recursive: true }); fs.writeFileSync(PROFIL(), JSON.stringify(profilMinne, null, 2)); return profilMinne; }

// ---------- MTN-reg-nøkkelen: kryptert med operativsystemets nøkkelring når det er mulig ----------
function lagreNokkel(t) {
  if (!t) { settProfil({ mtnNokkel: null }); return; }
  let v = { ren: t };
  try { if (safeStorage.isEncryptionAvailable()) v = { kryptert: safeStorage.encryptString(t).toString("base64") }; } catch { /* uten kryptering */ }
  settProfil({ mtnNokkel: v });
}
function lesNokkel() {
  const v = profil().mtnNokkel; if (!v) return null;
  try { if (v.kryptert) return safeStorage.decryptString(Buffer.from(v.kryptert, "base64")); } catch { return null; }
  return v.ren || null;
}
mtnreg.narUtlogget(() => { lagreNokkel(null); if (mainWin) mainWin.webContents.send("mtn-utlogget"); });
const feil = (e) => ({ feil: String((e && e.message) || e) });

ipcMain.handle("mtn.status", async () => {
  if (!mtnreg.harToken()) return { connected: false, user: null };
  return { connected: mtnreg.harToken(), user: await mtnreg.meg() };
});
ipcMain.handle("mtn.login", async (_e, epost, passord) => {
  try { const r = await mtnreg.loggInn(String(epost || ""), String(passord || "")); if (r.velg) return { velg: r.velg, valgToken: r.valgToken }; lagreNokkel(r.token); return { ok: true, user: await mtnreg.meg() }; }
  catch (e) { return feil(e); }
});
ipcMain.handle("mtn.chooseCustomer", async (_e, kontaktId, valgToken) => {
  try { const r = await mtnreg.velgKunde(String(kontaktId || ""), String(valgToken || "")); lagreNokkel(r.token); return { ok: true, user: await mtnreg.meg() }; }
  catch (e) { return feil(e); }
});
ipcMain.handle("mtn.logout", async () => { await mtnreg.loggUt(); lagreNokkel(null); return true; });

// ---------- API-kall fra 3D-viseren ----------
// Frakoblet svarer ViddeModel selv på det viseren trenger for å vise filer fra PC-en; resten krever innlogging.
const J = (obj, status = 200) => ({ status, body: Buffer.from(JSON.stringify(obj)), contentType: "application/json" });
ipcMain.handle("nm-api", async (_e, req) => {
  const method = String(req?.method || "GET").toUpperCase(); const sti = String(req?.path || "/");
  const s = sti.split("?")[0];
  if (!mtnreg.harToken()) {
    if (s === "/kunde-auth/meg") return J({ navn: "", type: "bygg" }); // alle visningsvalg er tilgjengelige frakoblet
    if (s === "/modell-eksport/modeller" || s === "/prosjekter" || s === "/kalkyle/mine") return J([]);
    return J({ feil: "Logg inn med MTN-reg for å bruke dette" }, 401);
  }
  try {
    let body = req.body ?? null;
    if (body && typeof body !== "string") body = Buffer.from(body);
    return await mtnreg.videresend(method, sti, body, req.contentType || null);
  } catch (e) {
    if (e instanceof mtnreg.IkkeInnlogget) return J({ feil: String(e.message) }, 401);
    return J({ feil: "Får ikke kontakt med MTN-reg" }, 503);
  }
});

// Fil fra PC-en (Åpne-knappen eller dobbeltklikk på en .ifc-fil)
const TYPER = ["ifc", "stl", "obj", "glb", "gltf", "3mf"];
function lesFil(fil) { const b = fs.readFileSync(fil); return { navn: path.basename(fil), data: new Uint8Array(b.buffer, b.byteOffset, b.byteLength), sist: fs.statSync(fil).mtimeMs }; }
ipcMain.handle("nm-aapne", async () => {
  const r = await dialog.showOpenDialog({ title: "Åpne modell", filters: [{ name: "3D-modeller", extensions: TYPER }], properties: ["openFile", "multiSelections"] });
  if (r.canceled) return []; return r.filePaths.map(lesFil);
});
let startFiler = process.argv.slice(1).filter((a) => TYPER.includes(path.extname(a).slice(1).toLowerCase()) && fs.existsSync(a));
ipcMain.handle("nm-startfiler", () => { const l = startFiler.map(lesFil); startFiler = []; return l; });
ipcMain.handle("nm-profil", () => { const { mtnNokkel, ...pr } = profil(); return pr; });
ipcMain.handle("nm-sett-profil", (_e, p) => { const { mtnNokkel, ...inn } = p || {}; const { mtnNokkel: _n, ...pr } = settProfil(inn); return pr; });
ipcMain.handle("nm-ekstern", (_e, url) => { if (/^https:\/\//.test(String(url))) shell.openExternal(String(url)); return true; });

ipcMain.handle("update.check", async (_e, manual) => { try { const u = await updater.check(); if (u && (manual || profil().updateSkip !== u.version)) return u; } catch (e) { console.log("update-check", e.message); } return null; });
ipcMain.handle("update.install", () => updater.install((p) => mainWin && mainWin.webContents.send("update-progress", p)));
ipcMain.handle("update.skip", (_e, v) => { settProfil({ updateSkip: v }); return true; });

function lagVindu() {
  const w = new BrowserWindow({
    width: 1500, height: 940, backgroundColor: "#0f172a", title: "ViddeModel",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  w.webContents.on("console-message", (_e, lvl, msg) => { if (process.env.NORDMODEL_LOGG) console.log(`[r${lvl}] ${msg}`); });
  if (process.env.NORDMODEL_DEV) w.loadURL(process.env.NORDMODEL_DEV);
  else w.loadURL("app://nordmodel/index.html");
  if (process.env.NORDMODEL_SHOT) setTimeout(async () => {
    try { const img = await w.webContents.capturePage(); fs.writeFileSync(process.env.NORDMODEL_SHOT, img.toPNG()); console.log("SHOT-OK"); } catch (e) { console.log("shot-feil", e.message); }
    app.quit();
  }, Number(process.env.NORDMODEL_SHOT_MS || 4000));
  mainWin = w;
  const sjekk = () => updater.check().then((u) => { if (u && profil().updateSkip !== u.version) w.webContents.send("update", u); }).catch((e) => console.log("upd", e.message));
  if (!process.env.NORDMODEL_SHOT && !process.env.NORDMODEL_NOUPDATE) { setTimeout(sjekk, 8000); setInterval(sjekk, 6 * 3600 * 1000); }
  return w;
}

// Én kjørende ViddeModel: dobbeltklikk på en ny fil åpner den i vinduet som allerede er åpent
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_e, argv) => {
    const filer = argv.slice(1).filter((a) => TYPER.includes(path.extname(a).slice(1).toLowerCase()) && fs.existsSync(a));
    if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); if (filer.length) mainWin.webContents.send("nm-filer", filer.map(lesFil)); }
  });
  app.on("open-file", (e, fil) => { e.preventDefault(); if (mainWin) mainWin.webContents.send("nm-filer", [lesFil(fil)]); else startFiler.push(fil); }); // Mac
  app.whenReady().then(() => {
    protocol.handle("app", (req) => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "") || "index.html";
      const fil = path.normalize(path.join(DIST, rel));
      if (!fil.startsWith(DIST)) return new Response("Ikke tillatt", { status: 403 });
      if (!fs.existsSync(fil)) return new Response("Fant ikke " + rel, { status: 404 });
      return net.fetch(pathToFileURL(fil).toString());
    });
    try { const t = lesNokkel(); if (t && mtnreg.erNordNokkel(t)) mtnreg.settToken(t); else if (t) lagreNokkel(null); } catch { /* frakoblet */ }
    settOppMeny({
      navn: "ViddeModel", nettside: "https://github.com/Doser86/ViddeModel", oppdater: updater,
      visOppdatering: (u) => mainWin && mainWin.webContents.send("update", u),
      fil: [{ id: "aapne", tekst: "Åpne modell …", tast: "CmdOrCtrl+O" }, { id: "lukkAlle", tekst: "Lukk alle modeller", tast: "CmdOrCtrl+W" }, "-",
        { id: "loggInn", tekst: "Logg inn med MTN-reg …" }, { id: "loggUt", tekst: "Logg ut av MTN-reg" }],
      vis: [{ id: "tabeller", tekst: "Vis eller skjul mengder og materialer", tast: "CmdOrCtrl+M" }, { id: "side", tekst: "Tabeller ved siden av eller under" }],
      ord: {
        "Åpne modell …": { en: "Open model …", sv: "Öppna modell …", da: "Åbn model …", de: "Modell öffnen …", pl: "Otwórz model …" },
        "Lukk alle modeller": { en: "Close all models", sv: "Stäng alla modeller", da: "Luk alle modeller", de: "Alle Modelle schließen", pl: "Zamknij wszystkie modele" },
        "Logg inn med MTN-reg …": { en: "Sign in with MTN-reg …", sv: "Logga in med MTN-reg …", da: "Log ind med MTN-reg …", de: "Mit MTN-reg anmelden …", pl: "Zaloguj się przez MTN-reg …" },
        "Logg ut av MTN-reg": { en: "Sign out of MTN-reg", sv: "Logga ut från MTN-reg", da: "Log ud af MTN-reg", de: "Von MTN-reg abmelden", pl: "Wyloguj z MTN-reg" },
        "Vis eller skjul mengder og materialer": { en: "Show or hide quantities and materials", sv: "Visa eller dölj mängder och material", da: "Vis eller skjul mængder og materialer", de: "Mengen und Materialien ein-/ausblenden", pl: "Pokaż lub ukryj ilości i materiały" },
        "Tabeller ved siden av eller under": { en: "Tables beside or below", sv: "Tabeller bredvid eller under", da: "Tabeller ved siden af eller under", de: "Tabellen daneben oder darunter", pl: "Tabele obok lub pod spodem" },
      },
    });
    lagVindu(); app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) lagVindu(); });
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}

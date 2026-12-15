// Programmenyen (Fil, Rediger, Vis, Hjelp) – felles for Vidde-programmene.
// Valg som krever skjermbildet sendes som kommando-id over «meny»; skjermbildet melder selv hvilke kommandoer
// som finnes akkurat nå (meny.status), og bare de er aktive. Menyteksten følger språket skjermbildet melder.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");

const ORD = {
  Fil: { en: "File", sv: "Arkiv", da: "Filer", de: "Datei", pl: "Plik" },
  Rediger: { en: "Edit", sv: "Redigera", da: "Rediger", de: "Bearbeiten", pl: "Edycja" },
  Vis: { en: "View", sv: "Visa", da: "Vis", de: "Ansicht", pl: "Widok" },
  Hjelp: { en: "Help", sv: "Hjälp", da: "Hjælp", de: "Hilfe", pl: "Pomoc" },
  Angre: { en: "Undo", sv: "Ångra", da: "Fortryd", de: "Rückgängig", pl: "Cofnij" },
  "Gjør om": { en: "Redo", sv: "Gör om", da: "Annuller fortryd", de: "Wiederholen", pl: "Ponów" },
  "Klipp ut": { en: "Cut", sv: "Klipp ut", da: "Klip", de: "Ausschneiden", pl: "Wytnij" },
  Kopier: { en: "Copy", sv: "Kopiera", da: "Kopiér", de: "Kopieren", pl: "Kopiuj" },
  "Lim inn": { en: "Paste", sv: "Klistra in", da: "Sæt ind", de: "Einfügen", pl: "Wklej" },
  "Merk alt": { en: "Select all", sv: "Markera allt", da: "Vælg alt", de: "Alles auswählen", pl: "Zaznacz wszystko" },
  "Søk": { en: "Find", sv: "Sök", da: "Søg", de: "Suchen", pl: "Szukaj" },
  "Zoom inn": { en: "Zoom in", sv: "Zooma in", da: "Zoom ind", de: "Vergrößern", pl: "Powiększ" },
  "Zoom ut": { en: "Zoom out", sv: "Zooma ut", da: "Zoom ud", de: "Verkleinern", pl: "Pomniejsz" },
  "Faktisk størrelse": { en: "Actual size", sv: "Faktisk storlek", da: "Faktisk størrelse", de: "Originalgröße", pl: "Rzeczywisty rozmiar" },
  Fullskjerm: { en: "Full screen", sv: "Helskärm", da: "Fuld skærm", de: "Vollbild", pl: "Pełny ekran" },
  "Bytt mellom lyst og mørkt": { en: "Switch light/dark", sv: "Växla ljust/mörkt", da: "Skift lyst/mørkt", de: "Hell/Dunkel wechseln", pl: "Przełącz jasny/ciemny" },
  "Se etter oppdateringer …": { en: "Check for updates …", sv: "Sök efter uppdateringar …", da: "Søg efter opdateringer …", de: "Nach Updates suchen …", pl: "Sprawdź aktualizacje …" },
  "Nettside": { en: "Website", sv: "Webbplats", da: "Hjemmeside", de: "Webseite", pl: "Strona internetowa" },
  "Om {0}": { en: "About {0}", sv: "Om {0}", da: "Om {0}", de: "Über {0}", pl: "O programie {0}" },
  Avslutt: { en: "Quit", sv: "Avsluta", da: "Afslut", de: "Beenden", pl: "Zakończ" },
  "Du har nyeste versjon ({0}).": { en: "You have the latest version ({0}).", sv: "Du har senaste versionen ({0}).", da: "Du har den nyeste version ({0}).", de: "Sie haben die neueste Version ({0}).", pl: "Masz najnowszą wersję ({0})." },
  "Kunne ikke se etter oppdateringer. Sjekk nettet og prøv igjen.": { en: "Could not check for updates. Check your connection and try again.", sv: "Kunde inte söka efter uppdateringar. Kontrollera nätet och försök igen.", da: "Kunne ikke søge efter opdateringer. Tjek nettet og prøv igen.", de: "Konnte nicht nach Updates suchen. Prüfen Sie die Verbindung.", pl: "Nie można sprawdzić aktualizacji. Sprawdź połączenie." },
  "Versjon {0}": { en: "Version {0}", sv: "Version {0}", da: "Version {0}", de: "Version {0}", pl: "Wersja {0}" },
};

function sprakKode(s) { const k = String(s || "nb").toLowerCase(); return k.startsWith("en") ? "en" : ["sv", "da", "de", "pl"].includes(k.slice(0, 2)) ? k.slice(0, 2) : "nb"; }

/**
 * Setter programmenyen og holder den oppdatert. `ord` er programmets egne menytekster (samme form som ORD);
 * `fil`, `vis` og `hjelp` er lister med { id, tekst, tast? } eller "-" for skillelinje.
 * `oppdater` er programmets updater; `visOppdatering(info)` viser banneret når en ny versjon finnes.
 * `bareVisTaster`: skjermbildet har egne hurtigtaster, så menyen bare viser dem (to håndteringer ville gjort valget to ganger).
 */
function settOppMeny({ navn, nettside, ord = {}, fil = [], vis = [], hjelp = [], oppdater, visOppdatering, fast = {}, avslutt = () => app.quit(), avsluttTast = "CmdOrCtrl+Q", sokTast = "CmdOrCtrl+F", bareVisTaster = false }) {
  let sprak = "nb"; let aktive = new Set(); const alleOrd = { ...ORD, ...ord };
  const t = (s, ...a) => { const o = alleOrd[s]; let u = sprak !== "nb" && o && o[sprak] ? o[sprak] : s; a.forEach((v, i) => { u = u.replace(`{${i}}`, v); }); return u; };
  const send = (id) => { const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]; if (w) w.webContents.send("meny", id); };
  const punkt = (p) => (p === "-" ? { type: "separator" } : fast[p.id]
    ? { label: t(p.tekst), accelerator: p.tast, click: fast[p.id] }
    : { label: t(p.tekst), accelerator: p.tast, registerAccelerator: !bareVisTaster, enabled: aktive.has(p.id), click: () => send(p.id) });
  async function sjekkOppdatering() {
    const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    try { const u = oppdater && await oppdater.check(); if (u) { visOppdatering && visOppdatering(u); return; }
      dialog.showMessageBox(w, { type: "info", title: navn, message: t("Du har nyeste versjon ({0}).", app.getVersion()) });
    } catch { dialog.showMessageBox(w, { type: "warning", title: navn, message: t("Kunne ikke se etter oppdateringer. Sjekk nettet og prøv igjen.") }); }
  }
  function om() { const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]; dialog.showMessageBox(w, { type: "info", title: t("Om {0}", navn), message: navn, detail: `${t("Versjon {0}", app.getVersion())}\nHøve Automasjon & Design` }); }
  const egenAngre = (id, rolle, tekst, tast) => (aktive.has(id) ? { label: t(tekst), accelerator: tast, registerAccelerator: false, click: () => send(id) } : { label: t(tekst), accelerator: tast, role: rolle });
  function bygg() {
    const mal = [
      ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
      { label: t("Fil"), submenu: [...fil.map(punkt), ...(fil.length ? [{ type: "separator" }] : []), process.platform === "darwin" ? { role: "close" } : { label: t("Avslutt"), accelerator: avsluttTast || undefined, click: avslutt }] },
      { label: t("Rediger"), submenu: [
        egenAngre("angre", "undo", "Angre", "CmdOrCtrl+Z"), egenAngre("gjorOm", "redo", "Gjør om", process.platform === "win32" ? "Ctrl+Y" : "Shift+CmdOrCtrl+Z"), { type: "separator" },
        { label: t("Klipp ut"), role: "cut" }, { label: t("Kopier"), role: "copy" }, { label: t("Lim inn"), role: "paste" }, { label: t("Merk alt"), role: "selectAll" },
        ...(aktive.has("sok") ? [{ type: "separator" }, { label: t("Søk"), accelerator: sokTast, registerAccelerator: !bareVisTaster, click: () => send("sok") }] : []),
      ] },
      { label: t("Vis"), submenu: [
        ...vis.map(punkt), ...(vis.length ? [{ type: "separator" }] : []),
        ...(aktive.has("tema") ? [{ label: t("Bytt mellom lyst og mørkt"), click: () => send("tema") }, { type: "separator" }] : []),
        { label: t("Zoom inn"), role: "zoomIn", accelerator: "CmdOrCtrl+=" }, { label: t("Zoom ut"), role: "zoomOut" }, { label: t("Faktisk størrelse"), role: "resetZoom" },
        { type: "separator" }, { label: t("Fullskjerm"), role: "togglefullscreen" },
      ] },
      { label: t("Hjelp"), submenu: [
        ...hjelp.map(punkt), ...(hjelp.length ? [{ type: "separator" }] : []),
        ...(oppdater ? [{ label: t("Se etter oppdateringer …"), click: sjekkOppdatering }] : []),
        ...(nettside ? [{ label: t("Nettside"), click: () => shell.openExternal(nettside) }] : []),
        { type: "separator" }, { label: t("Om {0}", navn), click: om },
      ] },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(mal));
  }
  ipcMain.on("meny.status", (_e, s) => {
    const nyS = sprakKode(s && s.sprak); const nyA = new Set(Array.isArray(s && s.kommandoer) ? s.kommandoer : []);
    if (nyS === sprak && nyA.size === aktive.size && [...nyA].every((k) => aktive.has(k))) return;
    sprak = nyS; aktive = nyA; bygg();
  });
  bygg();
}

module.exports = { settOppMeny };

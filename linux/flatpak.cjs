#!/usr/bin/env node
// Lager Flatpak-oppskriften for et Vidde-program av det electron-builder allerede har bygget (linux-unpacked),
// så Flatpak-utgaven er nøyaktig samme program som .deb, .rpm og AppImage.
//   node linux/flatpak.cjs --app <mappe med package.json> --unpacked <linux-unpacked> --ut <mappe>
// Bygg deretter med flatpak-builder (CI: flathub-infra/flatpak-github-actions):
//   flatpak-builder --user --install-deps-from=flathub --repo=repo bygg <ut>/<id>.yml && flatpak build-bundle repo <navn>.flatpak <id>
//
// Data: Electron leser innstillingene fra ~/.config/<program> som i de andre pakkene (XDG_CONFIG_HOME settes tilbake i
// startskriptet), så innstillinger, innlogginger, lisenser og prosjekter følger med uansett pakkeformat.
// Sandkassen beholdes (zypak). Tilgang: hjemmemappen, NAS-monteringer (/mnt, /var/mnt, /run/media), skrivere, GPU.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const APP = path.resolve(arg("--app") || ".");
const UNPACKED = path.resolve(arg("--unpacked") || "");
const UT = path.resolve(arg("--ut") || "flatpak-bygg");
const stopp = (t) => { console.error(`FEIL: ${t}`); process.exit(1); };

const pj = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8"));
const b = pj.build || {};
const L = b.linux || {};
const produkt = b.productName || pj.productName || pj.name;
const exe = L.executableName || pj.name;
const id = `no.mtnreg.${produkt.replace(/[^A-Za-z0-9]/g, "")}`;
const versjon = pj.version;
const oppsummering = L.synopsis || (L.desktop && L.desktop.entry && L.desktop.entry.Comment) || String(pj.description || produkt).replace(/^[^–-]*[–-]\s*/, "");
const stor = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
const beskrivelse = String(pj.description || oppsummering);
const lisens = /^MIT License/m.test((() => { try { return fs.readFileSync(path.join(APP, "LICENSE"), "utf8"); } catch { try { return fs.readFileSync(path.join(APP, "..", "LICENSE"), "utf8"); } catch { return ""; } } })()) ? "MIT" : "LicenseRef-proprietary";
const hjemmeside = pj.homepage || (b.publish && [].concat(b.publish)[0] && `https://github.com/${[].concat(b.publish)[0].owner}/${[].concat(b.publish)[0].repo}`) || "https://github.com/Doser86";

if (!fs.existsSync(path.join(UNPACKED, exe))) stopp(`fant ikke ${exe} i ${UNPACKED} (kjør electron-builder --linux først)`);

// Filtypene og mime-typene, slik electron-builder lager dem for .deb og .rpm
const assoc = [].concat(b.fileAssociations || []);
const mime = new Set([].concat(L.mimeTypes || []));
const egne = [];
for (const a of assoc) {
  if (!a.mimeType) continue;
  mime.add(a.mimeType);
  if (!/\/x-/.test(a.mimeType)) continue; // standardtyper (application/pdf, model/stl …) kjenner systemet fra før
  for (const e of [].concat(a.ext)) egne.push({ type: a.mimeType, ext: e, tekst: a.description || a.name || e });
}
const entry = Object.assign({}, (L.desktop && L.desktop.entry) || {});
for (const s of [].concat(pj.build.protocols || [])) for (const p of [].concat(s.schemes || [])) mime.add(`x-scheme-handler/${p}`);
const mimeTekst = entry.MimeType || (mime.size ? [...mime].join(";") + ";" : "");

fs.rmSync(UT, { recursive: true, force: true });
const FILER = path.join(UT, "filer");
fs.mkdirSync(FILER, { recursive: true });
fs.cpSync(UNPACKED, path.join(FILER, "app"), { recursive: true, verbatimSymlinks: true });

// Ikon: største PNG fra build/icons (eller build/icon.png, ikon.png), skalert til de vanlige størrelsene
const ikonKilder = [L.icon && path.join(APP, L.icon), path.join(APP, "build", "icons"), path.join(APP, "build", "icon.png"), path.join(APP, "ikon.png")].filter(Boolean);
let ikon = null;
for (const k of ikonKilder) {
  if (!fs.existsSync(k)) continue;
  if (fs.statSync(k).isDirectory()) {
    const p = fs.readdirSync(k).filter((f) => /^\d+x\d+\.png$/.test(f)).sort((x, y) => parseInt(y) - parseInt(x));
    if (p.length) { ikon = path.join(k, p[0]); break; }
  } else { ikon = k; break; }
}
if (!ikon) stopp("fant ikke noe ikon");
const magick = (() => { for (const m of ["magick", "convert"]) { try { execFileSync(m, ["-version"], { stdio: "ignore" }); return m; } catch { /* prøv neste */ } } return null; })();
if (!magick) stopp("ImageMagick mangler (magick/convert)");
const STR = [512, 256, 128, 64, 48, 32];
for (const s of STR) execFileSync(magick, [ikon, "-resize", `${s}x${s}`, "-background", "none", "-gravity", "center", "-extent", `${s}x${s}`, path.join(FILER, `ikon-${s}.png`)]);

// Startskriptet: samme datamappe som de andre pakkene, riktig ikon på Wayland, Chromium-sandkassen gjennom zypak
fs.writeFileSync(path.join(FILER, "vidde-start"), `#!/bin/sh
# ${produkt} i Flatpak. Innstillinger og data i ~/.config som ved .deb/.rpm/AppImage, så ingenting går tapt ved bytte.
export XDG_CONFIG_HOME="$HOME/.config"
export TMPDIR="\${XDG_RUNTIME_DIR}/app/\${FLATPAK_ID}"
export CHROME_DESKTOP="${id}.desktop"
exec zypak-wrapper /app/main/${exe} "$@"
`, { mode: 0o755 });

const kategorier = entry.Categories || `${L.category || "Utility"};`;
const desktop = ["[Desktop Entry]", "Type=Application", `Name=${entry.Name || produkt}`,
  entry.GenericName ? `GenericName=${entry.GenericName}` : null, `Comment=${entry.Comment || oppsummering}`,
  `Exec=vidde-start %U`, `Icon=${id}`, "Terminal=false", `Categories=${kategorier}`,
  mimeTekst ? `MimeType=${mimeTekst}` : null, entry.Keywords ? `Keywords=${entry.Keywords}` : null,
  `StartupWMClass=${exe}`, "StartupNotify=true"].filter(Boolean).join("\n") + "\n";
fs.writeFileSync(path.join(FILER, `${id}.desktop`), desktop);

const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
fs.writeFileSync(path.join(FILER, `${id}.metainfo.xml`), `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>${id}</id>
  <name>${x(produkt)}</name>
  <summary>${x(stor(oppsummering))}</summary>
  <metadata_license>CC0-1.0</metadata_license>
  <project_license>${lisens}</project_license>
  <developer id="no.mtnreg"><name>Høve Automasjon &amp; Design</name></developer>
  <description><p>${x(beskrivelse)}</p></description>
  <launchable type="desktop-id">${id}.desktop</launchable>
  <url type="homepage">${x(hjemmeside)}</url>
  <content_rating type="oars-1.1"/>
  <releases><release version="${versjon}" date="${new Date().toISOString().slice(0, 10)}"/></releases>
</component>
`);
if (egne.length) {
  fs.writeFileSync(path.join(FILER, "mime.xml"), `<?xml version="1.0" encoding="utf-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
${egne.map((m) => `  <mime-type type="${m.type}">\n    <comment>${x(m.tekst)}</comment>\n    <glob pattern="*.${m.ext}"/>\n  </mime-type>`).join("\n")}
</mime-info>
`);
}

const finish = ["--share=ipc", "--share=network", "--socket=wayland", "--socket=fallback-x11", "--socket=pulseaudio", "--socket=cups",
  "--device=dri", "--filesystem=home", "--filesystem=/mnt", "--filesystem=/var/mnt", "--filesystem=/media", "--filesystem=/run/media",
  "--talk-name=org.freedesktop.Notifications", "--talk-name=org.freedesktop.secrets", "--talk-name=org.kde.kwalletd5",
  "--talk-name=org.kde.kwalletd6", "--talk-name=org.kde.StatusNotifierWatcher", "--env=ELECTRON_TRASH=gio"];
const y = (s) => JSON.stringify(s); // YAML godtar JSON-strenger
fs.writeFileSync(path.join(UT, `${id}.yml`), `# Laget av linux/flatpak.cjs for ${produkt} ${versjon} – ikke rediger for hånd.
app-id: ${id}
runtime: org.freedesktop.Platform
runtime-version: '25.08'
sdk: org.freedesktop.Sdk
base: org.electronjs.Electron2.BaseApp
base-version: '25.08'
command: vidde-start
separate-locales: false
finish-args:
${finish.map((f) => `  - ${f}`).join("\n")}
modules:
  - name: ${exe}
    buildsystem: simple
    sources:
      - type: dir
        path: filer
    build-commands:
      - cp -a app /app/main
      - rm -f /app/main/chrome-sandbox
      - install -Dm755 vidde-start /app/bin/vidde-start
      - install -Dm644 ${y(id + ".desktop")} /app/share/applications/${y(id + ".desktop")}
      - install -Dm644 ${y(id + ".metainfo.xml")} /app/share/metainfo/${y(id + ".metainfo.xml")}
${STR.map((s) => `      - install -Dm644 ikon-${s}.png /app/share/icons/hicolor/${s}x${s}/apps/${id}.png`).join("\n")}
${egne.length ? `      - install -Dm644 mime.xml /app/share/mime/packages/${id}.xml\n` : ""}`);
fs.writeFileSync(path.join(UT, "id.txt"), id + "\n");
console.log(`ok: ${UT}/${id}.yml (${produkt} ${versjon}, ${exe}${egne.length ? `, ${egne.length} egne filtyper` : ""})`);

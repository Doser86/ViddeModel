// Hvilken Linux-pakke programmet kjører fra (deb, rpm, AppImage eller Flatpak), og hvordan en ny versjon installeres.
// Bazzite, Silverblue og andre bildebaserte Fedora-systemer (rpm-ostree) installerer ikke rpm-filer direkte – der brukes Flatpak eller AppImage.
const fs = require("node:fs");
const { spawn, spawnSync } = require("node:child_process");

function format() {
  if (process.platform !== "linux") return null;
  if (process.env.FLATPAK_ID || fs.existsSync("/.flatpak-info")) return "flatpak";
  if (process.env.APPIMAGE) return "appimage";
  try { if (spawnSync("rpm", ["-qf", process.execPath], { stdio: "ignore", timeout: 5000 }).status === 0) return "rpm"; } catch { /* ingen rpm */ }
  return "deb";
}
const bildebasert = () => fs.existsSync("/run/ostree-booted");
const MONSTER = { flatpak: [/\.flatpak$/i], appimage: [/\.AppImage$/i], rpm: [/x86_64\.rpm$/i, /\.rpm$/i], deb: [/amd64\.deb$/i, /\.deb$/i] };
/** Fila på utgivelsen som passer installasjonen som kjører nå. */
function velgFil(assets, f = format()) {
  for (const re of MONSTER[f] || []) { const a = (assets || []).find((x) => re.test(x.name)); if (a) return a; }
  return null;
}
function kjor(cmd, args) {
  return new Promise((res) => {
    let p; try { p = spawn(cmd, args, { stdio: "ignore" }); } catch { return res(false); }
    p.on("error", () => res(false)); p.on("exit", (c) => res(c === 0));
  });
}
/** Installerer en nedlastet .deb/.rpm med pkexec (vinduet som spør om passordet). Svarer false når det ikke går – da åpnes fila i stedet. */
async function installerPakke(fil) {
  if (/\.deb$/i.test(fil)) {
    // apt-get henter også avhengigheter som mangler (dpkg -i gjør ikke det)
    if (fs.existsSync("/usr/bin/apt-get") && (await kjor("pkexec", ["apt-get", "install", "-y", fil]))) return true;
    return kjor("pkexec", ["dpkg", "-i", fil]);
  }
  if (/\.rpm$/i.test(fil)) {
    if (bildebasert()) return false;
    if (fs.existsSync("/usr/bin/dnf") && (await kjor("pkexec", ["dnf", "install", "-y", fil]))) return true;
    if (fs.existsSync("/usr/bin/zypper") && (await kjor("pkexec", ["zypper", "--non-interactive", "install", "--allow-unsigned-rpm", fil]))) return true;
    return kjor("pkexec", ["rpm", "-U", "--replacepkgs", fil]);
  }
  return false;
}
module.exports = { format, bildebasert, velgFil, installerPakke };

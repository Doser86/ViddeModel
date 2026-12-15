const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("viddeMeny", {
  status: (s) => ipcRenderer.send("meny.status", s),
  onKommando: (cb) => ipcRenderer.on("meny", (_e, id) => cb(id)),
});
contextBridge.exposeInMainWorld("nordmodel", {
  api: (req) => ipcRenderer.invoke("nm-api", req),
  aapne: () => ipcRenderer.invoke("nm-aapne"),
  startfiler: () => ipcRenderer.invoke("nm-startfiler"),
  onFiler: (cb) => ipcRenderer.on("nm-filer", (_e, l) => cb(l)),
  profil: () => ipcRenderer.invoke("nm-profil"),
  settProfil: (p) => ipcRenderer.invoke("nm-sett-profil", p),
  ekstern: (url) => ipcRenderer.invoke("nm-ekstern", url),
  update: {
    check: (manual) => ipcRenderer.invoke("update.check", manual),
    install: () => ipcRenderer.invoke("update.install"),
    skip: (v) => ipcRenderer.invoke("update.skip", v),
    onAvailable: (cb) => ipcRenderer.on("update", (_e, i) => cb(i)),
    onProgress: (cb) => ipcRenderer.on("update-progress", (_e, p) => cb(p)),
  },
  mtn: {
    status: () => ipcRenderer.invoke("mtn.status"),
    login: (epost, passord) => ipcRenderer.invoke("mtn.login", epost, passord),
    chooseCustomer: (kontaktId, valgToken) => ipcRenderer.invoke("mtn.chooseCustomer", kontaktId, valgToken),
    logout: () => ipcRenderer.invoke("mtn.logout"),
    onLoggedOut: (cb) => ipcRenderer.on("mtn-utlogget", () => cb()),
  },
});

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { startOversetter } from "./oversett";
import "@fontsource-variable/ibm-plex-sans";
import "./index.css";
import "./felles.css";
import "./design.css";
import "./nordmodel.css";

// Alle kall til MTN-reg (fra de porterte komponentene) går via hovedprosessen – den har nøkkelen.
const nm = (window as any).nordmodel;
if (nm?.api) {
  const orig = window.fetch.bind(window);
  window.fetch = async (input: any, init?: any) => {
    const full = typeof input === "string" ? input : input?.url ?? "";
    if (full.startsWith("https://api.mtn-reg.no/") || full.startsWith("/")) {
      const path = full.replace(/^https:\/\/api\.mtn-reg\.no/, "");
      const method = (init?.method || "GET").toUpperCase();
      let body: any = init?.body ?? null;
      if (body instanceof Blob) body = new Uint8Array(await body.arrayBuffer());
      else if (body instanceof ArrayBuffer) body = new Uint8Array(body);
      else if (body instanceof FormData) return new Response(JSON.stringify({ feil: "Opplasting av filer er ikke med i ViddeModel ennå" }), { status: 501, headers: { "Content-Type": "application/json" } });
      else if (body && typeof body !== "string" && !(body instanceof Uint8Array)) body = String(body);
      const h = new Headers(init?.headers || {}); const contentType = h.get("Content-Type");
      const res = await nm.api({ method, path, body, contentType });
      return new Response(res.body ?? "", { status: res.status, headers: { "Content-Type": res.contentType || "application/json" } });
    }
    return orig(input, init);
  };
}
document.documentElement.dataset.theme = localStorage.getItem("nordmodel.tema") || "dark";
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
startOversetter();

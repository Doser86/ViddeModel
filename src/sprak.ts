import { useEffect, useState } from "react";
export type SprakKode = "nb" | "en-US" | "en-GB" | "sv" | "da" | "fi" | "de" | "fr" | "es" | "it" | "pt" | "nl" | "pl" | "zh" | "ja" | "ko" | "th" | "vi" | "hi" | "id" | "ar" | "ru" | "tr";

export const SPRAK_LISTE: { kode: SprakKode; navn: string; flagg: string }[] = [
  { kode: "nb", navn: "Norsk", flagg: "🇳🇴" },
  { kode: "en-US", navn: "English (US)", flagg: "🇺🇸" },
  { kode: "en-GB", navn: "English (UK)", flagg: "🇬🇧" },
  { kode: "sv", navn: "Svenska", flagg: "🇸🇪" },
  { kode: "da", navn: "Dansk", flagg: "🇩🇰" },
  { kode: "fi", navn: "Suomi", flagg: "🇫🇮" },
  { kode: "de", navn: "Deutsch", flagg: "🇩🇪" },
  { kode: "fr", navn: "Français", flagg: "🇫🇷" },
  { kode: "es", navn: "Español", flagg: "🇪🇸" },
  { kode: "it", navn: "Italiano", flagg: "🇮🇹" },
  { kode: "pt", navn: "Português", flagg: "🇵🇹" },
  { kode: "nl", navn: "Nederlands", flagg: "🇳🇱" },
  { kode: "pl", navn: "Polski", flagg: "🇵🇱" },
  { kode: "zh", navn: "中文", flagg: "🇨🇳" },
  { kode: "ja", navn: "日本語", flagg: "🇯🇵" },
  { kode: "ko", navn: "한국어", flagg: "🇰🇷" },
  { kode: "th", navn: "ไทย", flagg: "🇹🇭" },
  { kode: "vi", navn: "Tiếng Việt", flagg: "🇻🇳" },
  { kode: "hi", navn: "हिन्दी", flagg: "🇮🇳" },
  { kode: "id", navn: "Bahasa Indonesia", flagg: "🇮🇩" },
  { kode: "ar", navn: "العربية", flagg: "🇸🇦" },
  { kode: "ru", navn: "Русский", flagg: "🇷🇺" },
  { kode: "tr", navn: "Türkçe", flagg: "🇹🇷" },
].filter((s) => ["nb", "en-GB", "sv", "da", "de", "pl"].includes(s.kode)).map((s) => (s.kode === "en-GB" ? { ...s, navn: "English" } : s)) as { kode: SprakKode; navn: string; flagg: string }[]; // norsk, engelsk, svensk, dansk, tysk, polsk

const NOKKEL = "mtn_sprak";
export const SPRAK_HENDELSE = "mtn-sprak-endret";

const ORDBOK: Record<SprakKode, Record<string, string>> = {
  nb: { utviklet_av: "Utviklet av", oversikt: "Oversikt", kunder: "Kunder", enheter: "Enheter", priser: "Priser", fakturaer: "Fakturaer", brukere: "Brukere", innstillinger: "Innstillinger", logg_ut: "Logg ut", sprak: "Språk", enheter_tittel: "Enheter", edge_agent_oppdatering: "Edge-agent oppdatering", live_versjon: "Live versjon", venterom: "Venterom", klar: "klar", tom: "tom", ny_versjon_placeholder: "Ny versjon, f.eks. 0.2.1", godkjenn_publiser: "Godkjenn og publiser", push_til_alle: "Push til alle", kol_status: "Status", kol_hostname: "Hostname", kol_ip: "IP-adresse", kol_senter: "Senter", kol_versjon: "Versjon", kol_sist_sett: "Sist sett", venter_pa_tilkobling: "Venter på tilkobling", online: "Online", offline: "Offline", sist_tilkoblet: "Sist tilkoblet", ny_enhet: "Ny enhet", nyeste: "Nyeste", utdatert: "Utdatert", vis_detaljer: "Vis detaljer", skjul_detaljer: "Skjul detaljer", koble_til_senter: "Koble til et senter", kode: "kode", velg_senter: "Velg senter...", navn_pa_enheten: "Navn på enheten", koble_til: "Koble til", slett_enhet: "Slett enhet", tilkobling: "Tilkobling", oppdatering: "Oppdatering", koble_fra_senter: "Koble fra senter", push_nyeste_na: "Push nyeste nå", eller_velg_versjon: "eller velg versjon:", push_valgt_versjon: "Push valgt versjon"},
  "en-US": { utviklet_av: "Developed by", oversikt: "Overview", kunder: "Customers", enheter: "Devices", priser: "Pricing", fakturaer: "Invoices", brukere: "Users", innstillinger: "Settings", logg_ut: "Log out", sprak: "Language", enheter_tittel: "Devices", edge_agent_oppdatering: "Edge agent update", live_versjon: "Live version", venterom: "Staging", klar: "ready", tom: "empty", ny_versjon_placeholder: "New version, e.g. 0.2.1", godkjenn_publiser: "Approve and publish", push_til_alle: "Push to all", kol_status: "Status", kol_hostname: "Hostname", kol_ip: "IP address", kol_senter: "Center", kol_versjon: "Version", kol_sist_sett: "Last seen", venter_pa_tilkobling: "Waiting for connection", online: "Online", offline: "Offline", sist_tilkoblet: "Last connected", ny_enhet: "New device", nyeste: "Latest", utdatert: "Outdated", vis_detaljer: "Show details", skjul_detaljer: "Hide details", koble_til_senter: "Connect to a center", kode: "code", velg_senter: "Select center...", navn_pa_enheten: "Device name", koble_til: "Connect", slett_enhet: "Delete device", tilkobling: "Connection", oppdatering: "Update", koble_fra_senter: "Disconnect from center", push_nyeste_na: "Push latest now", eller_velg_versjon: "or select version:", push_valgt_versjon: "Push selected version"},
  "en-GB": { utviklet_av: "Developed by", oversikt: "Overview", kunder: "Customers", enheter: "Devices", priser: "Pricing", fakturaer: "Invoices", brukere: "Users", innstillinger: "Settings", logg_ut: "Log out", sprak: "Language", enheter_tittel: "Devices", edge_agent_oppdatering: "Edge agent update", live_versjon: "Live version", venterom: "Staging", klar: "ready", tom: "empty", ny_versjon_placeholder: "New version, e.g. 0.2.1", godkjenn_publiser: "Approve and publish", push_til_alle: "Push to all", kol_status: "Status", kol_hostname: "Hostname", kol_ip: "IP address", kol_senter: "Centre", kol_versjon: "Version", kol_sist_sett: "Last seen", venter_pa_tilkobling: "Waiting for connection", online: "Online", offline: "Offline", sist_tilkoblet: "Last connected", ny_enhet: "New device", nyeste: "Latest", utdatert: "Outdated", vis_detaljer: "Show details", skjul_detaljer: "Hide details", koble_til_senter: "Connect to a centre", kode: "code", velg_senter: "Select centre...", navn_pa_enheten: "Device name", koble_til: "Connect", slett_enhet: "Delete device", tilkobling: "Connection", oppdatering: "Update", koble_fra_senter: "Disconnect from centre", push_nyeste_na: "Push latest now", eller_velg_versjon: "or select version:", push_valgt_versjon: "Push selected version"},
  sv: { utviklet_av: "Utvecklat av", oversikt: "Översikt", kunder: "Kunder", enheter: "Enheter", priser: "Priser", fakturaer: "Fakturor", brukere: "Användare", innstillinger: "Inställningar", logg_ut: "Logga ut", sprak: "Språk" },
  da: { utviklet_av: "Udviklet af", oversikt: "Oversigt", kunder: "Kunder", enheter: "Enheder", priser: "Priser", fakturaer: "Fakturaer", brukere: "Brugere", innstillinger: "Indstillinger", logg_ut: "Log ud", sprak: "Sprog" },
  fi: { utviklet_av: "Kehittäjä", oversikt: "Yleiskatsaus", kunder: "Asiakkaat", enheter: "Laitteet", priser: "Hinnat", fakturaer: "Laskut", brukere: "Käyttäjät", innstillinger: "Asetukset", logg_ut: "Kirjaudu ulos", sprak: "Kieli" },
  de: { utviklet_av: "Entwickelt von", oversikt: "Übersicht", kunder: "Kunden", enheter: "Geräte", priser: "Preise", fakturaer: "Rechnungen", brukere: "Benutzer", innstillinger: "Einstellungen", logg_ut: "Abmelden", sprak: "Sprache" },
  fr: { utviklet_av: "Développé par", oversikt: "Aperçu", kunder: "Clients", enheter: "Appareils", priser: "Tarifs", fakturaer: "Factures", brukere: "Utilisateurs", innstillinger: "Paramètres", logg_ut: "Déconnexion", sprak: "Langue" },
  es: { utviklet_av: "Desarrollado por", oversikt: "Resumen", kunder: "Clientes", enheter: "Dispositivos", priser: "Precios", fakturaer: "Facturas", brukere: "Usuarios", innstillinger: "Ajustes", logg_ut: "Cerrar sesión", sprak: "Idioma" },
  it: { utviklet_av: "Sviluppato da", oversikt: "Panoramica", kunder: "Clienti", enheter: "Dispositivi", priser: "Prezzi", fakturaer: "Fatture", brukere: "Utenti", innstillinger: "Impostazioni", logg_ut: "Disconnetti", sprak: "Lingua" },
  pt: { utviklet_av: "Desenvolvido por", oversikt: "Visão geral", kunder: "Clientes", enheter: "Dispositivos", priser: "Preços", fakturaer: "Faturas", brukere: "Usuários", innstillinger: "Configurações", logg_ut: "Sair", sprak: "Idioma" },
  nl: { utviklet_av: "Ontwikkeld door", oversikt: "Overzicht", kunder: "Klanten", enheter: "Apparaten", priser: "Prijzen", fakturaer: "Facturen", brukere: "Gebruikers", innstillinger: "Instellingen", logg_ut: "Uitloggen", sprak: "Taal" },
  pl: { utviklet_av: "Opracowane przez", oversikt: "Przegląd", kunder: "Klienci", enheter: "Urządzenia", priser: "Cennik", fakturaer: "Faktury", brukere: "Użytkownicy", innstillinger: "Ustawienia", logg_ut: "Wyloguj", sprak: "Język" },
  zh: { utviklet_av: "开发者", oversikt: "概览", kunder: "客户", enheter: "设备", priser: "价格", fakturaer: "发票", brukere: "用户", innstillinger: "设置", logg_ut: "退出登录", sprak: "语言" },
  ja: { utviklet_av: "開発", oversikt: "概要", kunder: "顧客", enheter: "デバイス", priser: "料金", fakturaer: "請求書", brukere: "ユーザー", innstillinger: "設定", logg_ut: "ログアウト", sprak: "言語" },
  ko: { utviklet_av: "개발", oversikt: "개요", kunder: "고객", enheter: "장치", priser: "가격", fakturaer: "청구서", brukere: "사용자", innstillinger: "설정", logg_ut: "로그아웃", sprak: "언어" },
  th: { utviklet_av: "พัฒนาโดย", oversikt: "ภาพรวม", kunder: "ลูกค้า", enheter: "อุปกรณ์", priser: "ราคา", fakturaer: "ใบแจ้งหนี้", brukere: "ผู้ใช้", innstillinger: "การตั้งค่า", logg_ut: "ออกจากระบบ", sprak: "ภาษา" },
  vi: { utviklet_av: "Phát triển bởi", oversikt: "Tổng quan", kunder: "Khách hàng", enheter: "Thiết bị", priser: "Bảng giá", fakturaer: "Hóa đơn", brukere: "Người dùng", innstillinger: "Cài đặt", logg_ut: "Đăng xuất", sprak: "Ngôn ngữ" },
  hi: { utviklet_av: "द्वारा विकसित", oversikt: "अवलोकन", kunder: "ग्राहक", enheter: "उपकरण", priser: "मूल्य", fakturaer: "चालान", brukere: "उपयोगकर्ता", innstillinger: "सेटिंग्स", logg_ut: "लॉग आउट", sprak: "भाषा" },
  id: { utviklet_av: "Dikembangkan oleh", oversikt: "Ikhtisar", kunder: "Pelanggan", enheter: "Perangkat", priser: "Harga", fakturaer: "Faktur", brukere: "Pengguna", innstillinger: "Pengaturan", logg_ut: "Keluar", sprak: "Bahasa" },
  ar: { utviklet_av: "تطوير", oversikt: "نظرة عامة", kunder: "العملاء", enheter: "الأجهزة", priser: "الأسعار", fakturaer: "الفواتير", brukere: "المستخدمون", innstillinger: "الإعدادات", logg_ut: "تسجيل الخروج", sprak: "اللغة" },
  ru: { utviklet_av: "Разработано", oversikt: "Обзор", kunder: "Клиенты", enheter: "Устройства", priser: "Цены", fakturaer: "Счета", brukere: "Пользователи", innstillinger: "Настройки", logg_ut: "Выйти", sprak: "Язык" },
  tr: { utviklet_av: "Geliştiren", oversikt: "Genel Bakış", kunder: "Müşteriler", enheter: "Cihazlar", priser: "Fiyatlar", fakturaer: "Faturalar", brukere: "Kullanıcılar", innstillinger: "Ayarlar", logg_ut: "Çıkış yap", sprak: "Dil" },
};

const LAND_TIL_SPRAK: Record<string, SprakKode> = {
  NO: "nb", SE: "sv", DK: "da", FI: "fi",
  DE: "de", AT: "de", CH: "de",
  FR: "fr", BE: "fr",
  ES: "es", MX: "es", AR: "es", CO: "es",
  IT: "it", PT: "pt", BR: "pt",
  NL: "nl", PL: "pl",
  CN: "zh", TW: "zh", HK: "zh",
  JP: "ja", KR: "ko", TH: "th", VN: "vi", IN: "hi", ID: "id",
  SA: "ar", AE: "ar", EG: "ar",
  RU: "ru", TR: "tr",
  US: "en-US", CA: "en-US",
  GB: "en-GB", IE: "en-GB", AU: "en-GB",
};

function hentSprakLagret(): SprakKode {
  const lagret = localStorage.getItem(NOKKEL) as SprakKode | null;
  if (lagret && SPRAK_LISTE.some((s) => s.kode === lagret)) return lagret;
  return "nb";
}

export function settSprak(kode: SprakKode) {
  localStorage.setItem(NOKKEL, normaliserSprak(kode));
  window.dispatchEvent(new Event(SPRAK_HENDELSE));
}

// Bare norsk, engelsk, tysk og polsk. Eldre valg gjøres om.
export function normaliserSprak(k: string | null | undefined): SprakKode {
  if (k === "nb" || k === "de" || k === "pl" || k === "en-GB" || k === "sv" || k === "da") return k;
  if (k === "en-US") return "en-GB";
  return k ? "en-GB" : "nb";
}
export function hentSprak(): SprakKode { return normaliserSprak(hentSprakLagret()); }
export const lokale = (): string => ({ nb: "nb-NO", "en-GB": "en-GB", sv: "sv-SE", da: "da-DK", de: "de-DE", pl: "pl-PL" } as Record<string, string>)[hentSprak()] ?? "nb-NO";

// t("nokkel", { navn: "Kari" }) erstatter {navn} i teksten
export function t(nokkel: string, verdier?: Record<string, string | number>): string {
  const sprak = hentSprak();
  let ut = ORDBOK[sprak]?.[nokkel] ?? ORDBOK.nb[nokkel] ?? nokkel;
  if (verdier) for (const [k, v] of Object.entries(verdier)) ut = ut.split(`{${k}}`).join(String(v));
  return ut;
}
// Sider kan legge til sine egne tekster (f.eks. sprak/pt.ts)
export function leggTilOrdbok(o: Partial<Record<SprakKode, Record<string, string>>>) {
  for (const [k, v] of Object.entries(o)) { const b = ORDBOK as any; b[k] = { ...(b[k] ?? {}), ...v }; }
}
// Tegner siden på nytt når språket byttes
export function useSprak(): SprakKode {
  const [s, setS] = useState(hentSprak());
  useEffect(() => { const f = () => setS(hentSprak()); window.addEventListener(SPRAK_HENDELSE, f); return () => window.removeEventListener(SPRAK_HENDELSE, f); }, []);
  return s;
}

export async function autodetekterSprakVedForsteBesok() {
  if (localStorage.getItem(NOKKEL)) return;
  try {
    const respons = await fetch("https://ipapi.co/json/");
    const data = await respons.json();
    const landkode = data?.country_code as string | undefined;
    const forsloatt = landkode ? LAND_TIL_SPRAK[landkode] : undefined;
    settSprak(forsloatt ?? "en-US");
  } catch {
    settSprak("nb");
  }
}

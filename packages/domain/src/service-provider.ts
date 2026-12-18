import { DomainError } from "./errors";
import { senderEmailOf } from "./offer-mail";

export interface ServiceProvider {
  legalForm: "ev" | "company";
  legalName: string;
  address: string;
  taxNumber: string;
  registrationNumber: string;
  statisticalNumber: string;
  registeredAt: string;
  state: string;
  addressEffectiveFrom: string;
  privacyUrl: string;
}

export interface StatementProvider extends ServiceProvider {
  userId: string;
  contactName: string;
  email: string;
  phone: string;
}

export const emptyServiceProvider = (): ServiceProvider => ({
  legalForm: "ev",
  legalName: "",
  address: "",
  taxNumber: "",
  registrationNumber: "",
  statisticalNumber: "",
  registeredAt: "",
  state: "Működő",
  addressEffectiveFrom: "",
  privacyUrl: "",
});

const text = (value: unknown, max = 360) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** Részlegesen is menthető adminprofil; végleges dokumentumhoz külön teljességvizsgálat tartozik. */
export function normalizeServiceProvider(value: unknown): ServiceProvider | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "object" || Array.isArray(value))
    throw new DomainError(400, "Hibás szolgáltatói profil.");
  const row = value as Record<string, unknown>;
  if (row.legalForm !== "ev" && row.legalForm !== "company")
    throw new DomainError(400, "Válassz szolgáltatói formát.");
  const digits = text(row.taxNumber, 30).replace(/[-\s]/g, "");
  if (digits && !/^\d{11}$/.test(digits))
    throw new DomainError(400, "A szolgáltatói adószám formátuma hibás.");
  const taxNumber = digits ? `${digits.slice(0, 8)}-${digits.slice(8, 9)}-${digits.slice(9)}` : "";
  const profile: ServiceProvider = {
    legalForm: row.legalForm,
    legalName: text(row.legalName, 200),
    address: text(row.address),
    taxNumber,
    registrationNumber: text(row.registrationNumber, 40),
    statisticalNumber: text(row.statisticalNumber, 40),
    registeredAt: text(row.registeredAt, 10),
    state: text(row.state, 60),
    addressEffectiveFrom: text(row.addressEffectiveFrom, 10),
    privacyUrl: text(row.privacyUrl, 1000),
  };
  if (!profile.legalName && !profile.address && !profile.taxNumber) return null;
  if (profile.registrationNumber && !/^\d{6,12}$/.test(profile.registrationNumber))
    throw new DomainError(400, "Az EV nyilvántartási szám formátuma hibás.");
  if (profile.statisticalNumber && !/^\d{17}$/.test(profile.statisticalNumber))
    throw new DomainError(400, "A statisztikai számjel formátuma hibás.");
  for (const date of [profile.registeredAt, profile.addressEffectiveFrom]) {
    if (
      date &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date)
    )
      throw new DomainError(400, "A szolgáltatói dátum formátuma hibás.");
  }
  if (profile.privacyUrl) {
    let url: URL;
    try {
      url = new URL(profile.privacyUrl);
    } catch {
      throw new DomainError(400, "Az adatvédelmi oldal címe hibás.");
    }
    if (
      url.protocol !== "https:" ||
      !["city-life.hu", "www.city-life.hu"].includes(url.hostname) ||
      url.username ||
      url.password ||
      !url.pathname.startsWith("/adatvedelem/")
    )
      throw new DomainError(400, "Az adatvédelmi oldal https City Life adatvédelmi cím legyen.");
    if (profile.legalForm === "ev" && /^\/adatvedelem\/$/.test(url.pathname))
      throw new DomainError(400, "EV esetén a saját adatvédelmi oldal címe szükséges.");
    profile.privacyUrl = url.href;
  }
  return profile;
}

export function serviceProviderOf(raw: unknown): ServiceProvider | null {
  try {
    return normalizeServiceProvider(typeof raw === "string" ? JSON.parse(raw || "null") : raw);
  } catch {
    return null;
  }
}

export function providerDisplayName(provider: ServiceProvider): string {
  return provider.legalForm === "ev"
    ? `${provider.legalName} egyéni vállalkozó`
    : provider.legalName;
}

export function statementProviderIssues(provider: StatementProvider | null): string[] {
  if (!provider) return ["szolgáltatói profil"];
  const missing: string[] = [];
  if (!provider.legalName) missing.push("vállalkozói / cégnév");
  if (!provider.address) missing.push("székhely");
  if (!provider.taxNumber) missing.push("adószám");
  if (provider.legalForm === "ev" && !provider.registrationNumber)
    missing.push("EV nyilvántartási szám");
  if (provider.state !== "Működő") missing.push("működő szolgáltatói státusz");
  if (!provider.email || senderEmailOf(provider.email) !== provider.email)
    missing.push("city-life-os e-mail");
  if (!provider.phone) missing.push("hivatalos telefonszám");
  if (!provider.privacyUrl) missing.push("saját adatvédelmi oldal címe");
  return missing;
}

export function statementText(provider: ServiceProvider): string {
  const name = providerDisplayName(provider);
  const intermediary = provider.legalForm === "company" ? `a ${name}` : name;
  const informant = provider.legalForm === "company" ? "a társaság munkatársától" : "tőle";
  return [
    `Alulírott ügyfél igazolom, hogy a fent felsorolt ingatlanokról vagy projektekről ${intermediary} közvetítésével szereztem tudomást, illetve azokkal kapcsolatban ${informant} tájékoztatást kaptam.`,
    `Tudomásul veszem, hogy a fent megjelölt ingatlanokkal vagy projektekkel kapcsolatos további érdeklődésem, egyeztetésem, megtekintésem, ajánlattételem vagy esetleges vásárlási szándékom esetén ${intermediary} közvetítőként jár el.`,
    "Az ingatlannal vagy projekttel kapcsolatban átadott adatok és információk tájékoztató jellegűek, azok a tulajdonostól vagy beruházótól származó információk alapján kerülnek közlésre.",
    "Jelen dokumentum aláírásával igazolom, hogy a fenti ingatlanok vagy projektek ismertetése részemre megtörtént.",
    "ADATKEZELÉS",
    `A személyes adatok kezelésére vonatkozó részletes tájékoztatás ${name} adatkezelési tájékoztatójában található:`,
    provider.privacyUrl,
  ]
    .filter(Boolean)
    .join("\n\n");
}

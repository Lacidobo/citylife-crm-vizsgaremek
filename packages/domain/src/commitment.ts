// Foglaló okirat adatmodellje: tisztítás, alapértelmezések és a véglegesítéshez hiányzó adatok listája.

export interface Party {
  name: string;
  birthName: string;
  birthPlaceDate: string;
  motherName: string;
  personalId: string;
  taxId: string;
  address: string;
}
export interface Payment {
  id: string;
  title: string;
  amountNumeric: string;
  amountWords: string;
  dueDate: string;
  note: string;
}
export interface Witness {
  name: string;
  address: string;
  identityCardNumber: string;
}
export interface CommitmentData {
  receiver: Party;
  transferor: Party;
  property: {
    city: string;
    parcelNumber: string;
    area: string;
    designation: string;
    address: string;
    ownershipShare: string;
    owners: string;
    titleDeedNumber: string;
  };
  sale: { contractDeadline: string; purchasePriceNumeric: string; purchasePriceWords: string };
  paymentSchedule: Payment[];
  deposit: {
    amountNumeric: string;
    amountWords: string;
    paymentMethod: "" | "cash" | "bank_transfer";
    receiverBankAccount: string;
  };
  dated: { place: string; date: string };
  witnesses: [Witness, Witness];
}

/** Számjegyek egész számként ("1 200 000 Ft" → 1200000); nincs számjegy vagy nem biztonságos: null. */
export function digitsToNumber(value: string): number | null {
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

const ONES = ["", "egy", "kettő", "három", "négy", "öt", "hat", "hét", "nyolc", "kilenc"];
const TENS = [
  "",
  "",
  "huszon",
  "harminc",
  "negyven",
  "ötven",
  "hatvan",
  "hetven",
  "nyolcvan",
  "kilencven",
];

function underThousand(value: number): string {
  if (value === 0) return "";
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  let result = "";
  if (hundreds === 1) result += "száz";
  else if (hundreds === 2) result += "kétszáz";
  else if (hundreds > 2) result += `${ONES[hundreds]}száz`;
  if (rest === 0) return result;
  if (rest < 10) return result + ONES[rest];
  if (rest === 10) return `${result}tíz`;
  if (rest < 20) return `${result}tizen${ONES[rest - 10]}`;
  if (rest === 20) return `${result}húsz`;
  return result + TENS[Math.floor(rest / 10)] + ONES[rest % 10];
}

function scaledChunk(value: number, scale: "milliárd" | "millió" | "ezer"): string {
  if (value === 1 && scale === "ezer") return "ezer";
  if (value === 1) return `egy${scale}`;
  if (value === 2) return `két${scale}`;
  return `${underThousand(value)}${scale}`;
}

/** Forintösszeg betűvel ("1 250 000" → "egymillió-kétszázötvenezer"); üres, ha nincs szám. */
export function amountToHungarianWords(value: string | number): string {
  const amount = typeof value === "number" ? value : digitsToNumber(value);
  if (amount === null || amount < 0 || !Number.isSafeInteger(amount)) return "";
  if (amount === 0) return "nulla";
  const parts: string[] = [];
  let remaining = amount;
  for (const [size, scale] of [
    [1_000_000_000, "milliárd"],
    [1_000_000, "millió"],
    [1_000, "ezer"],
  ] as const) {
    const chunk = Math.floor(remaining / size);
    if (chunk) parts.push(scaledChunk(chunk, scale));
    remaining %= size;
  }
  if (remaining) parts.push(underThousand(remaining));
  return parts.join(amount > 2_000 && parts.length > 1 ? "-" : "");
}

/** A részletfizetési ütemek összege forintban. */
export function paymentScheduleTotal(items: Payment[]): number {
  return items.reduce((sum, item) => sum + (digitsToNumber(item.amountNumeric) ?? 0), 0);
}

export const emptyPayment = (id = "payment-1"): Payment => ({
  id,
  title: "",
  amountNumeric: "",
  amountWords: "",
  dueDate: "",
  note: "",
});
const emptyParty = (): Party => ({
  name: "",
  birthName: "",
  birthPlaceDate: "",
  motherName: "",
  personalId: "",
  taxId: "",
  address: "",
});

/** Új, üres okirat; a dátum a megadott (alapból mai) nap, helyi időben. */
export function emptyCommitment(today: Date = new Date()): CommitmentData {
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return {
    receiver: emptyParty(),
    transferor: emptyParty(),
    property: {
      city: "Debrecen",
      parcelNumber: "",
      area: "",
      designation: "kivett lakóház, udvar",
      address: "",
      ownershipShare: "",
      owners: "",
      titleDeedNumber: "",
    },
    sale: { contractDeadline: "", purchasePriceNumeric: "", purchasePriceWords: "" },
    paymentSchedule: [emptyPayment()],
    deposit: { amountNumeric: "", amountWords: "", paymentMethod: "", receiverBankAccount: "" },
    dated: { place: "Debrecen", date },
    witnesses: [
      { name: "", address: "", identityCardNumber: "" },
      { name: "", address: "", identityCardNumber: "" },
    ],
  };
}

/** Szóközök összevonása, vágás és hossz-korlát. */
export const squeeze = (value: unknown, max: number): string =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const paymentMethod = (value: unknown): "" | "cash" | "bank_transfer" =>
  value === "cash" || value === "bank_transfer" ? value : "";
const oneLine = (value: unknown): string =>
  String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 180);
const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

function sanitizeParty(value: unknown): Party {
  const v = obj(value);
  return {
    name: squeeze(v.name, 180),
    birthName: squeeze(v.birthName, 180),
    birthPlaceDate: squeeze(v.birthPlaceDate, 180),
    motherName: squeeze(v.motherName, 180),
    personalId: squeeze(v.personalId, 80),
    taxId: squeeze(v.taxId, 80),
    address: squeeze(v.address, 360),
  };
}

/** A kliensről érkező adat tisztítása; ismeretlen mezők elhagyva, hosszak korlátozva. */
export function sanitizeCommitment(value: unknown): CommitmentData {
  const root = obj(value);
  const property = obj(root.property);
  const sale = obj(root.sale);
  const deposit = obj(root.deposit);
  const dated = obj(root.dated);
  const payments = Array.isArray(root.paymentSchedule) ? root.paymentSchedule : [];
  const witnesses = Array.isArray(root.witnesses) ? root.witnesses : [];
  const witness = (index: number): Witness => {
    const w = obj(witnesses[index]);
    return {
      name: squeeze(w.name, 180),
      address: squeeze(w.address, 360),
      identityCardNumber: squeeze(w.identityCardNumber, 80),
    };
  };
  return {
    receiver: sanitizeParty(root.receiver),
    transferor: sanitizeParty(root.transferor),
    property: {
      city: squeeze(property.city, 120),
      parcelNumber: squeeze(property.parcelNumber, 100),
      area: squeeze(property.area, 60),
      designation: squeeze(property.designation, 220),
      address: squeeze(property.address, 360),
      ownershipShare: squeeze(property.ownershipShare, 120),
      owners: squeeze(property.owners, 600),
      titleDeedNumber: squeeze(property.titleDeedNumber, 120),
    },
    sale: {
      contractDeadline: squeeze(sale.contractDeadline, 80),
      purchasePriceNumeric: squeeze(sale.purchasePriceNumeric, 80),
      purchasePriceWords: squeeze(sale.purchasePriceWords, 240),
    },
    paymentSchedule: payments.slice(0, 4).map((item, index) => {
      const p = obj(item);
      return {
        id: squeeze(p.id, 100) || `payment-${index + 1}`,
        title: squeeze(p.title, 160),
        amountNumeric: squeeze(p.amountNumeric, 80),
        amountWords: squeeze(p.amountWords, 240),
        dueDate: squeeze(p.dueDate, 80),
        note: squeeze(p.note, 360),
      };
    }),
    deposit: {
      amountNumeric: squeeze(deposit.amountNumeric, 80),
      amountWords: squeeze(deposit.amountWords, 240),
      paymentMethod: paymentMethod(deposit.paymentMethod),
      receiverBankAccount: oneLine(deposit.receiverBankAccount),
    },
    dated: { place: squeeze(dated.place, 120), date: squeeze(dated.date, 80) },
    witnesses: [witness(0), witness(1)],
  };
}

/** Mentett JSON visszaolvasása; sérült adatnál üres okirat. */
/**
 * Forintösszeg egy párosítás ártextjéből: "49,9 M Ft" / "49,9 millió" → 49 900 000, "45 000 000 Ft" → 45 000 000.
 * `null`, ha nem olvasható ki egyértelmű összeg (pl. "megegyezés szerint").
 */
export function priceToHuf(text: string): number | null {
  const value = String(text ?? "")
    .replace(/[\u00a0\u202f]/g, " ")
    .trim();
  const millions = /^(\d+(?:[.,]\d+)?)\s*(?:M\b|mFt\b|milli[óo])/i.exec(value);
  if (millions) {
    const n = Number((millions[1] as string).replace(",", "."));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1_000_000) : null;
  }
  const grouped = /^\d{1,3}(?:[ .]\d{3})+|^\d+/.exec(value);
  if (!grouped) return null;
  const n = Number(grouped[0].replace(/\D/g, ""));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Foglaló okirat alapadatai az ügyfélből (Átvevő) és a kiválasztott párosított ingatlanból
 * (település, cím, alapterület, vételár), hogy a varázsló ne üresen induljon.
 */
export function commitmentFromLead(
  lead: { name: string; address?: string; city?: string },
  match?: { location?: string; area?: string; price?: string } | null,
  today: Date = new Date(),
): CommitmentData {
  const data = emptyCommitment(today);
  data.receiver.name = lead.name.trim();
  data.receiver.address = (lead.address ?? "").trim();
  if (!match) {
    if (lead.city?.trim()) data.property.city = lead.city.trim();
    return data;
  }
  const location = (match.location ?? "").trim();
  data.property.city = location.split(",")[0]?.trim() || lead.city?.trim() || data.property.city;
  data.property.address = location;
  const area = /\d+(?:[.,]\d+)?/.exec(match.area ?? "");
  if (area) data.property.area = area[0];
  const price = priceToHuf(match.price ?? "");
  if (price !== null) {
    data.sale.purchasePriceNumeric = String(price);
    data.sale.purchasePriceWords = amountToHungarianWords(price);
  }
  return data;
}

export function parseCommitment(json: string): CommitmentData {
  try {
    return sanitizeCommitment(JSON.parse(json));
  } catch {
    return emptyCommitment();
  }
}

/** A véglegesítéshez még hiányzó adatok (magyar címkékkel), sorrendben. */
export function missingCommitmentFields(data: CommitmentData): string[] {
  const missing: string[] = [];
  const need = (value: string, label: string) => {
    if (!value.trim()) missing.push(label);
  };
  const party = (p: Party, label: string) => {
    need(p.name, `${label}: név`);
    need(p.birthName, `${label}: születési név`);
    need(p.birthPlaceDate, `${label}: születési hely / idő`);
    need(p.motherName, `${label}: anyja neve`);
    need(p.personalId, `${label}: szaj.`);
    need(p.taxId, `${label}: aaj.`);
    need(p.address, `${label}: lakcím`);
  };
  party(data.receiver, "Átvevő");
  party(data.transferor, "Átadó");
  need(data.property.city, "Település");
  need(data.property.parcelNumber, "Helyrajzi szám");
  need(data.property.area, "Alapterület");
  need(data.property.designation, "Ingatlan megnevezése");
  need(data.property.address, "Tényleges cím");
  need(data.property.ownershipShare, "Tulajdoni hányad");
  need(data.property.owners, "Tulajdonos / tulajdonosok");
  need(data.property.titleDeedNumber, "Tulajdoni lap száma");
  need(data.sale.contractDeadline, "Adásvételi szerződés határideje");
  need(data.sale.purchasePriceNumeric, "Vételár számmal");
  need(data.sale.purchasePriceWords, "Vételár betűvel");
  if (data.paymentSchedule.length === 0) missing.push("Legalább egy fizetési ütem");
  data.paymentSchedule.forEach((payment, index) => {
    const label = `Fizetési ütem ${index + 1}`;
    need(payment.title, `${label}: megnevezés / jogcím`);
    if (!payment.amountNumeric.trim() || !digitsToNumber(payment.amountNumeric))
      missing.push(`${label}: összeg`);
    need(payment.amountWords, `${label}: összeg betűvel`);
    need(payment.dueDate, `${label}: fizetési határidő`);
  });
  need(data.deposit.amountNumeric, "Foglaló összege számmal");
  need(data.deposit.amountWords, "Foglaló összege betűvel");
  need(data.deposit.paymentMethod, "Foglaló fizetési módja");
  if (data.deposit.paymentMethod === "bank_transfer")
    need(data.deposit.receiverBankAccount, "Banki átutalás esetén az Átvevő bankszámlaszáma");
  need(data.dated.place, "Kelt helye");
  need(data.dated.date, "Kelt dátuma");
  data.witnesses.forEach((w, index) => {
    const label = `Tanú ${index + 1}`;
    need(w.name, `${label}: név`);
    need(w.address, `${label}: lakcím`);
    need(w.identityCardNumber, `${label}: személyi igazolvány szám`);
  });
  return missing;
}

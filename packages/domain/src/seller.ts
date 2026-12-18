// Eladóként rögzített ügyfél: az eladó ingatlan adatai a kartonon (crm_leads.seller_details JSON).
// A vevői keresési igény mezőit (árkeret, minimum alapterület…) eladónál nem használjuk.
import { normalizePropertyType, subtypeFor } from "./property-types";

export type CustomerRole = "buyer" | "seller" | "both";
/** Vevő: venni vagy bérelni szeretne (crm_leads.buyer_deal). */
export type BuyerDeal = "buy" | "rent";
/** Eladó: eladni vagy bérbe adni szeretné az ingatlanát (SellerDetails.dealType). */
export type SellerDeal = "sale" | "rent";

export const buyerDealOf = (value: unknown): BuyerDeal => (value === "rent" ? "rent" : "buy");

export interface SellerDetails {
  dealType: SellerDeal;
  propertyType: string;
  propertySubtype: string;
  city: string;
  district: string;
  address: string;
  /** Irányár millió forintban (bérbeadásnál havi bérleti díj ezer forintban), szövegként (pl. "54,9"). */
  askingPrice: string;
  area: string;
  rooms: string;
  condition: string;
  /** Van-e Fresh Meat-je: még nem hirdetett, friss eladó ingatlan (bérbeadásnál mindig hamis). */
  freshMeat: boolean;
}

const LIMITS: Record<Exclude<keyof SellerDetails, "freshMeat" | "dealType">, number> = {
  propertyType: 60,
  propertySubtype: 80,
  city: 120,
  district: 160,
  address: 300,
  askingPrice: 40,
  area: 40,
  rooms: 40,
  condition: 100,
};

export const emptySellerDetails = (): SellerDetails => ({
  dealType: "sale",
  propertyType: "",
  propertySubtype: "",
  city: "",
  district: "",
  address: "",
  askingPrice: "",
  area: "",
  rooms: "",
  condition: "",
  freshMeat: false,
});

/** A kérésből érkező eladói adatok szigorú tisztítása; hibás típusnál üres mezőt ad. */
export function sanitizeSellerDetails(raw: unknown): SellerDetails {
  const input =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = emptySellerDetails();
  for (const [key, max] of Object.entries(LIMITS) as [keyof typeof LIMITS, number][]) {
    const value = input[key];
    out[key] = typeof value === "string" ? value.trim().slice(0, max) : "";
  }
  out.propertyType = normalizePropertyType(out.propertyType);
  out.propertySubtype = subtypeFor(out.propertyType, out.propertySubtype);
  out.dealType = input.dealType === "rent" ? "rent" : "sale";
  // A Fresh Meat eladó ingatlanokról szól: bérbeadásnál nincs.
  out.freshMeat = out.dealType === "sale" && input.freshMeat === true;
  return out;
}

/** A kartonon tárolt JSON olvasása; üres vagy sérült értéknél null. */
export function parseSellerDetails(json: string | null | undefined): SellerDetails | null {
  if (!json) return null;
  try {
    return sanitizeSellerDetails(JSON.parse(json));
  } catch {
    return null;
  }
}

/** Pozitív szám a szövegből (magyar tizedesvesszővel is), egyébként null. */
export function sellerNumber(value: string): number | null {
  const parsed = Number(value.replace(/\s/g, "").replace(",", "."));
  return value.trim() && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

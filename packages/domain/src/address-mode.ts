/** Az ügyféllel használt megszólítás; alapértelmezés a magázás. */
export type AddressMode = "formal" | "informal";

export const ADDRESS_MODE_OPTIONS = [
  ["formal", "Magázás"],
  ["informal", "Tegezés"],
] as const;

export const isAddressMode = (value: unknown): value is AddressMode =>
  value === "formal" || value === "informal";

export const addressModeLabel = (value: string | undefined): string =>
  value === "informal" ? "Tegezés" : "Magázás";

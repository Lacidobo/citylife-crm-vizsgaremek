// A régi rendszer app/commitment-document/payment-schedule.ts fájljának típusmentes másolata.
const ONES = ["", "egy", "kettő", "három", "négy", "öt", "hat", "hét", "nyolc", "kilenc"];
const TENS = ["", "", "huszon", "harminc", "negyven", "ötven", "hatvan", "hetven", "nyolcvan", "kilencven"];

export function parseHufAmount(value) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  const amount = Number(digits);
  return Number.isSafeInteger(amount) ? amount : null;
}

function underThousand(value) {
  if (value === 0) return "";
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  let result = "";
  if (hundreds === 1) result += "száz";
  else if (hundreds === 2) result += "kétszáz";
  else if (hundreds > 2) result += `${ONES[hundreds]}száz`;
  if (rest === 0) return result;
  if (rest < 10) return result + ONES[rest];
  if (rest === 10) return result + "tíz";
  if (rest < 20) return result + `tizen${ONES[rest - 10]}`;
  if (rest === 20) return result + "húsz";
  const tens = Math.floor(rest / 10);
  return result + TENS[tens] + ONES[rest % 10];
}

function scaledChunk(value, scale) {
  if (value === 1 && scale === "ezer") return "ezer";
  if (value === 1) return `egy${scale}`;
  if (value === 2) return `két${scale}`;
  return `${underThousand(value)}${scale}`;
}

export function amountToHungarianWords(value) {
  const amount = typeof value === "number" ? value : parseHufAmount(value);
  if (amount === null || amount < 0 || !Number.isSafeInteger(amount)) return "";
  if (amount === 0) return "nulla";
  const parts = [];
  let remaining = amount;
  for (const [size, scale] of [[1_000_000_000, "milliárd"], [1_000_000, "millió"], [1_000, "ezer"]]) {
    const chunk = Math.floor(remaining / size);
    if (chunk) parts.push(scaledChunk(chunk, scale));
    remaining %= size;
  }
  if (remaining) parts.push(underThousand(remaining));
  return parts.join(amount > 2_000 && parts.length > 1 ? "-" : "");
}

export function paymentScheduleTotal(items) {
  return items.reduce((sum, item) => sum + (parseHufAmount(item.amountNumeric) ?? 0), 0);
}

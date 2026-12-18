/** A régi rendszer köszöntései: az iroda munkatársai azonosító szerint, mások a keresztnevükön. */
const GREETINGS: Record<string, string> = {
  "szilagyi-laszlo": "Hello BOSS!",
  "szilagyi-tunde": "Hello Tündi!",
  "szilagyi-varga-anna": "Hello Panni!",
  "feher-aniko": "Hello Anikó!",
  "molnar-aniko": "Hello Anikó!",
  "szilagyi-laszlo-jr": "Hello Laci!",
};

const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function greeting(viewerId: string, name: string): string {
  const direct = GREETINGS[viewerId];
  if (direct) return direct;
  const plain = normalized(name);
  if (plain.includes("laszlo jr") || plain.includes("laszlo szilagyi jr")) return "Hello Laci!";
  if (plain.includes("varga anna")) return "Hello Panni!";
  if (plain.includes("szilagyi tunde") || plain.includes("tunde szilagyi")) return "Hello Tündi!";
  if (plain.includes("feher aniko") || plain.includes("molnar aniko")) return "Hello Anikó!";
  if (plain.includes("szilagyi laszlo") || plain.includes("laszlo szilagyi")) return "Hello BOSS!";
  // Magyar névsorrend: a keresztnév a vezetéknév után áll.
  const parts = name.trim().split(/\s+/);
  return `Hello ${parts[1] ?? parts[0] ?? name}!`;
}

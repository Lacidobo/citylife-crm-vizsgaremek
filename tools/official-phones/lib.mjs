// Munkatársi hivatalos telefonszámok tömeges beállítása (crm_users.official_phone).
// A számok sosem kerülnek a repóba: az eszköz a megadott fájlból (vagy a régi forrásból) olvas, és SQL-t állít elő.

/** A régi rendszer formázása: 06 / 36 előtag → „+36 XX XXX XXXX” a hazai mobil előhívóknál; egyéb szám változatlan. */
export function formatHungarianPhone(value) {
  const phone = String(value ?? "").trim();
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("06")) digits = `36${digits.slice(2)}`;
  if (/^36(?:20|30|31|50|70)\d{7}$/.test(digits))
    return `+36 ${digits.slice(2, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return phone;
}

/** Ugyanaz a szabály, mint az API-ban (officialPhoneOf): 8–15 számjegy, szóköz, kötőjel, zárójel megengedett. */
export const isValidOfficialPhone = (value) =>
  /^\+?[0-9]{8,15}$/.test(String(value).replace(/[\s()-]/g, ""));

/** SQL-literál: idézőjel duplázva; más különleges karakter nem kerülhet be. */
export const sqlString = (value) => `'${String(value).replaceAll("'", "''")}'`;

/**
 * Sorok `azonosító_vagy_email;telefon` (vagy vesszővel/tabulátorral elválasztva) alakból.
 * Üres sort és `#` kezdetű megjegyzést kihagy. Visszaadja az érvényes párokat és a hibás sorokat.
 */
export function parsePhoneRows(text) {
  const valid = [];
  const invalid = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const parts = line.split(/[;,\t]/).map((part) => part.trim());
    const [key, phone] = parts;
    if (parts.length < 2 || !key || !phone) {
      invalid.push({ line: index + 1, reason: "hiányzó azonosító vagy telefonszám" });
      return;
    }
    const formatted = formatHungarianPhone(phone);
    if (!isValidOfficialPhone(formatted)) {
      invalid.push({ line: index + 1, reason: "a telefonszám formátuma hibás" });
      return;
    }
    valid.push({ key, phone: formatted });
  });
  return { valid, invalid };
}

/**
 * UPDATE-ek a felhasználó azonosítója vagy e-mail-címe alapján. Alapból csak az üres hivatalos telefont tölti
 * ki (a már beállítottat nem írja felül); `overwrite`: mindent felülír.
 */
export function buildSql(rows, { overwrite = false } = {}) {
  const lines = [
    "-- Hivatalos telefonszámok (crm_users.official_phone). Személyes adat: ne kerüljön a repóba.",
    overwrite ? "-- Mód: felülírás" : "-- Mód: csak az üres mezőket tölti ki",
  ];
  for (const { key, phone } of rows) {
    const who = sqlString(key.toLowerCase());
    lines.push(
      `UPDATE crm_users SET official_phone = ${sqlString(phone)}, updated_at = datetime('now') WHERE (LOWER(id) = ${who} OR LOWER(email) = ${who})${overwrite ? "" : " AND TRIM(official_phone) = ''"};`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * A régi rendszer forrásából (app/phantom-offer/offer-data.ts) a két kódba írt munkatársi szám.
 * A legacyban csak ennek a két embernek volt hivatalos száma; a többieknek nem volt.
 */
export function legacyOfficialPhones(source) {
  const read = (name) => {
    const match = new RegExp(`const ${name}\\s*=\\s*\\{[^}]*?phone:\\s*"([^"]+)"`, "s").exec(
      source,
    );
    return match?.[1] ?? "";
  };
  const pairs = [
    ["szilagyi-laszlo", read("SZILAGYI_LASZLO_OFFICIAL_CONTACT")],
    ["szilagyi-laszlo-jr", read("SZILAGYI_LASZLO_JR_CONTACT")],
  ];
  return pairs.filter(([, phone]) => phone).map(([id, phone]) => ({ key: id, phone }));
}

/** vCard 3.0: az ügyfél jelenleg látható kapcsolati adatai, belső CRM-adatok nélkül. */
export type ContactPhoneType = "cell" | "work" | "home" | "other";

export interface ContactDetails {
  name: string;
  phone?: string;
  email?: string;
  familyName?: string;
  givenName?: string;
  namePrefix?: string;
  phoneType?: ContactPhoneType;
}

const cleanText = (value: string) =>
  [...value]
    .filter((character) => {
      const code = character.charCodeAt(0);
      return (
        (code >= 32 && code !== 127) ||
        character === "\t" ||
        character === "\r" ||
        character === "\n"
      );
    })
    .join("");

const escapeText = (value: string) =>
  cleanText(value)
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");

/** Legfeljebb 75 UTF-8 bájt fizikai soronként, kódpontok kettévágása nélkül. */
function foldLine(line: string): string {
  const encoder = new TextEncoder();
  let result = "";
  let width = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (width + bytes > 75) {
      result += "\r\n ";
      width = 1;
    }
    result += character;
    width += bytes;
  }
  return result;
}

/** Magyar névsorrend szerinti javaslat, a mentési ablakban minden mező javítható. */
export function prepareContact(contact: ContactDetails): Required<ContactDetails> {
  let remaining = cleanText(contact.name).replace(/\s+/g, " ").trim();
  const prefixes: string[] = [];
  while (true) {
    const prefix = /^(dr\.|dr(?=\s)|ifj\.|ifj(?=\s)|id\.|id(?=\s)|özv\.|özv(?=\s))\s*/i.exec(
      remaining,
    );
    if (!prefix) break;
    const value = prefix[1]!.replace(/\.$/, "").toLowerCase();
    prefixes.push(value === "dr" ? "Dr." : `${value}.`);
    remaining = remaining.slice(prefix[0].length);
  }
  const parts = remaining.split(" ").filter(Boolean);
  return {
    name: contact.name,
    familyName: contact.familyName ?? (parts.length > 1 ? parts[0]! : ""),
    givenName: contact.givenName ?? (parts.length > 1 ? parts.slice(1).join(" ") : remaining),
    namePrefix: contact.namePrefix ?? prefixes.join(" "),
    phone: contact.phone ?? "",
    email: contact.email ?? "",
    phoneType: contact.phoneType ?? "cell",
  };
}

const fullName = (contact: Required<ContactDetails>) =>
  [contact.namePrefix, contact.familyName, contact.givenName]
    .map((value) => cleanText(value).trim())
    .filter(Boolean)
    .join(" ") || "Ügyfél";

export function contactVCard(contact: ContactDetails): string {
  const fields = prepareContact(contact);
  const name = escapeText(fullName(fields));
  const structured = [fields.familyName, fields.givenName, "", fields.namePrefix, ""]
    .map(escapeText)
    .join(";");
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${name}`, `N:${structured}`];
  const phoneTypes = {
    cell: ";TYPE=CELL",
    work: ";TYPE=WORK",
    home: ";TYPE=HOME",
    other: "",
  } as const;
  if (fields.phone.trim())
    lines.push(`TEL${phoneTypes[fields.phoneType]}:${escapeText(fields.phone.trim())}`);
  if (fields.email.trim()) lines.push(`EMAIL;TYPE=INTERNET:${escapeText(fields.email.trim())}`);
  lines.push("END:VCARD");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

export function contactFile(contact: ContactDetails): File {
  const name =
    fullName(prepareContact(contact))
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .slice(0, 80)
      .replace(/^_+|_+$/g, "") || "nevjegy";
  return new File([contactVCard(contact)], `${name}.vcf`, { type: "text/vcard;charset=utf-8" });
}

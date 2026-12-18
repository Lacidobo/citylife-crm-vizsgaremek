export const ZONE = "Europe/Budapest";
export class ViewingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function allowedIds(env) {
  try {
    const flag = JSON.parse(env.CRM_FEATURE_FLAGS || "{}").viewing_sms_reminders;
    if (flag?.enabled !== true || !Array.isArray(flag.userIds)) return [];
    return [
      ...new Set(
        flag.userIds.filter((id) => typeof id === "string" && /^[a-z0-9_-]{1,80}$/.test(id)),
      ),
    ];
  } catch {
    return [];
  }
}
export function requireFeature(viewer, env) {
  if (!viewer?.id || !allowedIds(env).includes(viewer.id))
    throw new ViewingError(403, "Ez a tesztfunkció nem elérhető a fiókodban.");
}
const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function localParts(value) {
  return Object.fromEntries(
    formatter
      .formatToParts(new Date(value))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
}
export function localMinute(value) {
  const p = localParts(value);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function budapestCandidates(local) {
  if (typeof local !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))
    throw new ViewingError(400, "Adj meg pontos dátumot és időpontot.");
  const base = Date.parse(local + ":00Z");
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 16) !== local)
    throw new ViewingError(400, "Érvénytelen dátum.");
  // Modern Budapest uses UTC+1 / UTC+2; Intl decides which offset applies.
  return [120, 60]
    .map((offset) => new Date(base - offset * 60000).toISOString())
    .filter((iso) => localMinute(iso) === local);
}
export function budapestInstant(local, occurrence = "") {
  const matches = budapestCandidates(local);
  if (!matches.length)
    throw new ViewingError(400, "Ez az időpont az óraátállítás miatt nem létezik Budapesten.");
  if (matches.length === 2 && !["earlier", "later"].includes(occurrence))
    throw new ViewingError(
      400,
      "Ez az időpont kétszer fordul elő. Válaszd az első vagy második előfordulást.",
    );
  return matches[occurrence === "later" ? matches.length - 1 : 0];
}
export function normalizePhone(value) {
  if (typeof value !== "string" || !/^\+?[\d ()-]+$/.test(value.trim()))
    throw new ViewingError(400, "Adj meg érvényes ügyfél-telefonszámot.");
  let phone = value.replace(/[ ()-]/g, "");
  if (phone.startsWith("00")) phone = "+" + phone.slice(2);
  else if (phone.startsWith("06")) phone = "+36" + phone.slice(2);
  else if (/^(20|30|31|50|70)\d{7}$/.test(phone)) phone = "+36" + phone;
  else if (phone.startsWith("36")) phone = "+" + phone;
  if (!/^\+[1-9]\d{6,14}$/.test(phone))
    throw new ViewingError(400, "A telefonszám országkóddal legyen megadva, például +36301234567.");
  return phone;
}
export function viewingTime(value) {
  const p = localParts(value);
  return { date: `${p.year}. ${p.month}. ${p.day}.`, time: `${p.hour}:${p.minute}` };
}
export function smsText(viewing, kind, now = Date.now()) {
  const { date, time } = viewingTime(viewing.start_at);
  if (kind === "confirmation")
    return `Tisztelt ${viewing.customer_name}! Visszaigazolom az egyeztetett ingatlanmegtekintést. Időpont: ${date}, ${time}. Helyszín: ${viewing.location}. Üdvözlettel: ${viewing.salesperson_name}, City Life Ingatlaniroda.`;
  if (kind !== "reminder") throw new ViewingError(400, "Érvénytelen SMS-típus.");
  if (localMinute(now).slice(0, 10) !== localMinute(viewing.start_at).slice(0, 10))
    throw new ViewingError(409, "A „ma” SMS-emlékeztető a megtekintés napján készíthető elő.");
  return `Tisztelt ${viewing.customer_name}! Emlékeztetem, hogy ma ${time}-kor várjuk az ingatlan megtekintésére. Helyszín: ${viewing.location}. Üdvözlettel: ${viewing.salesperson_name}, City Life Ingatlaniroda.`;
}
export function smsUrl(phone, body, platform = "other") {
  const recipient = normalizePhone(phone);
  return `sms:${recipient}${platform === "ios" ? "&" : "?"}body=${encodeURIComponent(body)}`;
}
export function due(viewing, now) {
  return (
    viewing.status === "pending" &&
    viewing.lead_status !== "closed" &&
    viewing.user_active === 1 &&
    Date.parse(viewing.remind_at) <= now &&
    now < Date.parse(viewing.start_at)
  );
}

// RFC 5545: escape TEXT and fold at 75 UTF-8 octets without splitting characters.
function calendarEvent(
  { uid, title, description, location = "", start, duration, alarms, revision = 0 },
  now,
) {
  const text = (value) =>
    String(value ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/\r\n|\r|\n/g, "\\n")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,");
  const stamp = (value) =>
    new Date(value)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//City Life//CRM//HU",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `SEQUENCE:${revision}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DURATION:${duration}`,
    `SUMMARY:${text(title)}`,
    `LOCATION:${text(location)}`,
    `DESCRIPTION:${text(description)}`,
    "STATUS:CONFIRMED",
  ];
  for (const trigger of alarms)
    lines.push(
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `TRIGGER:${trigger}`,
      `DESCRIPTION:${text(title)}`,
      "END:VALARM",
    );
  lines.push("END:VEVENT", "END:VCALENDAR");
  const encoder = new TextEncoder();
  return (
    lines
      .map((line) => {
        let result = "",
          length = 0;
        for (const char of line) {
          const size = encoder.encode(char).length;
          if (length + size > 75) {
            result += "\r\n ";
            length = 1;
          }
          result += char;
          length += size;
        }
        return result;
      })
      .join("\r\n") + "\r\n"
  );
}

export function viewingPropertyName(match) {
  const title = String(match.title || "Ingatlan").trim();
  const reference = String(match.reference || "").trim();
  const identity = reference ? `Ref.: ${reference} · #${match.id}` : `#${match.id}`;
  const location = String(match.location || "").trim();
  return [identity, title, location].filter(Boolean).join(" – ").slice(0, 240);
}
export function viewingMatchLabel(match) {
  return [viewingPropertyName(match), match.price, match.area, !match.location ? match.basics : ""]
    .filter(Boolean)
    .join(" · ");
}

export function viewingCalendar(viewing, now = Date.now()) {
  return calendarEvent(
    {
      uid: `citylife-viewing-${viewing.id}@crm.city-life.hu`,
      revision: viewing.revision,
      title: `Ingatlanmegtekintés – ${viewing.customer_name} – ${viewing.property}`,
      description: `Ügyfél: ${viewing.customer_name}\nTelefon: ${viewing.recipient_phone}\nIngatlan: ${viewing.property}\nFelelős: ${viewing.salesperson_name}\nCity Life CRM`,
      location: viewing.location,
      start: viewing.start_at,
      duration: "PT1H",
      alarms: ["-PT2H", "-PT30M"],
    },
    now,
  );
}
export function customerCalendarDefault(now = Date.now()) {
  const date = localMinute(now).slice(0, 10);
  return new Date(Date.parse(date + "T12:00:00Z") + 86400000).toISOString().slice(0, 10) + "T09:00";
}
export function customerCalendar(lead, input, now = Date.now()) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 1000)
    throw new ViewingError(400, "Adj meg egy legfeljebb 1000 karakteres eseményszöveget.");
  if (
    typeof input.eventId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.eventId)
  )
    throw new ViewingError(400, "Hibás eseményazonosító. Nyisd meg újra a naptárablakot.");
  const start = budapestInstant(input.localStart);
  if (Number(input.localStart.slice(-2)) % 15)
    throw new ViewingError(400, "Az időpontot negyedórára állítsd: 00, 15, 30 vagy 45 perc.");
  if (Date.parse(start) <= now)
    throw new ViewingError(400, "Az esemény időpontja legyen a jövőben.");
  return calendarEvent(
    {
      uid: `citylife-customer-${input.eventId}@crm.city-life.hu`,
      title,
      description: lead
        ? `Ügyfél: ${lead.name}\nTelefon: ${lead.phone || ""}\nCity Life CRM`
        : "City Life CRM",
      start,
      duration: `PT${input.durationMinutes ?? 30}M`,
      alarms: (input.reminders ?? [60, 30]).map((minutes) => `-PT${minutes}M`),
    },
    now,
  );
}

export function calendarQuickTimes(now = Date.now()) {
  const day = localMinute(now).slice(0, 10),
    add = (n) => new Date(Date.parse(day + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
  let next = 1;
  while ([0, 6].includes(new Date(add(next) + "T12:00:00Z").getUTCDay())) next++;
  return [
    {
      label: "Ma délután · 15:00",
      value: day + "T15:00",
      disabled: Date.parse(budapestInstant(day + "T15:00")) <= now,
    },
    { label: "Holnap · 9:00", value: add(1) + "T09:00" },
    { label: "Következő hétköznap · 9:00", value: add(next) + "T09:00" },
    { label: "Egy hét múlva · 9:00", value: add(7) + "T09:00" },
  ];
}

// Keep template ranges separate from free text so toggling never removes manual edits.
export function trackCalendarSelections(before, after, selections) {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix])
    prefix++;
  let tail = 0;
  while (
    tail < before.length - prefix &&
    tail < after.length - prefix &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++;
  const end = before.length - tail,
    delta = after.length - before.length;
  return selections.flatMap((item) =>
    item.end <= prefix
      ? [item]
      : item.start >= end
        ? [{ ...item, start: item.start + delta, end: item.end + delta }]
        : [],
  );
}
export function toggleCalendarTemplate(text, selections, template) {
  const existing = selections.find((item) => item.id === template.id);
  if (!existing) {
    const separator = text ? " – " : "";
    const start = text.length + separator.length;
    return {
      text: text + separator + template.suffix,
      selections: [
        ...selections,
        { id: template.id, suffix: template.suffix, start, end: start + template.suffix.length },
      ],
      added: true,
    };
  }
  let start = existing.start,
    end = existing.end;
  if (text.slice(start, end) !== existing.suffix)
    return { text, selections: selections.filter((item) => item.id !== template.id), added: false };
  if (text.slice(Math.max(0, start - 3), start) === " – ") start -= 3;
  else if (text.slice(end, end + 3) === " – ") end += 3;
  const removed = end - start;
  return {
    text: text.slice(0, start) + text.slice(end),
    selections: selections
      .filter((item) => item.id !== template.id)
      .map((item) =>
        item.start >= end
          ? { ...item, start: item.start - removed, end: item.end - removed }
          : item,
      ),
    added: false,
  };
}

export function shiftCalendarQuarter(local, direction) {
  const value = Date.parse(local + ":00Z");
  if (!Number.isFinite(value)) return local;
  const quarter = 900000,
    rounded =
      direction > 0
        ? (Math.floor(value / quarter) + 1) * quarter
        : (Math.ceil(value / quarter) - 1) * quarter;
  return new Date(rounded).toISOString().slice(0, 16);
}

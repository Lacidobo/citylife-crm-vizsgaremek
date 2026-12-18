import { DomainError } from "./errors";
import { budapestInstant, googleCalendarUrl, localMinute, normalizePhone } from "./viewing-sms";

export type OfficeRoom = "sofa" | "meeting";
export type OfficeState = "pending" | "confirmed" | "declined" | "cancelled";
export type OfficeResponse = "pending" | "accepted" | "declined";
export const OFFICE_ROOMS: Record<OfficeRoom, string> = { sofa: "Kanapé", meeting: "Tárgyaló" };
export const OFFICE_STATES: Record<OfficeState, string> = {
  pending: "Visszajelzésre vár",
  confirmed: "Elfogadva",
  declined: "Elutasítva",
  cancelled: "Lemondva",
};
export interface OfficeMember {
  id: string;
  name: string;
  response: OfficeResponse;
}
export interface OfficeProposal {
  userId: string;
  name: string;
  localStart: string;
  localEnd: string;
  room: OfficeRoom;
}
export interface OfficeBooking {
  id: string;
  organizerId: string;
  room: OfficeRoom;
  kind: "own" | "shared";
  localStart: string;
  localEnd: string;
  startAt: string;
  endAt: string;
  topic: string;
  subject?: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  kitchen?: boolean;
  kitchenProject?: string;
  kitchenApartment?: string;
  participants: OfficeMember[];
  proposals: OfficeProposal[];
  state: OfficeState;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface OfficeDraft {
  room: OfficeRoom;
  kind: "own" | "shared";
  localStart: string;
  localEnd: string;
  startAt: string;
  endAt: string;
  topic: string;
  subject: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  kitchen: boolean;
  kitchenProject: string;
  kitchenApartment: string;
  participantIds: string[];
}
function text(value: unknown, max: number, label: string): string {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > max)
    throw new DomainError(400, `Hibás mező: ${label}.`);
  return value.replace(/\s+/g, " ").trim();
}
export function officeTimes(
  input: Record<string, unknown>,
  now = Date.now(),
): Pick<OfficeDraft, "room" | "localStart" | "localEnd" | "startAt" | "endAt"> {
  const room = input.room;
  if (room !== "sofa" && room !== "meeting") throw new DomainError(400, "Válassz helyszínt.");
  const localStart = text(input.localStart, 16, "kezdés");
  const localEnd = text(input.localEnd, 16, "befejezés");
  const startAt = budapestInstant(localStart, String(input.startOccurrence ?? ""));
  const endAt = budapestInstant(localEnd, String(input.endOccurrence ?? ""));
  const duration = Date.parse(endAt) - Date.parse(startAt);
  if (Date.parse(startAt) <= now) throw new DomainError(400, "A kezdés jövőbeli időpont legyen.");
  if (
    duration <= 0 ||
    duration > 12 * 3_600_000 ||
    localStart.slice(0, 10) !== localEnd.slice(0, 10)
  )
    throw new DomainError(400, "A foglalás egy napon belüli, legfeljebb 12 órás időszak legyen.");
  if (officeMeetingOverlap(room, localStart, localEnd))
    throw new DomainError(
      409,
      "Kedden 09:00–12:00 között a Kanapé foglalt: CityLife heti meeting. A Tárgyaló foglalható.",
    );
  return { room, localStart, localEnd, startAt, endAt };
}
export function officeMeetingOverlap(room: OfficeRoom, start: string, end: string) {
  return (
    room === "sofa" &&
    new Date(`${start.slice(0, 10)}T12:00:00Z`).getUTCDay() === 2 &&
    start.slice(11) < "12:00" &&
    end.slice(11) > "09:00"
  );
}
export function officeDraft(
  input: Record<string, unknown>,
  organizerId: string,
  now = Date.now(),
): OfficeDraft {
  const times = officeTimes(input, now);
  if (input.kind !== "own" && input.kind !== "shared")
    throw new DomainError(400, "Válassz foglalástípust.");
  const topic = text(input.topic, 500, "találkozó témája");
  const subject = text(input.subject, 200, "tárgy");
  const customerName = text(input.customerName, 200, "ügyfél neve");
  if (!topic) throw new DomainError(400, "A találkozó típusa vagy témája kötelező.");
  if (input.kind === "shared" && !customerName)
    throw new DomainError(400, "Közös időpontnál az ügyfél neve kötelező.");
  if (
    !Array.isArray(input.participantIds) ||
    input.participantIds.some((id) => typeof id !== "string" || !id || id.length > 100)
  )
    throw new DomainError(400, "Hibás résztvevőlista.");
  const guests = [...new Set(input.participantIds as string[])].filter((id) => id !== organizerId);
  if (input.kind === "shared" && !guests.length)
    throw new DomainError(400, "Válassz legalább egy kollégát.");
  if (input.kind === "own" && guests.length)
    throw new DomainError(400, "Saját foglaláshoz ne adj meg meghívottat.");
  const participantIds = [organizerId, ...guests];
  if (participantIds.length > 30) throw new DomainError(400, "Túl sok résztvevő.");
  if (times.room === "meeting" && participantIds.length >= 5)
    throw new DomainError(400, "A Tárgyalóban az ügyféllel együtt legfeljebb 5 fő fér el.");
  const rawPhone = text(input.customerPhone, 40, "telefonszám");
  const customerEmail = text(input.customerEmail, 254, "e-mail-cím");
  if (input.kitchen !== undefined && typeof input.kitchen !== "boolean")
    throw new DomainError(400, "Hibás konyhás jelölés.");
  const kitchen = input.kitchen === true;
  const kitchenProject = text(input.kitchenProject, 200, "projekt");
  const kitchenApartment = text(input.kitchenApartment, 100, "lakásszám");
  if (
    kitchen &&
    (!customerName || !rawPhone || !customerEmail || !kitchenProject || !kitchenApartment)
  )
    throw new DomainError(
      400,
      "Konyhás foglaláshoz név, telefon, e-mail, projekt és lakásszám szükséges.",
    );
  if (customerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail))
    throw new DomainError(400, "Adj meg érvényes ügyfél-e-mail-címet.");
  return {
    ...times,
    kind: input.kind,
    topic,
    subject,
    customerName,
    customerEmail,
    customerPhone: rawPhone ? normalizePhone(rawPhone) : "",
    kitchen,
    kitchenProject: kitchen ? kitchenProject : "",
    kitchenApartment: kitchen ? kitchenApartment : "",
    participantIds,
  };
}
export function officeTitle(
  booking: Pick<OfficeBooking, "participants" | "kind" | "customerName" | "topic">,
) {
  return [
    booking.participants.map((p) => p.name).join(", "),
    booking.kind === "shared" ? booking.customerName : "",
    booking.topic,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function officeCalendarDetails(booking: OfficeBooking) {
  const [organizer, ...guests] = booking.participants;
  const description = [
    booking.topic ? `Találkozó részletei:\n${booking.topic}` : "",
    [
      booking.customerName ? `Ügyfél: ${booking.customerName}` : "",
      booking.customerPhone ? `Telefon: ${booking.customerPhone}` : "",
      booking.customerEmail ? `E-mail: ${booking.customerEmail}` : "",
      booking.kitchen && booking.kitchenProject ? `Projekt: ${booking.kitchenProject}` : "",
      booking.kitchen && booking.kitchenApartment ? `Lakás: ${booking.kitchenApartment}` : "",
      organizer ? `Szervező: ${organizer.name}` : "",
      guests.length ? `Résztvevők: ${guests.map((p) => p.name).join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    "City Life CRM",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    title: booking.subject
      ? [booking.customerName, booking.subject].filter(Boolean).join(" - ")
      : [booking.topic, booking.customerName].filter(Boolean).join(" – "),
    location: `City Life · ${OFFICE_ROOMS[booking.room]}`,
    description,
    start: booking.startAt,
    durationMinutes: (Date.parse(booking.endAt) - Date.parse(booking.startAt)) / 60_000,
  };
}
export const officeGoogleCalendar = (booking: OfficeBooking) =>
  googleCalendarUrl(officeCalendarDetails(booking));
/** A személyes CRM-naptár ugyanebből az élő foglalásból olvas, nincs másolat. */
export const officeInPersonalCalendar = (booking: OfficeBooking, userId: string) =>
  (booking.state === "pending" || booking.state === "confirmed") &&
  booking.participants.some((p) => p.id === userId && p.response === "accepted");

export function officeRecurringMeetings(from: string, to: string): OfficeBooking[] {
  const result: OfficeBooking[] = [];
  const end = localMinute(to).slice(0, 10);
  for (
    let day = localMinute(from).slice(0, 10);
    day <= end;
    day = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  ) {
    if (new Date(`${day}T12:00:00Z`).getUTCDay() !== 2) continue;
    const startAt = budapestInstant(`${day}T09:00`),
      endAt = budapestInstant(`${day}T12:00`);
    if (startAt >= to || endAt <= from) continue;
    result.push({
      id: `weekly-${day}`,
      organizerId: "",
      room: "sofa",
      kind: "own",
      localStart: `${day}T09:00`,
      localEnd: `${day}T12:00`,
      startAt,
      endAt,
      topic: "CityLife heti meeting",
      customerName: "",
      customerPhone: "",
      customerEmail: "",
      participants: [],
      proposals: [],
      state: "confirmed",
      revision: 1,
      createdAt: startAt,
      updatedAt: startAt,
    });
  }
  return result;
}

/** Közös heti esemény minden személyes CRM-naptárban; a helyfoglalási blokk külön marad. */
export function personalWeeklyMeetings(from: string, to: string): OfficeBooking[] {
  return officeRecurringMeetings(from, to)
    .map((booking) => ({
      ...booking,
      localStart: `${booking.localStart.slice(0, 10)}T10:00`,
      startAt: budapestInstant(`${booking.localStart.slice(0, 10)}T10:00`),
      topic: "City-Life heti meeting",
    }))
    .filter((booking) => booking.startAt < to && booking.endAt > from);
}

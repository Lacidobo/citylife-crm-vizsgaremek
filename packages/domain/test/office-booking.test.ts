import { describe, expect, it } from "vitest";
import {
  type OfficeBooking,
  officeCalendarDetails,
  officeDraft,
  officeGoogleCalendar,
  officeInPersonalCalendar,
  officeMeetingOverlap,
  officeRecurringMeetings,
  officeTimes,
  officeTitle,
  personalWeeklyMeetings,
} from "../src/office-booking";

const now = Date.parse("2029-12-01T00:00:00Z");
const input = () => ({
  kind: "own",
  room: "sofa",
  localStart: "2030-01-07T09:00",
  localEnd: "2030-01-07T10:00",
  topic: "Szerződés",
  participantIds: [],
});
const sample = (): OfficeBooking => ({
  id: "one",
  organizerId: "a",
  room: "sofa",
  kind: "shared",
  localStart: "2030-01-07T09:00",
  localEnd: "2030-01-07T10:00",
  startAt: "2030-01-07T08:00:00.000Z",
  endAt: "2030-01-07T09:00:00.000Z",
  topic: "Konyhabemutató",
  customerName: "Kovács Péter",
  customerPhone: "",
  customerEmail: "",
  participants: [
    { id: "a", name: "Szilágyi László", response: "accepted" },
    { id: "b", name: "Szilágyi Tünde", response: "pending" },
  ],
  proposals: [],
  state: "pending",
  revision: 1,
  createdAt: "",
  updatedAt: "",
});
describe("irodafoglalás szabályai", () => {
  it("a rövid tárgy külön mező, a meglévő témát és CRM-címet nem módosítja", () => {
    const draft = officeDraft({ ...input(), subject: "  Szerződés egyeztetése  " }, "a", now);
    expect(draft.subject).toBe("Szerződés egyeztetése");
    expect(draft.topic).toBe("Szerződés");
    expect(officeDraft(input(), "a", now).subject).toBe("");
    expect(() => officeDraft({ ...input(), subject: "x".repeat(201) }, "a", now)).toThrow("tárgy");
    const booking = { ...sample(), subject: "Rövid tárgy" };
    expect(officeTitle(booking)).toBe(officeTitle(sample()));
  });
  it("az új külső naptárcím ügyfélnév és tárgy, a részletes téma a leírásba kerül", () => {
    const booking = { ...sample(), subject: "Szerződés egyeztetése" };
    const details = officeCalendarDetails(booking);
    expect(details.title).toBe("Kovács Péter - Szerződés egyeztetése");
    expect(details.description).toContain("Ügyfél: Kovács Péter");
    expect(details.description).toContain("Találkozó részletei:\nKonyhabemutató");
    expect(details.description).toContain("City Life CRM");
    expect(details.title).not.toContain("Konyhabemutató");
    expect(new URL(officeGoogleCalendar(booking)).searchParams.get("text")).toBe(details.title);
    expect(officeCalendarDetails({ ...booking, customerName: "" }).title).toBe(
      "Szerződés egyeztetése",
    );
  });
  it("saját foglalás ügyfél nélkül és kötelező szabad szöveggel", () => {
    const draft = officeDraft(input(), "a", now);
    expect(draft.participantIds).toEqual(["a"]);
    expect(draft.customerName).toBe("");
    expect(draft.startAt).toBe("2030-01-07T08:00:00.000Z");
  });
  it("üres téma nem fogadható el", () =>
    expect(() => officeDraft({ ...input(), topic: "  " }, "a", now)).toThrow("kötelező"));
  it("közös foglaláshoz ügyfél és meghívott kell", () => {
    expect(() =>
      officeDraft({ ...input(), kind: "shared", participantIds: ["b"] }, "a", now),
    ).toThrow("ügyfél neve");
    expect(() =>
      officeDraft({ ...input(), kind: "shared", customerName: "Ügyfél" }, "a", now),
    ).toThrow("legalább egy");
    expect(
      officeDraft(
        { ...input(), kind: "shared", customerName: "Ügyfél", participantIds: ["b", "a", "b"] },
        "a",
        now,
      ).participantIds,
    ).toEqual(["a", "b"]);
  });
  it("saját foglalás nem rejthet meghívottat", () =>
    expect(() => officeDraft({ ...input(), participantIds: ["b"] }, "a", now)).toThrow(
      "Saját foglaláshoz",
    ));
  it("a tárgyalóban az ügyfélnek is kell hely", () =>
    expect(() =>
      officeDraft(
        {
          ...input(),
          room: "meeting",
          kind: "shared",
          customerName: "Ügyfél",
          participantIds: ["b", "c", "d", "e"],
        },
        "a",
        now,
      ),
    ).toThrow("5 fő"));
  it("hibás email és telefonszám elutasítva", () => {
    expect(() => officeDraft({ ...input(), customerEmail: "nem email" }, "a", now)).toThrow(
      "e-mail",
    );
    expect(() => officeDraft({ ...input(), customerPhone: "hiba" }, "a", now)).toThrow("telefon");
  });
  it.each([
    ["2030-01-08T08:30", "2030-01-08T09:01"],
    ["2030-01-08T09:00", "2030-01-08T12:00"],
    ["2030-01-08T11:59", "2030-01-08T13:00"],
  ])("keddi Kanapé-átfedés: %s", (localStart, localEnd) =>
    expect(() => officeTimes({ ...input(), localStart, localEnd }, now)).toThrow("heti meeting"),
  );
  it.each([
    ["2030-01-08T08:00", "2030-01-08T09:00"],
    ["2030-01-08T12:00", "2030-01-08T13:00"],
  ])("keddi határidőpont engedélyezett: %s", (localStart, localEnd) =>
    expect(officeTimes({ ...input(), localStart, localEnd }, now).room).toBe("sofa"),
  );
  it("a tárgyaló kedd 9–12 között is foglalható", () =>
    expect(
      officeTimes(
        {
          ...input(),
          room: "meeting",
          localStart: "2030-01-08T09:00",
          localEnd: "2030-01-08T12:00",
        },
        now,
      ).room,
    ).toBe("meeting"));
  it("múltbeli, fordított és többnapos időszak nem foglalható", () => {
    expect(() => officeTimes(input(), Date.parse("2031-01-01"))).toThrow("jövőbeli");
    expect(() => officeTimes({ ...input(), localEnd: "2030-01-07T08:00" }, now)).toThrow(
      "egy napon",
    );
    expect(() => officeTimes({ ...input(), localEnd: "2030-01-08T08:00" }, now)).toThrow(
      "egy napon",
    );
  });
  it("a nem létező vagy kétértelmű budapesti időt nem találja ki", () => {
    expect(() =>
      officeTimes(
        { ...input(), localStart: "2030-03-31T02:15", localEnd: "2030-03-31T03:15" },
        now,
      ),
    ).toThrow("nem létezik");
    expect(() =>
      officeTimes(
        { ...input(), localStart: "2030-10-27T02:15", localEnd: "2030-10-27T03:15" },
        now,
      ),
    ).toThrow("kétszer");
  });
  it("naptári cím: szervező, többi teljes név, ügyfél, téma", () =>
    expect(officeTitle(sample())).toBe(
      "Szilágyi László, Szilágyi Tünde · Kovács Péter · Konyhabemutató",
    ));
  it("személyes naptárban csak elfogadás után, lemondáskor eltűnik", () => {
    const booking = sample();
    expect(officeInPersonalCalendar(booking, "a")).toBe(true);
    expect(officeInPersonalCalendar(booking, "b")).toBe(false);
    booking.participants[1]!.response = "accepted";
    expect(officeInPersonalCalendar(booking, "b")).toBe(true);
    booking.state = "cancelled";
    expect(officeInPersonalCalendar(booking, "a")).toBe(false);
  });
  it("ismétlődő meeting hónapváltáskor és nyári/téli időben is helyi 9–12", () => {
    const winter = officeRecurringMeetings("2030-01-01T00:00:00.000Z", "2030-02-01T00:00:00.000Z");
    expect(winter).toHaveLength(5);
    expect(winter[0]!.startAt.slice(11, 16)).toBe("08:00");
    const summer = officeRecurringMeetings("2030-07-01T00:00:00.000Z", "2030-08-01T00:00:00.000Z");
    expect(summer[0]!.startAt.slice(11, 16)).toBe("07:00");
    expect(officeMeetingOverlap("meeting", "2030-01-08T09:00", "2030-01-08T12:00")).toBe(false);
  });
  it("a személyes heti meeting minden kedden 10–12, télen és nyáron is budapesti idő szerint", () => {
    const winter = personalWeeklyMeetings("2030-01-01T00:00:00.000Z", "2030-02-01T00:00:00.000Z");
    expect(winter).toHaveLength(5);
    expect(winter[0]).toMatchObject({
      topic: "City-Life heti meeting",
      localStart: "2030-01-01T10:00",
      localEnd: "2030-01-01T12:00",
      startAt: "2030-01-01T09:00:00.000Z",
      endAt: "2030-01-01T11:00:00.000Z",
    });
    const summer = personalWeeklyMeetings("2030-07-01T00:00:00.000Z", "2030-08-01T00:00:00.000Z");
    expect(summer[0]!.startAt.slice(11, 16)).toBe("08:00");
    expect(summer[0]!.endAt.slice(11, 16)).toBe("10:00");
    expect(
      personalWeeklyMeetings("2030-01-08T08:00:00.000Z", "2030-01-08T09:00:00.000Z"),
    ).toHaveLength(0);
    expect(
      personalWeeklyMeetings("2030-01-08T11:00:00.000Z", "2030-01-09T00:00:00.000Z"),
    ).toHaveLength(0);
  });
  it("Google-mentés a témát és ügyfelet címként, a résztvevőket és elérhetőségeket leírásként adja át", () => {
    const b = sample();
    b.customerPhone = "+36301234567";
    b.customerEmail = "ugyfel@example.test";
    const url = new URL(officeGoogleCalendar(b));
    expect(url.searchParams.get("dates")).toBe("20300107T080000Z/20300107T090000Z");
    expect(url.searchParams.get("location")).toContain("Kanapé");
    expect(url.searchParams.get("text")).toBe("Konyhabemutató – Kovács Péter");
    const description = url.searchParams.get("details")!;
    expect(description).toContain("Szervező: Szilágyi László");
    expect(description).toContain("Résztvevők: Szilágyi Tünde");
    expect(description).toBe(
      [
        "Találkozó részletei:",
        "Konyhabemutató",
        "",
        "Ügyfél: Kovács Péter",
        `Telefon: ${b.customerPhone}`,
        `E-mail: ${b.customerEmail}`,
        "Szervező: Szilágyi László",
        "Résztvevők: Szilágyi Tünde",
        "",
        "City Life CRM",
      ].join("\n"),
    );
    expect(description.split(b.customerPhone)).toHaveLength(2);
    expect(description.split(b.customerEmail)).toHaveLength(2);
    expect(description).not.toContain("Hívás:");
    expect(description).not.toContain("Levél:");
  });
  it("ügyfél és elérhetőségek nélkül nem keletkezik üres név vagy hivatkozás", () => {
    const b = sample();
    b.customerName = "";
    const details = officeCalendarDetails(b);
    expect(details.title).toBe("Konyhabemutató");
    expect(details.description).not.toContain("tel:");
    expect(details.description).not.toContain("mailto:");
    expect(details.title).not.toContain("Szilágyi");
  });
});

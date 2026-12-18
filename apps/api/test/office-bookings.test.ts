import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, resetAll } from "./helpers";

beforeEach(resetAll);
const draft = (extra: Record<string, unknown> = {}) => ({
  action: "create",
  kind: "own",
  room: "sofa",
  localStart: "2030-01-07T09:00",
  localEnd: "2030-01-07T10:00",
  topic: "Szerződés",
  participantIds: [],
  ...extra,
});
const create = (user = "sales1", extra: Record<string, unknown> = {}) =>
  call("/api/office-bookings", user, { body: draft(extra) });
type Saved = {
  booking: {
    id: string;
    revision: number;
    state: string;
    subject: string;
    topic: string;
    customerPhone: string;
    customerEmail: string;
    participants: { id: string; response: string }[];
    proposals: unknown[];
  };
};
const list = (user: string, scope = "all") =>
  call(
    `/api/office-bookings?from=2030-01-01T00:00:00Z&to=2030-02-01T00:00:00Z&scope=${scope}`,
    user,
  );
const change = (
  booking: Saved["booking"],
  user: string,
  action: string,
  extra: Record<string, unknown> = {},
) =>
  call("/api/office-bookings", user, {
    body: { action, id: booking.id, revision: booking.revision, ...extra },
  });

describe("irodafoglalás API", () => {
  it("konyhás foglalás minden külön adatmezője kötelező, a normál foglalás változatlan", async () => {
    expect((await create("sales1", { kitchen: true })).status).toBe(400);
    const full = {
      kitchen: true,
      customerName: "Kovács Péter",
      customerPhone: "+36301234567",
      customerEmail: "peter@example.test",
      kitchenProject: "ORIENT Park",
      kitchenApartment: "C / L4-19",
    };
    const response = await create("sales1", full);
    expect(response.status).toBe(200);
    const { booking } = (await response.json()) as Saved & {
      booking: { kitchen: boolean; kitchenProject: string; kitchenApartment: string };
    };
    expect(booking.kitchen).toBe(true);
    expect(booking.kitchenProject).toBe("ORIENT Park");
    expect(booking.kitchenApartment).toBe("C / L4-19");
    const exportResult = await call(
      `/api/office-bookings/${booking.id}/calendar?target=kitchen`,
      "sales1",
    );
    expect(exportResult.status).toBe(200);
    expect(exportResult.headers.get("content-type")).toContain("text/calendar");
    const ics = (await exportResult.text()).replace(/\\r\\n /g, "");
    for (const field of [
      "X-CITYLIFE-CUSTOMER-NAME:Kovács Péter",
      "X-CITYLIFE-CUSTOMER-EMAIL:peter@example.test",
      "X-CITYLIFE-CUSTOMER-PHONE:+36301234567",
      "X-CITYLIFE-PROJECT:ORIENT Park",
      "X-CITYLIFE-APARTMENT:C / L4-19",
    ])
      expect(ics).toContain(field);
  });
  it("nem konyhás foglalás nem exportálható konyha formátumban", async () => {
    const { booking } = (await (await create()).json()) as Saved;
    expect(
      (await call(`/api/office-bookings/${booking.id}/calendar?target=kitchen`, "sales1")).status,
    ).toBe(400);
  });
  it("az új tárgy menthető, módosítható és törölhető; régi kliens nem törli véletlenül", async () => {
    let { booking } = (await (
      await create("sales1", { subject: "Szerződés egyeztetése" })
    ).json()) as Saved;
    expect(booking.subject).toBe("Szerződés egyeztetése");
    expect(booking.topic).toBe("Szerződés");
    const id = booking.id;
    ({ booking } = (await (
      await change(
        booking,
        "sales1",
        "update",
        draft({ action: "update", topic: "Részletes téma" }),
      )
    ).json()) as Saved);
    expect(booking.subject).toBe("Szerződés egyeztetése");
    expect(booking.topic).toBe("Részletes téma");
    ({ booking } = (await (
      await change(booking, "sales1", "update", draft({ action: "update", subject: "Új tárgy" }))
    ).json()) as Saved);
    expect(booking.subject).toBe("Új tárgy");
    ({ booking } = (await (
      await change(booking, "sales1", "update", draft({ action: "update", subject: "" }))
    ).json()) as Saved);
    expect(booking.subject).toBe("");
    expect(booking.id).toBe(id);
  });
  it("Google és Apple: ügyfélnév - tárgy cím, a hosszabb téma és minden korábbi adat a leírásban", async () => {
    const { booking } = (await (
      await create("sales1", {
        subject: "Szerződés egyeztetése",
        topic: "A teljes szerződés és a fizetési ütemezés átbeszélése.",
        customerName: "Kovács Anna",
        customerPhone: "+36301234567",
        customerEmail: "ugyfel@example.test",
      })
    ).json()) as Saved;
    const google = (await (
      await call(`/api/office-bookings/${booking.id}/calendar?target=google`, "sales1")
    ).json()) as { url: string };
    const params = new URL(google.url).searchParams;
    expect(params.get("text")).toBe("Kovács Anna - Szerződés egyeztetése");
    const description = params.get("details") ?? "";
    for (const value of [
      "Találkozó részletei:",
      "Ügyfél: Kovács Anna",
      booking.topic,
      "Szervező: Eladó Egy",
      "Telefon: +36301234567",
      "E-mail: ugyfel@example.test",
      "City Life CRM",
    ]) {
      expect(description).toContain(value);
    }
    expect(description).not.toContain("Hívás:");
    expect(description).not.toContain("Levél:");
    expect(description.split("+36301234567")).toHaveLength(2);
    expect(description.split("ugyfel@example.test")).toHaveLength(2);
    const apple = await call(`/api/office-bookings/${booking.id}/calendar?target=apple`, "sales1");
    const ics = (await apple.text()).replace(/\r\n /g, "");
    expect(ics).toContain("SUMMARY:Kovács Anna - Szerződés egyeztetése");
    expect(ics).toContain(`UID:citylife-office-${booking.id}@crm.city-life.hu`);
    expect(ics).toContain(`DESCRIPTION:${description.replace(/\n/g, "\\n")}`);
    expect(params.get("dates")).toBe("20300107T080000Z/20300107T090000Z");
    expect(params.get("location")).toBe("City Life · Kanapé");
  });
  it("hitelesítés, azonos eredet és adathibák", async () => {
    expect((await create("")).status).toBe(401);
    expect(
      (
        await call("/api/office-bookings", "sales1", {
          body: draft(),
          headers: { Origin: "https://evil.test" },
        })
      ).status,
    ).toBe(403);
    expect((await create("sales1", { topic: "" })).status).toBe(400);
    expect(
      (await create("sales1", { participantIds: ["gone"], kind: "shared", customerName: "Ügyfél" }))
        .status,
    ).toBe(400);
    expect((await call("/api/office-bookings?from=bad&to=bad", "sales1")).status).toBe(400);
  });
  it("saját foglalás azonnal a saját naptárba kerül", async () => {
    const response = await create();
    expect(response.status).toBe(200);
    const { booking } = (await response.json()) as Saved;
    expect(booking.state).toBe("confirmed");
    const mine = (await (await list("sales1", "mine")).json()) as { bookings: unknown[] };
    expect(mine.bookings).toHaveLength(1);
    expect(
      ((await (await list("sales2", "mine")).json()) as { bookings: unknown[] }).bookings,
    ).toHaveLength(0);
  });
  it("párhuzamos foglalásokból pontosan egy sikerül", async () => {
    const results = await Promise.all([create("sales1"), create("sales2")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("két külön helyszín két külön kollégával használható", async () => {
    expect((await create()).status).toBe(200);
    expect((await create("sales2", { room: "meeting" })).status).toBe(200);
  });
  it("ugyanaz a kolléga két helyszínen nem lehet egyszerre", async () => {
    await create();
    expect((await create("sales1", { room: "meeting" })).status).toBe(409);
  });
  it("szomszédos időpontok nem ütköznek", async () => {
    await create();
    expect(
      (await create("sales2", { localStart: "2030-01-07T10:00", localEnd: "2030-01-07T11:00" }))
        .status,
    ).toBe(200);
  });
  it("keddi meeting a Kanapét blokkolja, a tárgyalót nem", async () => {
    const times = { localStart: "2030-01-08T09:00", localEnd: "2030-01-08T12:00" };
    expect((await create("sales1", times)).status).toBe(409);
    expect((await create("sales1", { ...times, room: "meeting" })).status).toBe(200);
    const rows = (await (await list("sales1")).json()) as { bookings: { id: string }[] };
    expect(rows.bookings.filter((b) => b.id.startsWith("weekly-"))).toHaveLength(5);
  });
  it("közös foglalás csak elfogadás után kerül a meghívott személyes naptárába", async () => {
    const { booking } = (await (
      await create("sales1", {
        kind: "shared",
        customerName: "Kovács Péter",
        participantIds: ["sales2"],
      })
    ).json()) as Saved;
    expect(booking.state).toBe("pending");
    expect(
      ((await (await list("sales2", "mine")).json()) as { bookings: unknown[] }).bookings,
    ).toHaveLength(0);
    const notification = await env.DB.prepare(
      "SELECT url FROM crm_notifications WHERE user_id='sales2' AND kind='office_booking'",
    ).first<{ url: string }>();
    expect(notification?.url).toContain(booking.id);
    expect((await change(booking, "lead-mgr", "accept")).status).toBe(403);
    expect(
      (await call(`/api/office-bookings/${booking.id}/calendar?target=google`, "sales1")).status,
    ).toBe(403);
    const accepted = await change(booking, "sales2", "accept");
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as Saved).booking.state).toBe("confirmed");
    expect(
      ((await (await list("sales2", "mine")).json()) as { bookings: unknown[] }).bookings,
    ).toHaveLength(1);
  });
  it("meghívott kolléga átfedő saját foglalása is ütközés", async () => {
    await create("sales2", { room: "meeting" });
    expect(
      (
        await create("sales1", {
          kind: "shared",
          customerName: "Ügyfél",
          participantIds: ["sales2"],
        })
      ).status,
    ).toBe(409);
  });
  it("szerkesztés visszavonja az elfogadásokat; elavult verzió nem írhat felül", async () => {
    let { booking } = (await (
      await create("sales1", { kind: "shared", customerName: "Ügyfél", participantIds: ["sales2"] })
    ).json()) as Saved;
    const original = booking;
    ({ booking } = (await (await change(booking, "sales2", "accept")).json()) as Saved);
    expect((await change(original, "sales1", "cancel")).status).toBe(409);
    ({ booking } = (await (
      await change(
        booking,
        "sales1",
        "update",
        draft({
          kind: "shared",
          customerName: "Ügyfél",
          participantIds: ["sales2"],
          action: "update",
          localStart: "2030-01-07T11:00",
          localEnd: "2030-01-07T12:00",
        }),
      )
    ).json()) as Saved);
    expect(booking.state).toBe("pending");
    expect(booking.participants.find((p) => p.id === "sales2")?.response).toBe("pending");
    expect(
      ((await (await list("sales2", "mine")).json()) as { bookings: unknown[] }).bookings,
    ).toHaveLength(0);
  });
  it("javaslat nem foglal új időszakot és nem írja át önkényesen a foglalást", async () => {
    const { booking } = (await (
      await create("sales1", { kind: "shared", customerName: "Ügyfél", participantIds: ["sales2"] })
    ).json()) as Saved;
    const response = await change(booking, "sales2", "propose", {
      room: "meeting",
      localStart: "2030-01-07T11:00",
      localEnd: "2030-01-07T12:00",
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as Saved).booking.proposals).toHaveLength(1);
    const row = await env.DB.prepare("SELECT local_start FROM crm_office_bookings WHERE id=?")
      .bind(booking.id)
      .first<{ local_start: string }>();
    expect(row?.local_start).toBe("2030-01-07T09:00");
    expect(
      (
        await create("lead-mgr", {
          room: "meeting",
          localStart: "2030-01-07T11:00",
          localEnd: "2030-01-07T12:00",
        })
      ).status,
    ).toBe(200);
  });
  it("idegen nem szerkeszthet és nem láthat elérhetőségeket", async () => {
    const { booking } = (await (
      await create("sales1", {
        customerName: "Ügyfél",
        customerPhone: "+36301234567",
        customerEmail: "a@example.test",
      })
    ).json()) as Saved;
    expect((await change(booking, "sales2", "cancel")).status).toBe(403);
    expect((await change(booking, "sales2", "update", draft({ action: "update" }))).status).toBe(
      403,
    );
    const other = (await (
      await call(`/api/office-bookings/${booking.id}`, "sales2")
    ).json()) as Saved;
    expect(other.booking.customerPhone).toBe("");
    expect(other.booking.customerEmail).toBe("");
    const own = (await (
      await call(`/api/office-bookings/${booking.id}`, "sales1")
    ).json()) as Saved;
    expect(own.booking.customerPhone).toBe("+36301234567");
    expect(
      (await call(`/api/office-bookings/${booking.id}/calendar?target=apple`, "sales2")).status,
    ).toBe(403);
    expect(
      (await call(`/api/office-bookings/${booking.id}/calendar?target=apple&open=1`, "sales2"))
        .status,
    ).toBe(403);
  });
  it("elfogadott foglalásból Google és stabil azonosítójú ICS készül", async () => {
    const { booking } = (await (
      await create("sales1", {
        customerName: "Kovács Péter",
        customerPhone: "+36301234567",
        customerEmail: "ugyfel@example.test",
      })
    ).json()) as Saved;
    const google = await call(
      `/api/office-bookings/${booking.id}/calendar?target=google`,
      "sales1",
    );
    expect(google.status).toBe(200);
    expect(((await google.json()) as { url: string }).url).toContain("calendar.google.com");
    const ics = await call(`/api/office-bookings/${booking.id}/calendar?target=apple`, "sales1");
    expect(ics.headers.get("Content-Type")).toContain("text/calendar");
    expect(ics.headers.get("Content-Disposition")).toContain("attachment;");
    const text = (await ics.text()).replace(/\r\n /g, "");
    expect(text).toContain(`UID:citylife-office-${booking.id}@crm.city-life.hu`);
    expect(text).toContain("SUMMARY:Szerződés – Kovács Péter");
    expect(text).toContain("Szervező: Eladó Egy");
    expect(text).toContain("Telefon: +36301234567");
    expect(text).toContain("E-mail: ugyfel@example.test");
    const opened = await call(
      `/api/office-bookings/${booking.id}/calendar?target=apple&open=1`,
      "sales1",
    );
    expect(opened.status).toBe(200);
    expect(opened.headers.get("Content-Type")).toContain("text/calendar");
    expect(opened.headers.get("Content-Disposition")).toBe(
      `inline; filename="irodafoglalas-${booking.id}.ics"`,
    );
    const openText = (await opened.text()).replace(/\r\n /g, "");
    expect(openText.replace(/^DTSTAMP:.*$/m, "")).toBe(text.replace(/^DTSTAMP:.*$/m, ""));
  });
  it("lemondás és elutasítás felszabadítja a helyszínt és eltávolítja a személyes eseményt", async () => {
    let { booking } = (await (await create()).json()) as Saved;
    expect((await change(booking, "sales1", "cancel")).status).toBe(200);
    expect(
      ((await (await list("sales1", "mine")).json()) as { bookings: unknown[] }).bookings,
    ).toHaveLength(0);
    ({ booking } = (await (
      await create("sales1", { kind: "shared", customerName: "Ügyfél", participantIds: ["sales2"] })
    ).json()) as Saved);
    expect((await change(booking, "sales2", "decline")).status).toBe(200);
    expect((await create("lead-mgr")).status).toBe(200);
    expect(
      (await call(`/api/office-bookings/${booking.id}/calendar?target=google`, "sales1")).status,
    ).toBe(403);
  });
});

import { describe, expect, it } from "vitest";
import * as next from "../src/viewing-sms";
// @ts-expect-error – a régi, típus nélküli modul másolata (referencia-viselkedés)
import * as legacy from "./legacy/viewing-sms-domain.mjs";

/** Lefuttatja mindkét implementációt; az eredmény vagy a hiba (státusz + üzenet) legyen azonos. */
function outcome(fn: () => unknown) {
  try {
    return { ok: fn() };
  } catch (e) {
    const err = e as { status?: number; message: string };
    return { error: { status: err.status, message: err.message } };
  }
}
function same<A extends unknown[]>(name: keyof typeof next & keyof typeof legacy, ...args: A) {
  const a = outcome(() =>
    (legacy as unknown as Record<string, (...x: unknown[]) => unknown>)[name]?.(...args),
  );
  const b = outcome(() =>
    (next as unknown as Record<string, (...x: unknown[]) => unknown>)[name]?.(...args),
  );
  expect(b).toEqual(a);
  return b;
}

const NOW = Date.parse("2026-10-27T09:30:00Z");
const viewing = {
  id: 7,
  revision: 3,
  start_at: "2026-10-27T13:00:00.000Z",
  customer_name: "Kiss Árpád",
  location: "City Life iroda, Debrecen",
  salesperson_name: "Szilágyi László",
  property: "Ref.: A12 · #5 – Lakás",
  recipient_phone: "+36301234567",
};

describe("telefonszám", () => {
  const inputs = [
    "+36 30 123 4567",
    "06301234567",
    "0036301234567",
    "301234567",
    "36301234567",
    "(30) 123-4567",
    "+4915112345678",
    "123",
    "abc",
    "",
    "  +36301234567 ",
    "+0123456789",
    "70123456",
    42,
    null,
    undefined,
  ];
  it.each(inputs.map((v) => [String(v), v]))("normalizePhone(%s)", (_l, v) => {
    same("normalizePhone", v);
  });
  it("smsUrl iOS és egyéb platform", () => {
    same("smsUrl", "+36301234567", "Szia & üdv ő", "ios");
    same("smsUrl", "06301234567", "Szia", "other");
    same("smsUrl", "x", "Szia");
  });
});

describe("budapesti idő és óraátállítás", () => {
  const locals = [
    "2026-10-27T15:00",
    "2026-03-29T02:30",
    "2026-03-29T03:00",
    "2026-10-25T02:30",
    "2026-10-25T01:59",
    "2026-02-30T10:00",
    "nem dátum",
    "2026-10-27T15:00:00",
    5,
    null,
  ];
  it.each(locals.map((v) => [String(v), v]))(
    "budapestCandidates / budapestInstant(%s)",
    (_l, v) => {
      same("budapestCandidates", v);
      same("budapestInstant", v);
      same("budapestInstant", v, "earlier");
      same("budapestInstant", v, "later");
    },
  );
  it("localMinute / viewingTime", () => {
    for (const v of [
      "2026-10-27T13:00:00Z",
      "2026-03-29T00:59:00Z",
      "2026-03-29T01:00:00Z",
      "2026-10-24T23:30:00Z",
    ]) {
      same("localMinute", v);
      same("viewingTime", v);
    }
  });
});

describe("SMS-szöveg és esedékesség", () => {
  it("confirmation / reminder / érvénytelen / nem aznapi", () => {
    const confirmation = next.smsText(viewing, "confirmation", NOW);
    expect(confirmation.split("\n")).toEqual([
      "Tisztelt Kiss Árpád!",
      "Visszaigazolom az egyeztetett ingatlanmegtekintést.",
      "Időpont: 2026. 10. 27., 14:00.",
      "Helyszín: City Life iroda, Debrecen.",
      "Üdvözlettel: Szilágyi László,",
      "City Life Ingatlaniroda.",
    ]);
    // A jóváhagyott eltérés csak a tördelés; a szöveges tartalom a régi sabloné.
    expect(confirmation.replaceAll("\n", " ")).toBe(legacy.smsText(viewing, "confirmation", NOW));
    same("smsText", viewing, "reminder", NOW);
    same("smsText", viewing, "valami", NOW);
    same("smsText", viewing, "reminder", Date.parse("2026-10-20T09:00:00Z"));
  });
  it("due()", () => {
    const base = {
      ...viewing,
      status: "pending",
      lead_status: "open",
      user_active: 1,
      remind_at: "2026-10-27T08:00:00Z",
    };
    for (const patch of [
      {},
      { status: "sent" },
      { lead_status: "closed" },
      { user_active: 0 },
      { remind_at: "2026-10-27T10:00:00Z" },
    ]) {
      same("due", { ...base, ...patch }, NOW);
    }
    same("due", base, Date.parse("2026-10-27T13:00:00Z"));
  });
});

describe("naptár (ICS)", () => {
  it("megtekintés ICS (hosszú sor, ékezetek, speciális karakterek)", () => {
    same("viewingCalendar", viewing, NOW);
    same(
      "viewingCalendar",
      { ...viewing, customer_name: "Árvíztűrő; Tükörfúrógép, \\ Kft.", property: "ő".repeat(120) },
      NOW,
    );
  });
  const goodId = "123e4567-e89b-42d3-a456-426614174000";
  it("ügyfél-naptár: érvényes és hibás bemenetek", () => {
    const lead = { name: "Nagy Éva", phone: "+36201112222" };
    same(
      "customerCalendar",
      lead,
      { title: "Visszahívás", eventId: goodId, localStart: "2026-11-02T09:00" },
      NOW,
    );
    same(
      "customerCalendar",
      null,
      {
        title: "Egyedi",
        eventId: goodId,
        localStart: "2026-11-02T09:15",
        durationMinutes: 45,
        reminders: [10],
      },
      NOW,
    );
    same(
      "customerCalendar",
      lead,
      { title: "", eventId: goodId, localStart: "2026-11-02T09:00" },
      NOW,
    );
    same(
      "customerCalendar",
      lead,
      { title: "x".repeat(1001), eventId: goodId, localStart: "2026-11-02T09:00" },
      NOW,
    );
    same(
      "customerCalendar",
      lead,
      { title: "x", eventId: "rossz", localStart: "2026-11-02T09:00" },
      NOW,
    );
    same(
      "customerCalendar",
      lead,
      { title: "x", eventId: goodId, localStart: "2026-11-02T09:07" },
      NOW,
    );
    same(
      "customerCalendar",
      lead,
      { title: "x", eventId: goodId, localStart: "2026-10-26T09:00" },
      NOW,
    );
    same(
      "customerCalendar",
      lead,
      { title: "x", eventId: goodId, localStart: "2026-03-29T02:30" },
      NOW,
    );
  });
  it("gyors időpontok és alapértelmezés", () => {
    for (const t of [
      "2026-10-27T09:30:00Z",
      "2026-10-27T14:30:00Z",
      "2026-10-30T09:00:00Z",
      "2026-10-31T09:00:00Z",
      "2026-03-27T09:00:00Z",
    ]) {
      same("calendarQuickTimes", Date.parse(t));
      same("customerCalendarDefault", Date.parse(t));
    }
  });
});

describe("ingatlan címke", () => {
  it("viewingPropertyName / viewingMatchLabel", () => {
    const matches = [
      { id: 1 },
      { id: 2, title: " Szép lakás ", reference: "R-9", location: "Debrecen, Piac u." },
      { id: 3, title: "x".repeat(300), price: "45 M Ft", area: "60 m²", basics: "2 szoba" },
      { id: 4, title: "Ház", price: "70 M Ft", basics: "4 szoba" },
    ];
    for (const m of matches) {
      same("viewingPropertyName", m);
      same("viewingMatchLabel", m);
    }
  });
});

describe("naptársablonok és negyedóra-léptetés", () => {
  const tpl = { id: "t1", suffix: "Telefonos egyeztetés" };
  it("toggle oda-vissza, kézi szerkesztéssel", () => {
    for (const text of [
      "",
      "Ügyfél",
      "Ügyfél – Telefonos egyeztetés",
      "Telefonos egyeztetés – Ügyfél",
    ]) {
      const a = same("toggleCalendarTemplate", text, [], tpl) as {
        ok: { text: string; selections: unknown[] };
      };
      same("toggleCalendarTemplate", a.ok.text, a.ok.selections, tpl);
      same("toggleCalendarTemplate", `${a.ok.text}!`, a.ok.selections, tpl);
    }
  });
  it("trackCalendarSelections", () => {
    const sel = [{ id: "t1", suffix: "Telefonos egyeztetés", start: 8, end: 28 }];
    for (const [b, a] of [
      ["Ügyfél – Telefonos egyeztetés", "Ügyfél! – Telefonos egyeztetés"],
      ["Ügyfél – Telefonos egyeztetés", "Ügy"],
      ["Ügyfél – Telefonos egyeztetés", "Ügyfél – Telefonos egyeztetés."],
    ] as const) {
      same("trackCalendarSelections", b, a, sel);
    }
  });
  it("shiftCalendarQuarter", () => {
    for (const [l, d] of [
      ["2026-10-27T09:00", 1],
      ["2026-10-27T09:00", -1],
      ["2026-10-27T09:07", 1],
      ["2026-10-27T09:07", -1],
      ["rossz", 1],
    ] as const) {
      same("shiftCalendarQuarter", l, d);
    }
  });
});

describe("funkciókapcsoló", () => {
  const envs = [
    {
      CRM_FEATURE_FLAGS: JSON.stringify({
        viewing_sms_reminders: {
          enabled: true,
          userIds: ["szilagyi-laszlo", "x y", 5, "szilagyi-laszlo"],
        },
      }),
    },
    {
      CRM_FEATURE_FLAGS: JSON.stringify({
        viewing_sms_reminders: { enabled: false, userIds: ["a"] },
      }),
    },
    { CRM_FEATURE_FLAGS: "nem json" },
    {},
  ];
  it.each(envs.map((e, i) => [i, e]))("allowedIds / requireFeature #%s", (_i, env) => {
    same("allowedIds", env);
    for (const viewer of [{ id: "szilagyi-laszlo" }, { id: "masvalaki" }, null])
      same("requireFeature", viewer, env);
  });
});

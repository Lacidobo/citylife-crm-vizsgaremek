import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { CrmSnapshot, Lead, NotificationsResponse } from "./api/types";

const lead = {
  id: 1,
  name: "Kovács Anna",
  phone: "+36301234567",
  email: "anna@example.com",
  addressMode: "formal",
  knownDetails: "Két szobás lakást keres a belvárosban.",
  inquiryReason: "Befektetés",
  propertyType: "Lakás",
  propertySubtype: "Tégla",
  location: "",
  budget: "",
  city: "Budapest",
  district: "V. kerület",
  minBudget: "40",
  maxBudget: "60",
  minArea: "50",
  roomCount: "2",
  bedroomCount: "1",
  floorPreference: "2. emelet felett",
  condition: "Jó állapotú",
  requiredConditions: "Lift",
  preferredConditions: "Erkély",
  livingRoomRequired: true,
  elevatorRequired: true,
  balconyRequired: false,
  searchCityLife: true,
  searchPrivate: false,
  searchCompetitor: false,
  source: "Telefonos érdeklődés",
  status: "open",
  ownerId: "anna",
  ownerName: "Kovács Anna",
  createdById: "anna",
  createdByName: "Kovács Anna",
  nextFollowUpAt: "2026-10-26",
  nextFollowUpNote: "Visszahívás ajánlat miatt",
  closedReason: "",
  closedAt: "",
  createdAt: "2026-10-05 09:00:00",
  updatedAt: "2026-10-26 15:30:00",
  address: "1052 Budapest, Példa utca 1.",
} as Lead;

const snapshot: CrmSnapshot = {
  mode: "live",
  viewer: {
    id: "anna",
    name: "Kovács Anna",
    email: "anna@citylife.hu",
    role: "sales",
    canViewAll: false,
    canReassign: false,
    officialPhone: "",
    avatarUrl: "",
  },
  team: [{ id: "anna", name: "Kovács Anna", role: "sales", avatarUrl: "" }],
  leads: [lead],
  matches: [],
  notes: [
    {
      id: 10,
      leadId: 1,
      matchId: null,
      kind: "note",
      origin: "manual",
      editedAt: "",
      body: "Telefonon egyeztettünk a részletekről.",
      actorId: "anna",
      actorName: "Kovács Anna",
      createdAt: "2026-10-26 15:30:00",
    },
  ],
  assignments: [],
};

const notifications: NotificationsResponse = {
  userId: "anna",
  serverNow: "2026-11-13T09:00:00Z",
  snoozedUntil: "",
  popupEligible: false,
  attentionCount: 0,
  summary: [],
  pending: [],
  hasMore: false,
  nextCursor: null,
  notifications: [],
  unreadCount: 0,
  pushConfigured: false,
  pushEnabled: false,
  pushEndpoints: [],
  morningDigest: true,
  eventNotifications: true,
  canManagePreferences: false,
  digestEnabled: false,
  publicKey: "",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mockApi(handler: (url: string, init?: RequestInit) => Response = () => json(snapshot)) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("/api/notifications")) return json(notifications);
    return handler(url, init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderApp(path = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter([{ path: "*", element: <App /> }], { initialEntries: [path] })}
      />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("felület", () => {
  it.each([
    ["Visszaigazoló SMS", "Macintosh", "?"],
    ["Emlékeztető", "iPhone", "&"],
  ])(
    "a %s szerkesztett szövegét és sortöréseit másolja és nyitja meg",
    async (button, userAgent, separator) => {
      HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute("open", "");
      };
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("navigator", { userAgent, clipboard: { writeText } });
      const viewing = {
        id: 42,
        lead_id: lead.id,
        customer_name: lead.name,
        property: "Belvárosi lakás",
        location: "Példa utca 1.",
        start_at: "2030-11-11T09:00:00Z",
        remind_at: "2020-01-01T00:00:00Z",
        recipient_phone: lead.phone,
        status: "pending",
        revision: 3,
        events: [],
      };
      const fetchMock = mockApi((url, init) => {
        if (!url.includes("/api/viewing-sms")) return json(snapshot);
        if (init?.method !== "POST") return json({ viewings: [viewing], matches: [] });
        const body = JSON.parse(String(init.body));
        if (body.action === "prepare") {
          return json({ sms: { kind: body.kind, phone: lead.phone, text: "Eredeti SMS." } });
        }
        return json({ status: "ok" });
      });
      renderApp("/ugyfelek/1");
      fireEvent.click(await screen.findByRole("button", { name: button }));
      const dialog = within(
        await screen.findByRole("dialog", {
          name: button === "Emlékeztető" ? "Emlékeztető SMS" : button,
        }),
      );
      const textbox = dialog.getByRole("textbox", { name: "SMS szövege" });
      expect(textbox).not.toHaveAttribute("readonly");
      const edited =
        "Kedves Anna!\n\nTalálkozunk 10:00-kor.\nHelyszín: Példa utca 1.\nÜdvözlettel:\nCity Life";
      fireEvent.change(textbox, { target: { value: edited } });
      const link = dialog.getByRole("link", { name: "SMS megnyitása" }).getAttribute("href") ?? "";
      expect(link.startsWith(`sms:${lead.phone}${separator}body=`)).toBe(true);
      expect(decodeURIComponent(link.split("body=")[1] ?? "")).toBe(edited);
      expect(link).toContain("%0A%0A");
      fireEvent.click(dialog.getByRole("button", { name: "Szöveg másolása" }));
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(edited));
      await screen.findByText("Az SMS szövege a vágólapon.");
      expect(textbox).toHaveValue(edited);
      const actions = fetchMock.mock.calls
        .filter(
          ([url, init]) => String(url).includes("/api/viewing-sms") && init?.method === "POST",
        )
        .map(([, init]) => JSON.parse(String(init?.body)));
      expect(actions).toContainEqual({
        action: "text_copied",
        kind: button === "Emlékeztető" ? "reminder" : "confirmation",
        viewingId: viewing.id,
        revision: viewing.revision,
      });
      expect(actions.some((body) => body.action === "marked_sent")).toBe(false);
    },
  );

  it("az irányítópultot a pillanatképből tölti be", async () => {
    mockApi();
    renderApp();
    expect(await screen.findByRole("heading", { level: 1, name: /^Hello / })).toBeInTheDocument();
    expect(screen.getByText("Aktív ügyfél")).toBeInTheDocument();
    expect(screen.getAllByText("Kovács Anna").length).toBeGreaterThan(0);
  });

  it("az ügyféllistát szűrhetően jeleníti meg", async () => {
    mockApi();
    renderApp("/ugyfelek");
    expect(await screen.findByRole("heading", { level: 1, name: "Ügyfelek" })).toBeInTheDocument();
    expect(screen.getAllByText("+36301234567").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Csak esedékesek/ })).toBeInTheDocument();
    expect(screen.getAllByText("Nyitott érdeklődő").length).toBeGreaterThan(0);
  });

  it("az ügyfélkartont a kapcsolódó adatokkal jeleníti meg", async () => {
    mockApi();
    renderApp("/ugyfelek/1");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Kovács Anna" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Keresési igény")).toBeInTheDocument();
    expect(screen.getByText("Telefonon egyeztettünk a részletekről.")).toBeInTheDocument();
    expect(screen.getByText("1052 Budapest, Példa utca 1.")).toBeInTheDocument();
    const quick = within(screen.getByRole("navigation", { name: "Gyorsműveletek az ügyféllel" }));
    expect(quick.getByRole("link", { name: /Kovács Anna hívása/ })).toHaveAttribute(
      "href",
      "tel:+36301234567",
    );
    for (const name of [/Naptár/, /Megtekintési nyilatkozat/, /Névjegy mentése/])
      expect(quick.getByRole("button", { name })).toBeInTheDocument();
    expect(quick.queryByText(lead.phone)).not.toBeInTheDocument();
    expect(quick.queryByRole("button", { name: /Ügyfél adatai/ })).not.toBeInTheDocument();
    expect(quick.queryByRole("button", { name: /Igény szerkesztése/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Igény szerkesztése" })).toBeInTheDocument();
  });

  it("az utánkövetés + 1 nap gombja a kiválasztott dátumhoz ad egy napot", async () => {
    mockApi();
    renderApp("/ugyfelek/1");
    await screen.findByRole("heading", { level: 1, name: "Kovács Anna" });
    const date = screen.getByLabelText("Dátum");
    expect(screen.queryByRole("button", { name: "Holnap" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ 1 nap" }));
    expect(date).toHaveValue("2026-10-27");
    fireEvent.change(date, { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: "+ 1 nap" }));
    expect(date).toHaveValue("2027-01-01");
  });

  it.each([
    ["hétfőn", "2026-11-09T12:00:00Z", "2026-11-16"],
    ["kedden", "2026-11-10T12:00:00Z", "2026-11-16"],
    ["vasárnap", "2026-11-15T12:00:00Z", "2026-11-16"],
    ["budapesti hétfőn, UTC vasárnap", "2026-11-15T23:30:00Z", "2026-11-23"],
    ["évfordulón", "2026-12-31T12:00:00Z", "2027-01-04"],
  ])("a Jövő hétfő a mai napból számol (%s)", async (_label, now, expected) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    const fetchMock = mockApi();
    renderApp("/ugyfelek/1");
    await screen.findByRole("heading", { level: 1, name: "Kovács Anna" });
    const date = screen.getByLabelText("Dátum");
    fireEvent.change(date, { target: { value: "2099-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Jövő hétfő" }));
    expect(date).toHaveValue(expected);
    expect(screen.getByDisplayValue(lead.nextFollowUpNote)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByText("Az utánkövetés beállítva.");
    const posted = fetchMock.mock.calls
      .filter(([input, init]) => String(input).includes("/api/crm") && init?.method === "POST")
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(posted).toContainEqual({
      action: "set_followup",
      leadId: lead.id,
      nextFollowUpAt: expected,
      nextFollowUpNote: lead.nextFollowUpNote,
    });
  });

  it("a megszólítás a szerkesztőben menthető, a fejlécben csak a címkéje látható", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    let current = { ...snapshot, leads: [{ ...lead }] };
    const fetchMock = mockApi((url, init) => {
      if (url.includes("/api/viewing-sms")) return json({ viewings: [] });
      if (url.includes("/api/crm") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        if (body.action === "update_customer_profile") {
          current = { ...current, leads: [{ ...lead, addressMode: body.addressMode }] };
        }
      }
      return json(current);
    });
    renderApp("/ugyfelek/1");
    await screen.findByRole("heading", { level: 1, name: "Kovács Anna" });
    expect(screen.getByText("Magázás", { selector: "span.chip" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tegezés" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Szerkesztés" }));
    const dialog = within(screen.getByRole("dialog", { name: "Ügyfél alapadatai" }));
    expect(dialog.getByRole("button", { name: "Magázás" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(dialog.getByRole("button", { name: "Tegezés" }));
    expect(screen.getByText("Magázás", { selector: "span.chip" })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Mentés" }));
    await screen.findByText("Az adatok mentve.");
    expect(screen.queryByRole("button", { name: "Tegezés" })).not.toBeInTheDocument();
    expect(screen.getByText("Tegezés", { selector: "span.chip" })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([, init]) =>
          init?.method === "POST" && JSON.parse(String(init.body)).addressMode === "informal",
      ),
    ).toBe(true);
  });

  it("új vevőnél megadható a tegezés", async () => {
    const fetchMock = mockApi((url, init) =>
      url.includes("/api/crm") && init?.method === "POST"
        ? json(
            { ...snapshot, created: { leadId: 1, freshPropertyId: null, freshWarning: "" } },
            201,
          )
        : json(snapshot),
    );
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    renderApp("/ugyfelek/uj");
    fireEvent.click(await screen.findByRole("button", { name: /^Vevő/, hidden: true }));
    fireEvent.change(await screen.findByPlaceholderText("Ügyfél neve"), {
      target: { value: "Teszt Elek" },
    });
    expect(screen.getByRole("button", { name: "Magázás", hidden: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Tegezés", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: /Vevő mentése/, hidden: true }));
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true),
    );
    const request = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({
      action: "create_lead",
      addressMode: "informal",
    });
  });

  it("bejelentkezés nélkül a belépőképernyőt mutatja", async () => {
    mockApi(() => json({ error: "Bejelentkezés szükséges." }, 401));
    renderApp();
    expect(
      await screen.findByRole("heading", { level: 2, name: "Üdvözlünk újra!" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Belépés Google-fiókkal/ })).toHaveAttribute(
      "href",
      "/auth/enter",
    );
  });

  it("CRM-hozzáférés nélkül a kilépést ajánlja", async () => {
    mockApi(() => json({ error: "Ehhez a CRM rendszerhez nincs aktív hozzáférésed." }, 403));
    renderApp();
    expect(
      await screen.findByRole("heading", { level: 2, name: "Ehhez a fiókhoz nincs hozzáférés" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Ehhez a CRM rendszerhez nincs aktív hozzáférésed."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Kilépés/ })).toHaveAttribute(
      "href",
      "/cdn-cgi/access/logout",
    );
  });

  it("képernyőképekből kitölti az új ügyfél űrlapját", async () => {
    const extraction = {
      name: "Szabó Péter",
      phone: "+36209876543",
      email: "",
      address: "Debrecen, Fő utca 2.",
      requirements: "Három szobás házat keres kerttel.",
      propertyType: "Ház",
      city: "Debrecen",
      district: "",
      minBudget: "",
      maxBudget: "80",
      minArea: "",
      roomCount: "3",
      confidence: {
        name: "high",
        phone: "high",
        email: "none",
        address: "medium",
        requirements: "high",
        propertyType: "high",
        city: "low",
        district: "none",
        minBudget: "none",
        maxBudget: "high",
        minArea: "none",
        roomCount: "high",
      },
      warnings: ["A település csak a beszélgetésből következik."],
      processedImages: 1,
    };
    const fetchMock = mockApi((url, init) => {
      if (url.includes("/api/customer-screenshot"))
        return init?.method === "POST" ? json(extraction) : json({ configured: true });
      return json(snapshot);
    });
    URL.createObjectURL = vi.fn(() => "blob:sms");
    URL.revokeObjectURL = vi.fn();
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    const { container } = renderApp("/ugyfelek/uj");
    fireEvent.click(await screen.findByRole("button", { name: /^Vevő/, hidden: true }));
    await screen.findByRole("heading", { level: 2, name: "Kitöltés képernyőképekből" });
    const file = new File(["png"], "sms.png", { type: "image/png" });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /Adatok kiolvasása/ }));
    expect(await screen.findByDisplayValue("Szabó Péter")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Debrecen")).toHaveClass("input-uncertain");
    expect(screen.getByText("A település csak a beszélgetésből következik.")).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body)).images[0]).toMatch(/^data:image\/png;base64,/);
  });

  it("az Orient lakásokat listázza, és megerősítés után lefoglal", async () => {
    const unit = {
      id: "u1",
      building: "A",
      code: "A1-01",
      floor: "1",
      status: "available",
      areaSqm: "52,4",
      terraceSqm: "8,0",
      totalSqm: "56,4",
      price: "59 220 000 Ft",
      reservedById: "",
      reservedByName: "",
      reservedByInitials: "",
      reservedAt: "",
      soldById: "",
      soldByName: "",
      soldAt: "",
      updatedAt: "",
      floorPlanUrl: "",
      floorPlanType: "",
    };
    const project = {
      id: "orient",
      name: "Orient Park",
      description: "Egységár: 1 050 000 Ft/m²",
      active: true,
      sortOrder: 0,
      updatedAt: "",
      counts: { total: 1, available: 1, reserved: 0, sold: 0 },
    };
    const viewer = { id: "anna", name: "Kovács Anna", role: "sales", initials: "KA" };
    const fetchMock = mockApi((url, init) => {
      if (url.includes("/api/projects/orient"))
        return init?.method === "POST"
          ? json({
              viewer,
              project,
              units: [
                {
                  ...unit,
                  status: "reserved",
                  reservedById: "anna",
                  reservedByName: "Kovács Anna",
                },
              ],
            })
          : json({ viewer, project, units: [unit] });
      if (url.endsWith("/api/projects")) return json({ viewer, projects: [project] });
      return json(snapshot);
    });
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    renderApp("/orient");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Orient Park" }),
    ).toBeInTheDocument();
    // Munkatárs nem szerkeszthet: nincs „Új lakás” gomb.
    expect(screen.queryByRole("button", { name: /Új lakás/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Lefoglalom" }));
    expect(screen.getByText("Biztosan lefoglalod a(z) A1-01 lakást?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Igen" }));
    expect(await screen.findByRole("button", { name: "Felszabadítom" })).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(String(post?.[0])).toContain("/api/projects/orient/units/u1/status");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ action: "reserve" });
  });

  it("az üzleti hirdetői keresés a találatokat és a kizárásokat mutatja", async () => {
    const listing = {
      listingId: "35123456",
      title: "Eladó lakás, Debrecen",
      url: "https://ingatlan.com/35123456",
      price: "52,9 M Ft",
      location: "Debrecen, Belváros",
      area: "64 m²",
      rooms: "3",
      page: 1,
      advertiser: "business",
      advertiserName: "Példa Ingatlaniroda",
      searchedAt: "2026-10-28T08:00:00.000Z",
    };
    mockApi((url, init) => {
      if (url.includes("/api/business-advertiser-search"))
        return init?.method === "POST"
          ? json({
              status: "completed",
              search: {
                sourceUrl: "https://ingatlan.com/lista/elado+lakas+debrecen",
                checkedAt: listing.searchedAt,
                totalListings: 40,
                results: [listing],
                uncertain: [],
                stats: {
                  pagesProcessed: 2,
                  cardsReviewed: 40,
                  businessKept: 1,
                  privateExcluded: 12,
                  ownListingsExcluded: 3,
                  uncertainDetailsChecked: 0,
                },
                cached: false,
              },
            })
          : json({ enabled: true });
      return json(snapshot);
    });
    renderApp("/uzleti-hirdetok");
    await screen.findByRole("heading", { level: 1, name: "Üzleti hirdetők keresése" });
    expect(
      await screen.findByRole("link", { name: /Üzleti hirdetők keresése/ }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Debrecen"), { target: { value: "Debrecen" } });
    fireEvent.click(screen.getByRole("button", { name: /Keresés indítása/ }));
    expect(await screen.findByText("Eladó lakás, Debrecen")).toBeInTheDocument();
    expect(screen.getByText("Példa Ingatlaniroda")).toBeInTheDocument();
    expect(screen.getByText(/12 magánhirdetés/)).toBeInTheDocument();
  });

  it("a hiányzó City Life hirdetőket a karton megnyitásakor egyszer frissíti", async () => {
    const match = {
      id: 7,
      leadId: 1,
      sourceCategory: "city_life",
      title: "Belvárosi lakás",
      url: "https://ingatlan.com/34000001",
      price: "",
      basics: "",
      notes: "",
      status: "found",
      outcome: "",
      nextFollowUpAt: "",
      createdById: "anna",
      createdByName: "Kovács Anna",
      createdAt: "2026-10-26 10:00:00",
      updatedAt: "2026-10-26 10:00:00",
      listingOwnerName: "",
      reference: "",
      area: "",
      location: "",
      propertyType: "",
      roomCount: "",
      floor: "",
      condition: "",
    };
    const withOwner = { ...snapshot, matches: [{ ...match, listingOwnerName: "Szilágyi Tünde" }] };
    const fetchMock = mockApi((url, init) => {
      if (url.includes("/api/viewing-sms")) return json({ viewings: [] });
      if (!url.endsWith("/api/crm")) return json({});
      return json(init?.method === "POST" ? withOwner : { ...snapshot, matches: [match] });
    });
    renderApp("/ugyfelek/1");
    expect(await screen.findByText("Szilágyi Tünde")).toBeInTheDocument();
    expect(screen.getByText("Hirdetés referense")).toBeInTheDocument();
    const posts = fetchMock.mock.calls.filter(
      ([input, init]) => String(input).endsWith("/api/crm") && init?.method === "POST",
    );
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0]?.[1]?.body))).toEqual({
      action: "refresh_match_owners",
      leadId: 1,
    });
  });

  it("óraátállításkor kétszer előforduló időponthoz az előfordulást is kéri és küldi", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    const fetchMock = mockApi((url, init) => {
      if (url.includes("/api/viewing-sms")) {
        if (init?.method === "POST") return json({ viewing: {} });
        return json({ viewings: [] });
      }
      return json(snapshot);
    });
    renderApp("/ugyfelek/1");
    fireEvent.click(await screen.findByRole("button", { name: /Új megtekintés/ }));
    const start = screen.getByLabelText(/^Időpont \*/) as HTMLInputElement;
    fireEvent.change(screen.getByPlaceholderText("Utca, házszám, megközelítés"), {
      target: { value: "Fő utca 1." },
    });

    // 2026-10-25 02:30 kétszer van meg Budapesten: a választó nélkül nem lehet menteni.
    fireEvent.change(start, { target: { value: "2026-10-25T02:30" } });
    expect(
      screen.getByText(/kétszer fordul elő: válaszd ki, melyikre gondolsz/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rögzítés" }));
    const posted = () =>
      fetchMock.mock.calls.filter(
        ([input, init]) => String(input).includes("/api/viewing-sms") && init?.method === "POST",
      );
    expect(posted()).toHaveLength(0);

    // A téli (második) előfordulás kiválasztása után elindul a mentés, és az előfordulás is megy.
    fireEvent.change(screen.getByLabelText(/Óraátállításkor ismétlődő időpont/), {
      target: { value: "later" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Rögzítés" }));
    await vi.waitFor(() => expect(posted()).toHaveLength(1));
    const body = JSON.parse(String(posted()[0]?.[1]?.body));
    expect(body).toMatchObject({ localStart: "2026-10-25T02:30", occurrence: "later" });
  });

  it("a párosítás Foglaló okirat gombja az ügyfél és az ingatlan adataival tölti elő az okiratot", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    const match = {
      id: 7,
      leadId: 1,
      sourceCategory: "city_life",
      title: "Belvárosi lakás",
      url: "https://ingatlan.com/34000001",
      price: "49,9 M Ft",
      basics: "",
      notes: "",
      status: "found",
      outcome: "",
      nextFollowUpAt: "",
      createdById: "anna",
      createdByName: "Kovács Anna",
      createdAt: "2026-10-26 10:00:00",
      updatedAt: "2026-10-26 10:00:00",
      listingOwnerName: "Szilágyi Tünde",
      reference: "",
      area: "62 m²",
      location: "Debrecen, Bem tér 3.",
      propertyType: "",
      roomCount: "",
      floor: "",
      condition: "",
    };
    mockApi((url) => {
      if (url.includes("/api/viewing-sms")) return json({ viewings: [] });
      if (url.includes("/api/viewing-statements")) return json({ statements: [] });
      if (url.includes("/api/commitment-documents")) return json({ documents: [] });
      return json({
        ...snapshot,
        leads: snapshot.leads.map((item) => ({ ...item, address: "4025 Debrecen, Fő u. 1." })),
        matches: [match],
      });
    });
    renderApp("/ugyfelek/1");
    expect(
      await screen.findByRole("heading", { name: "Nyilatkozatok és okiratok" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Még nincs dokumentum")).toBeInTheDocument();

    // A párosítás saját „Foglaló okirat” gombja (nem a szakasz fejlécében lévő) indítja az előtöltést.
    const matchCard = document.querySelector(".lead-match") as HTMLElement;
    fireEvent.click(within(matchCard).getByRole("button", { name: /Foglaló okirat/ }));
    // 1. lépés: az Átvevő az ügyfél neve és lakcíme.
    expect(await screen.findByDisplayValue("Kovács Anna")).toBeInTheDocument();
    expect(screen.getByDisplayValue("4025 Debrecen, Fő u. 1.")).toBeInTheDocument();
    // 5. lépés: a vételár a párosításból, betűvel is.
    for (let step = 0; step < 4; step += 1)
      fireEvent.click(screen.getByRole("button", { name: /Tovább/ }));
    expect(await screen.findByDisplayValue("49900000")).toBeInTheDocument();
    expect(screen.getByDisplayValue("negyvenkilencmillió-kilencszázezer")).toBeInTheDocument();
  });

  it("az eladó ügyfél kartonján vevői szerepkör adható hozzá", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    const seller = {
      roles: { seller: true, buyer: false, buyingReady: false },
      properties: [{ id: 12, title: "Családi ház, Józsa" }],
    };
    const fetchMock = mockApi((url, init) => {
      if (url.includes("/api/fresh-meat"))
        return json(
          init?.method === "POST"
            ? { ...seller, roles: { seller: true, buyer: true, buyingReady: false } }
            : seller,
        );
      if (url.includes("/api/viewing-sms")) return json({ viewings: [] });
      if (!url.endsWith("/api/crm")) return json({});
      return json(snapshot);
    });
    renderApp("/ugyfelek/1");
    expect(await screen.findByText("ELADÓ")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Családi ház, Józsa/ })).toHaveAttribute(
      "href",
      "/fresh-meat?property=12",
    );
    fireEvent.click(screen.getByRole("button", { name: /Vevői szerepkör hozzáadása/ }));
    fireEvent.click(screen.getByRole("button", { name: "Igen, vevő is" }));
    expect(await screen.findByText("ELADÓ + VEVŐ")).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(
      ([input, init]) => String(input).includes("/api/fresh-meat") && init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      action: "add_buyer",
      leadId: 1,
      confirm: true,
    });
  });

  it("a saját ügyfél névnapbeállítása menthető", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    const customer = {
      id: 1,
      name: "Kovács Anna",
      phone: "+36301234567",
      recipient: "+36301234567",
      firstName: "Anna",
      greetingName: "Anna",
      officialName: "Anna",
      monthDay: "07-26",
      dates: ["07-26"],
      automatic: true,
      manualOverride: false,
      reviewRequired: false,
      reviewCandidates: [],
      reviewReason: "",
      enabled: true,
      sentAt: "",
      text: "Kedves Anna!",
    };
    const result = {
      day: "2026-10-28",
      todayNames: ["Simon", "Judit"],
      pending: 0,
      entries: [],
      reviewEntries: [],
    };
    const fetchMock = mockApi((url, init) => {
      if (url.includes("/api/namedays"))
        return json(url.includes("settings=1") ? { ...result, customers: [customer] } : result);
      if (url.endsWith("/api/crm") && init?.method !== "POST") return json(snapshot);
      return json({ viewings: [], templates: [], settings: {} });
    });
    renderApp("/naptar");
    fireEvent.click(await screen.findByRole("button", { name: "Névnapok" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Saját ügyfelek névnapbeállításai/ }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /Beállítás/ }));
    fireEvent.change(screen.getByPlaceholderText("Például 06-24"), { target: { value: "12-24" } });
    fireEvent.click(screen.getByRole("button", { name: "Beállítások mentése" }));
    await screen.findByText("A névnapbeállítás mentve.");
    const post = fetchMock.mock.calls.find(
      ([input, init]) => String(input).includes("/api/namedays") && init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      action: "preferences",
      leadId: 1,
      enabled: true,
      firstName: "",
      monthDay: "12-24",
    });
  });

  describe("adminisztráció", () => {
    const adminSnapshot = {
      ...snapshot,
      viewer: { ...snapshot.viewer, id: "boss", name: "Vezető Admin", role: "admin" as const },
      team: [
        { id: "boss", name: "Vezető Admin", role: "admin" as const, avatarUrl: "" },
        { id: "anna", name: "Kovács Anna", role: "sales" as const, avatarUrl: "" },
      ],
    };
    const users = {
      currentUserId: "boss",
      invitationPath: "/",
      users: [
        {
          id: "boss",
          name: "Vezető Admin",
          email: "boss@example.test",
          role: "admin",
          active: true,
          canViewAll: true,
          canReassign: true,
          officialPhone: "+36301110000",
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
        },
        {
          id: "anna",
          name: "Kovács Anna",
          email: "anna@example.test",
          role: "sales",
          active: true,
          canViewAll: false,
          canReassign: false,
          officialPhone: "",
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
        },
      ],
    };
    const setting = (key: string, value: string) => ({
      key,
      label: key,
      value,
      source: "default",
      defaultValue: value,
      updatedAt: "",
      updatedByName: "",
    });
    const settings = {
      features: ["viewing_sms_reminders", "fresh_meat", "business_advertiser_search"],
      settings: [
        setting("CRM_FEATURE_FLAGS", "{}"),
        setting(
          "CRM_AUDIT_CONFIG",
          '{"enabled":true,"usage":true,"logins":true,"actions":true,"idleSeconds":180}',
        ),
        setting("CRM_EMAIL_ALIASES", "{}"),
        setting("CRM_MORNING_DIGEST", "false"),
        setting("CRM_PUSH_ENABLED", "true"),
        setting("CRM_BOSS_ID", "boss"),
      ],
    };
    const posts = (fetchMock: ReturnType<typeof mockApi>, path: string) =>
      fetchMock.mock.calls
        .filter(([input, init]) => String(input).includes(path) && init?.method === "POST")
        .map(([, init]) => JSON.parse(String(init?.body)));
    const adminApi = () =>
      mockApi((url, init) => {
        if (url.includes("/api/admin/users"))
          return json(users, init?.method === "POST" ? 200 : 200);
        if (url.includes("/api/admin/settings"))
          return json(init?.method === "POST" ? settings : settings);
        if (url.includes("/api/admin/events"))
          return json({
            events: [
              {
                id: 3,
                actorId: "boss",
                actorName: "Vezető Admin",
                action: "user_update",
                targetType: "user",
                targetId: "anna",
                summary: "Kovács Anna adatai módosítva (officialPhone)",
                details: { officialPhone: { before: "", after: "+36301234567" } },
                createdAt: "2026-10-28T09:00:00.000Z",
              },
            ],
            nextBefore: null,
          });
        if (url.endsWith("/api/crm")) return json(adminSnapshot);
        return json({});
      });

    it("csak adminnak jelenik meg", async () => {
      mockApi();
      renderApp("/admin");
      expect(await screen.findByText("Nincs jogosultságod")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Adminisztráció/ })).not.toBeInTheDocument();
    });

    it("munkatárs szerkesztése: feladói e-mail, telefonszám és jogok", async () => {
      const fetchMock = adminApi();
      renderApp("/admin");
      expect(await screen.findByRole("link", { name: /Adminisztráció/ })).toBeInTheDocument();
      const editButtons = await screen.findAllByRole("button", { name: /Szerkesztés/ });
      fireEvent.click(editButtons[1] as HTMLElement);
      fireEvent.change(screen.getByLabelText(/^Céges feladói e-mail/), {
        target: { value: "anna@city-life.hu" },
      });
      fireEvent.change(screen.getByPlaceholderText("+36 30 123 4567"), {
        target: { value: "+36301234567" },
      });
      fireEvent.click(screen.getByLabelText(/Minden ügyfelet lát/));
      fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
      await screen.findByText("A munkatárs adatai mentve.");
      expect(posts(fetchMock, "/api/admin/users")[0]).toMatchObject({
        action: "update_user",
        userId: "anna",
        officialPhone: "+36301234567",
        senderEmail: "anna@city-life.hu",
        canViewAll: true,
        canReassign: false,
      });
    });

    it("inaktiválás megerősítés után", async () => {
      const fetchMock = adminApi();
      renderApp("/admin");
      const rowButtons = await screen.findAllByRole("button", { name: /Inaktiválás/ });
      fireEvent.click(
        rowButtons.find((button) => !(button as HTMLButtonElement).disabled) as HTMLElement,
      );
      expect(screen.getByText(/inaktiválása után nem tud belépni/)).toBeInTheDocument();
      expect(posts(fetchMock, "/api/admin/users")).toHaveLength(0);
      const dialogButtons = screen.getAllByRole("button", { name: "Inaktiválás" });
      fireEvent.click(dialogButtons[dialogButtons.length - 1] as HTMLElement);
      await screen.findByText("Kovács Anna hozzáférése inaktiválva.");
      expect(posts(fetchMock, "/api/admin/users")[0]).toEqual({
        action: "toggle_user",
        userId: "anna",
      });
    });

    it("funkció bekapcsolása egy munkatársnak", async () => {
      const fetchMock = adminApi();
      renderApp("/admin?tab=features");
      fireEvent.click(await screen.findByLabelText("Üzleti hirdetők keresése bekapcsolása"));
      const cards = document.querySelectorAll(".feature-card");
      const business = cards[2] as HTMLElement;
      const anna = [...business.querySelectorAll("label")].find((label) =>
        label.textContent?.includes("Kovács Anna"),
      );
      fireEvent.click(anna?.querySelector("input") as HTMLElement);
      fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
      await screen.findByText("A funkciókapcsolók mentve.");
      expect(posts(fetchMock, "/api/admin/settings")[0]).toEqual({
        key: "CRM_FEATURE_FLAGS",
        value: { business_advertiser_search: { enabled: true, userIds: ["anna"] } },
      });
    });

    it("rendszerbeállítás: a reggeli lista bekapcsolása", async () => {
      const fetchMock = adminApi();
      renderApp("/admin?tab=system");
      fireEvent.click(await screen.findByLabelText("Reggeli lista küldése"));
      const card = screen.getByRole("heading", { name: "Reggeli feladatlista" }).closest("section");
      fireEvent.click(
        [...(card?.querySelectorAll("button") ?? [])].find(
          (b) => b.textContent === "Mentés",
        ) as HTMLElement,
      );
      await screen.findByText("A reggeli lista beállítása mentve.");
      expect(posts(fetchMock, "/api/admin/settings")[0]).toEqual({
        key: "CRM_MORNING_DIGEST",
        value: true,
      });
    });

    it("a beállítás-naplóban csak a megváltozott útvonalak látszanak", async () => {
      mockApi((url) => {
        if (url.includes("/api/admin/events"))
          return json({
            events: [
              {
                id: 4,
                actorId: "boss",
                actorName: "Vezető Admin",
                action: "setting_update",
                targetType: "setting",
                targetId: "CRM_FEATURE_FLAGS",
                summary: "Funkciókapcsolók: módosítva",
                details: {
                  before: '{"fresh_meat":{"enabled":true,"userIds":["boss"]}}',
                  after: '{"fresh_meat":{"enabled":false,"userIds":["boss"]}}',
                },
                createdAt: "2026-10-28T09:00:00.000Z",
              },
            ],
            nextBefore: null,
          });
        if (url.endsWith("/api/crm")) return json(adminSnapshot);
        return json({});
      });
      renderApp("/admin?tab=log");
      fireEvent.click(await screen.findByRole("button", { name: /Funkciókapcsolók: módosítva/ }));
      expect(screen.getByText("fresh_meat.enabled")).toBeInTheDocument();
      expect(screen.queryByText("fresh_meat.userIds")).not.toBeInTheDocument();
    });

    it("a napló a változás részleteit mutatja", async () => {
      adminApi();
      renderApp("/admin?tab=log");
      fireEvent.click(await screen.findByRole("button", { name: /Kovács Anna adatai módosítva/ }));
      expect(screen.getByText("Hivatalos telefon")).toBeInTheDocument();
      expect(screen.getByText("+36301234567")).toBeInTheDocument();
    });
  });

  it("az irányítópult Naptár gombja a gyors naptárbejegyzés ablakot nyitja", async () => {
    mockApi();
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    renderApp("/");
    fireEvent.click(await screen.findByRole("button", { name: /Naptár/ }));
    expect(
      await screen.findByPlaceholderText("Név, téma vagy esemény szövege"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Névnapok/ })).toHaveAttribute(
      "href",
      "/naptar?tab=namedays",
    );
  });

  it("az irányítópult, ha ma nincs teendő, a legközelebbi nap teendőit mutatja előnézetben", async () => {
    mockApi(() =>
      json({
        ...snapshot,
        leads: [{ ...lead, nextFollowUpAt: "2999-01-01", nextFollowUpNote: "Visszahívás" }],
        notes: [],
      }),
    );
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Következő teendők" })).toBeInTheDocument();
    expect(screen.getAllByText("Visszahívás").length).toBeGreaterThan(0);
    expect(screen.queryByText("Mai teendők")).not.toBeInTheDocument();
  });

  it("a vezető az irányítópulton alapból csak a saját ügyfeleit látja, a Teljes iroda gombbal mindenkiét", async () => {
    const other = { ...lead, id: 2, name: "Nagy Péter", ownerId: "boss", ownerName: "Vezető" };
    const mine = { ...lead, id: 3, name: "Saját Sára", ownerId: "anna", ownerName: "Kovács Anna" };
    mockApi(() =>
      json({
        ...snapshot,
        viewer: { ...snapshot.viewer, role: "admin", canViewAll: true, canReassign: true },
        team: [
          { id: "anna", name: "Kovács Anna", role: "admin", avatarUrl: "" },
          { id: "boss", name: "Vezető", role: "admin", avatarUrl: "" },
        ],
        leads: [mine, other],
        notes: [],
      }),
    );
    renderApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: /^Hello / })).toBeInTheDocument();
    // Alapból a saját ügyfél: a másik kolléga ügyfele a „Legutóbb frissült ügyfelek” között sincs.
    expect(screen.getAllByText("Saját Sára").length).toBeGreaterThan(0);
    expect(screen.queryByText("Nagy Péter")).not.toBeInTheDocument();
    expect(screen.getByText(/Összesen 1 ügyfél a saját nézetben/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Teljes iroda" }));
    expect((await screen.findAllByText("Nagy Péter")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Összesen 2 ügyfél a teljes irodában/)).toBeInTheDocument();
    // A hatókör a modulban él: a következő tesztek ne a Teljes iroda nézetből induljanak.
    fireEvent.click(screen.getByRole("button", { name: "Saját nézet" }));
  });

  it("az új ügyfél ablak bezárása előtt rákérdez, ha van nem mentett adat", async () => {
    mockApi();
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    renderApp("/ugyfelek/uj");
    fireEvent.click(await screen.findByRole("button", { name: /^Vevő/, hidden: true }));
    expect(await screen.findByPlaceholderText("Ügyfél neve", { exact: true })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Ügyfél neve"), {
      target: { value: "Teszt Elek" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Mégsem", hidden: true }));
    expect(
      await screen.findByText("Nem mentett módosításaid vannak. Biztosan bezárod?"),
    ).toBeInTheDocument();
    // A Maradok megtartja az űrlapot.
    fireEvent.click(screen.getByRole("button", { name: "Maradok", hidden: true }));
    expect(screen.getByPlaceholderText("Ügyfél neve")).toHaveValue("Teszt Elek");
    // A „Bezárás mentés nélkül” az ügyféllistára lép.
    fireEvent.click(screen.getByRole("button", { name: "Mégsem", hidden: true }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Bezárás mentés nélkül", hidden: true }),
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Ügyfelek" })).toBeInTheDocument();
  });

  it("új ügyfélnél először vevő vagy eladó; eladónál ingatlanadat és Fresh Meat kérdés", async () => {
    const fetchMock = mockApi((url, init) =>
      url.includes("/api/crm") && init?.method === "POST"
        ? json(
            { ...snapshot, created: { leadId: 1, freshPropertyId: null, freshWarning: "" } },
            201,
          )
        : json(snapshot),
    );
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    renderApp("/ugyfelek/uj");
    // Az első lépésben még nincs űrlap, csak a két választás.
    await screen.findByRole("button", { name: /^Eladó/, hidden: true });
    expect(screen.queryByPlaceholderText("Ügyfél neve")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Eladó/, hidden: true }));
    fireEvent.change(await screen.findByPlaceholderText("Eladó neve"), {
      target: { value: "Eladó Erzsébet" },
    });
    expect(screen.queryByText("Vevői keresési igény")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tegezés", hidden: true }));
    fireEvent.change(screen.getByRole("combobox", { name: "Ingatlantípus *", hidden: true }), {
      target: { value: "Lakás" },
    });
    // A Fresh Meat kérdés megválaszolása kötelező.
    fireEvent.click(screen.getByRole("button", { name: /Eladó mentése/, hidden: true }));
    expect(await screen.findByText("Válaszolj a kérdésre: van Fresh Meat-je?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Igen, van/, hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: /Eladó mentése/, hidden: true }));
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true),
    );
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    const body = JSON.parse(String(post?.[1]?.body));
    expect(body).toMatchObject({
      action: "create_lead",
      role: "seller",
      addressMode: "informal",
      name: "Eladó Erzsébet",
      seller: { propertyType: "Lakás", city: "Debrecen", freshMeat: true },
    });
  });
});

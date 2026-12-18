import type { OfficeBooking, WorkItem } from "@crm/domain";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarBoard } from "./CalendarBoard";

const workState = vi.hoisted(() => ({
  tasks: [] as WorkItem[],
  events: [] as WorkItem[],
  mutate: vi.fn(),
}));
const officeState = vi.hoisted(() => ({ bookings: null as OfficeBooking[] | null }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
  officeState.bookings = null;
  workState.tasks = [];
  workState.events = [];
  workState.mutate.mockReset();
});

vi.mock("../api/partners", () => ({
  usePersonalWork: () => ({ data: workState }),
  usePartnerAction: () => ({ mutate: workState.mutate }),
}));
vi.mock("../api/modules", () => ({
  useViewingAction: () => ({ mutate: vi.fn() }),
  useViewingRange: () => ({ data: { viewings: [] } }),
}));
const sample: OfficeBooking = {
  id: "morning",
  organizerId: "a",
  room: "sofa",
  kind: "own",
  localStart: "2030-01-07T09:00",
  localEnd: "2030-01-07T10:00",
  startAt: "2030-01-07T08:00:00Z",
  endAt: "2030-01-07T09:00:00Z",
  topic: "Reggeli demó",
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  participants: [{ id: "a", name: "Szilágyi Tünde", response: "accepted" }],
  proposals: [],
  state: "confirmed",
  revision: 1,
  createdAt: "",
  updatedAt: "",
};
vi.mock("../api/office-bookings", () => ({
  useOfficeBookings: () => ({
    data: {
      bookings: officeState.bookings ?? [
        sample,
        {
          ...sample,
          id: "early",
          topic: "Korai demó",
          localStart: "2030-01-07T07:00",
          localEnd: "2030-01-07T08:00",
        },
        {
          ...sample,
          id: "overlap",
          topic: "Átnyúló demó",
          localStart: "2030-01-07T17:30",
          localEnd: "2030-01-07T19:00",
        },
        {
          ...sample,
          id: "saturday",
          topic: "Szombati demó",
          localStart: "2030-01-12T09:00",
          localEnd: "2030-01-12T10:00",
        },
      ],
    },
  }),
}));
function show(view = "week", officeMode = true, onOfficeCreate = vi.fn(), date = "2030-01-07") {
  return render(
    <MemoryRouter initialEntries={[`/?view=${view}&date=${date}`]}>
      <CalendarBoard leads={[]} officeMode={officeMode} onOfficeCreate={onOfficeCreate} />
    </MemoryRouter>,
  );
}
describe("irodafoglaló heti idősáv", () => {
  it.each(["week", "day", "month", "agenda"])(
    "a közös heti meeting személyes nézetben is megjelenik és a megfelelő időpontot mutatja: %s",
    (view) => {
      officeState.bookings = [];
      show(view, false, vi.fn(), "2030-01-08");
      const meeting = screen.getAllByText(/City-Life heti meeting/)[0]!;
      expect(meeting.closest("button")).toHaveTextContent("10:00");
      fireEvent.click(meeting);
      expect(screen.getByRole("dialog", { name: "City-Life heti meeting" })).toHaveTextContent(
        "10:00–12:00",
      );
      expect(screen.queryByRole("button", { name: "Esemény törlése" })).not.toBeInTheDocument();
    },
  );
  const swipe = (element: Element, fromX: number, toX: number, fromY = 200, toY = 205) => {
    fireEvent.touchStart(element, { touches: [{ clientX: fromX, clientY: fromY }] });
    fireEvent.touchMove(element, { touches: [{ clientX: toX, clientY: toY }] });
    fireEvent.touchEnd(element, { touches: [], changedTouches: [{ clientX: toX, clientY: toY }] });
  };
  it.each([
    ["week", true],
    ["day", true],
    ["month", true],
    ["week", false],
  ] as const)("oldalra húzva előre és vissza lapoz: %s, iroda: %s", (view, officeMode) => {
    const { container } = show(view, officeMode);
    const calendar = screen.getByRole("region", { name: "Naptár" });
    const original = container.querySelector(".cal-title")!.textContent;
    swipe(calendar, 320, 120);
    expect(container.querySelector(".cal-title")!.textContent).not.toBe(original);
    swipe(calendar, 120, 320);
    expect(container.querySelector(".cal-title")!.textContent).toBe(original);
  });
  it.each([true, false])(
    "függőleges görgetés, rövid és többujjas mozdulat nem lapoz, iroda: %s",
    (officeMode) => {
      const { container } = show("week", officeMode);
      const calendar = screen.getByRole("region", { name: "Naptár" });
      const original = container.querySelector(".cal-title")!.textContent;
      swipe(calendar, 200, 205, 100, 320);
      swipe(calendar, 200, 220);
      fireEvent.touchStart(calendar, {
        touches: [
          { clientX: 320, clientY: 200 },
          { clientX: 350, clientY: 200 },
        ],
      });
      fireEvent.touchEnd(calendar, {
        touches: [],
        changedTouches: [{ clientX: 120, clientY: 200 }],
      });
      expect(container.querySelector(".cal-title")!.textContent).toBe(original);
    },
  );
  it.each([true, false])(
    "a húzás utáni kattintás nem indít létrehozást, iroda: %s",
    (officeMode) => {
      const create = vi.fn();
      const { container } = show("week", officeMode, create);
      swipe(screen.getByRole("region", { name: "Naptár" }), 320, 120);
      fireEvent.click(container.querySelector(".cal-day-col")!, { clientY: 60 });
      expect(create).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    },
  );
  it("az átnyúló esemény végéig hosszabbít, a reggeli esemény helyzete változatlan", () => {
    const { container } = show();
    expect(screen.getByText("8:00")).toBeInTheDocument();
    expect(screen.getByText("18:00")).toBeInTheDocument();
    expect(screen.queryByText("7:00")).not.toBeInTheDocument();
    expect(screen.getByText("19:00")).toBeInTheDocument();
    expect(screen.queryByText("20:00")).not.toBeInTheDocument();
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "528px" });
    expect(screen.getByText(/Reggeli demó/).closest("button")).toHaveStyle({ top: "48px" });
    expect(screen.queryByText(/Korai demó/)).not.toBeInTheDocument();
    expect(screen.getByText(/Átnyúló demó/).closest("button")).toHaveStyle({
      top: "456px",
      height: "70px",
    });
  });
  it("az üres idősávra kattintás a 8 órás kezdőeltolást figyelembe veszi", () => {
    const create = vi.fn();
    const { container } = show("week", true, create);
    fireEvent.click(container.querySelector(".cal-day-col")!, { clientY: 60 });
    expect(create).toHaveBeenCalledWith("2030-01-07T09:00");
    fireEvent.click(container.querySelector(".cal-day-col")!, { clientY: 0 });
    expect(create).toHaveBeenLastCalledWith("2030-01-07T08:00");
  });
  it("a napi nézetben a teljes nap és a korábbi foglalás is elérhető", () => {
    show("day");
    expect(screen.getByText("7:00")).toBeInTheDocument();
    expect(screen.getByText("23:00")).toBeInTheDocument();
    expect(screen.getByText(/Korai demó/)).toBeInTheDocument();
  });
  it("a személyes CRM-naptár hete is öt hétköznapot mutat kapcsolható hétvégével", () => {
    const { container } = show("week", false);
    expect(screen.getByText("8:00")).toBeInTheDocument();
    expect(screen.queryByText("7:00")).not.toBeInTheDocument();
    expect(screen.queryByText("23:00")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".cal-col-head")).toHaveLength(5);
    expect(screen.getByRole("checkbox", { name: /Hétvége is/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    expect(container.querySelectorAll(".cal-col-head")).toHaveLength(7);
    expect(screen.getByText(/Szombati demó/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    expect(container.querySelectorAll(".cal-col-head")).toHaveLength(5);
    expect(screen.queryByText(/Szombati demó/)).not.toBeInTheDocument();
  });
  it("alapból csak az öt hétköznap látszik", () => {
    const { container } = show();
    expect(container.querySelectorAll(".cal-col-head")).toHaveLength(5);
    expect(screen.getByRole("checkbox", { name: /Hétvége is/ })).not.toBeChecked();
    expect(screen.queryByText(/Szombati demó/)).not.toBeInTheDocument();
    expect(screen.getByTitle("Hétvégi foglalások száma")).toHaveTextContent("1");
  });
  it("a hétvége bekapcsolható, szombaton is indítható foglalás", () => {
    const create = vi.fn();
    const { container } = show("week", true, create);
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    expect(container.querySelectorAll(".cal-col-head")).toHaveLength(7);
    expect(screen.getByText(/Szombati demó/)).toBeInTheDocument();
    fireEvent.click(container.querySelectorAll(".cal-day-col")[5]!, { clientY: 60 });
    expect(create).toHaveBeenCalledWith("2030-01-12T09:00");
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    expect(container.querySelectorAll(".cal-col-head")).toHaveLength(5);
  });
  it("a havi nézet a hétvégéket és a hétvégi foglalásokat is mutatja", () => {
    const { container } = show("month");
    expect(container.querySelectorAll(".cal-month-head")).toHaveLength(7);
    expect(screen.getByText(/Szombati demó/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Hétvége is/ })).not.toBeInTheDocument();
  });
  it.each([
    ["üres", true],
    ["munkaidős", true],
    ["üres", false],
    ["munkaidős", false],
  ] as const)("a %s hét megtartja a 08:00–18:00 alapnézetet, iroda: %s", (kind, officeMode) => {
    officeState.bookings = kind === "üres" ? [] : [sample];
    const { container } = show("week", officeMode);
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
    expect(screen.queryByText("19:00")).not.toBeInTheDocument();
  });
  it("mentett havi nézet mellett is az öt hétköznapos 08–18-as hét az irodai alapnézet", () => {
    officeState.bookings = [sample];
    localStorage.setItem("crm.calendarView", "month");
    try {
      const { container } = render(
        <MemoryRouter initialEntries={["/?date=2030-01-07"]}>
          <CalendarBoard leads={[]} officeMode />
        </MemoryRouter>,
      );
      expect(screen.getByRole("button", { name: "Hét" })).toHaveAttribute("aria-pressed", "true");
      expect(
        Array.from(container.querySelectorAll(".cal-col-head span"), (el) => el.textContent),
      ).toEqual(["H", "K", "Sze", "Cs", "P"]);
      expect(screen.getByRole("checkbox", { name: /Hétvége is/ })).not.toBeChecked();
      expect(screen.getByText("8:00")).toBeInTheDocument();
      expect(screen.getByText("18:00")).toBeInTheDocument();
      expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
    } finally {
      localStorage.removeItem("crm.calendarView");
    }
  });
  it.each([
    ["gomb", true],
    ["suhintás", true],
    ["gomb", false],
    ["suhintás", false],
  ] as const)(
    "csak az esti foglalás hetét hosszabbítja, és lapozáskor újraszámol: %s, iroda: %s",
    (navigation, officeMode) => {
      // Mindkét hét adatai megmaradnak, így a teszt nem a mock szűrésére támaszkodik.
      officeState.bookings = [
        sample,
        {
          ...sample,
          id: "next-week-evening",
          topic: "Következő heti esti meeting",
          localStart: "2030-01-14T18:00",
          localEnd: "2030-01-14T21:15",
          startAt: "2030-01-14T17:00:00Z",
          endAt: "2030-01-14T20:15:00Z",
        },
      ];
      const { container } = show("week", officeMode);
      const calendar = screen.getByRole("region", { name: "Naptár" });
      const move = (direction: 1 | -1) => {
        if (navigation === "suhintás")
          swipe(calendar, direction === 1 ? 320 : 120, direction === 1 ? 120 : 320);
        else
          fireEvent.click(
            screen.getByRole("button", {
              name: direction === 1 ? "Következő időszak" : "Előző időszak",
            }),
          );
      };
      const expectDefault = () => {
        expect(container.querySelectorAll(".cal-col-head")).toHaveLength(5);
        expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
        expect(screen.queryByText("19:00")).not.toBeInTheDocument();
        expect(screen.queryByText(/Következő heti esti meeting/)).not.toBeInTheDocument();
      };
      expectDefault();
      move(1);
      expect(screen.getByRole("heading", { name: "2030. jan. 14. – 20." })).toBeInTheDocument();
      expect(container.querySelectorAll(".cal-col-head")).toHaveLength(5);
      expect(container.querySelector(".cal-body")).toHaveStyle({ height: "672px" });
      expect(screen.getByText(/Következő heti esti meeting/).closest("button")).toHaveStyle({
        top: "480px",
        height: "154px",
      });
      expect(screen.getByText("22:00")).toBeInTheDocument();
      move(1);
      expectDefault();
      move(-1);
      expect(container.querySelector(".cal-body")).toHaveStyle({ height: "672px" });
      move(-1);
      expectDefault();
    },
  );
  it.each([
    ["18:00", "21:00", 21],
    ["18:30", "21:15", 22],
    ["23:00", "23:59", 24],
  ] as const)("a %s–%s esti foglalás teljes hosszában megjelenik", (start, end, endHour) => {
    officeState.bookings = [
      {
        ...sample,
        topic: "Esti meeting",
        localStart: `2030-01-07T${start}`,
        localEnd: `2030-01-07T${end}`,
      },
    ];
    const { container } = show();
    const event = screen.getByText(/Esti meeting/).closest("button");
    expect(event).toHaveTextContent(`${start}–${end}`);
    const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    const endMinute = Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
    expect(Number.parseFloat(event?.style.top ?? "")).toBeCloseTo((startMinute - 480) * 0.8);
    expect(Number.parseFloat(event?.style.height ?? "")).toBeCloseTo(
      (endMinute - startMinute) * 0.8 - 2,
    );
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: `${(endHour - 8) * 48}px` });
  });
  it("a november 21-i 18–21 órás szombati meeting a hétvége bekapcsolásával látszik", () => {
    officeState.bookings = [
      {
        ...sample,
        id: "nov21",
        topic: "Szombat esti meeting",
        localStart: "2026-11-21T18:00",
        localEnd: "2026-11-21T21:00",
        startAt: "2026-11-21T17:00:00Z",
        endAt: "2026-11-21T20:00:00Z",
      },
    ];
    const create = vi.fn();
    const { container } = show("week", true, create, "2026-11-16");
    expect(screen.getByTitle("Hétvégi foglalások száma")).toHaveTextContent("1");
    expect(screen.queryByText(/Szombat esti meeting/)).not.toBeInTheDocument();
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    const event = screen.getByText(/Szombat esti meeting/).closest("button");
    expect(event).toHaveTextContent("18:00–21:00");
    expect(event).toHaveStyle({ top: "480px", height: "142px" });
    expect(event?.closest(".cal-day-col")).toBe(container.querySelectorAll(".cal-day-col")[5]);
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "624px" });
    fireEvent.click(container.querySelectorAll(".cal-day-col")[5]!, { clientY: 540 });
    expect(create).toHaveBeenCalledWith("2026-11-21T19:00");
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
  });
  it("a lemondott esti foglalás csak a kapcsoló bekapcsolásával hosszabbítja a hetet", () => {
    officeState.bookings = [
      {
        ...sample,
        state: "cancelled",
        topic: "Lemondott esti meeting",
        localStart: "2030-01-07T19:00",
        localEnd: "2030-01-07T22:00",
      },
    ];
    const { container } = show();
    expect(screen.queryByText(/Lemondott esti meeting/)).not.toBeInTheDocument();
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Lemondottak is" }));
    expect(screen.getByText(/Lemondott esti meeting/)).toBeInTheDocument();
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "672px" });
  });
});

const partnerEvent: WorkItem = {
  id: 99,
  type: "event",
  partnerId: 1,
  partnerName: "Energetikus",
  title: "Szakmai egyeztetés",
  notes: "Saját",
  dueDate: "",
  startAt: "2030-01-07T17:00:00.000Z",
  localStart: "2030-01-07T18:00",
  duration: 60,
  location: "Debrecen",
  eventType: "meeting",
  status: "pending",
  revision: 1,
};
describe("partneres tételek a közös naptárban", () => {
  it("a rejtett szombati partneresemény csak a hétvége bekapcsolásával hosszabbít", () => {
    officeState.bookings = [];
    workState.events = [
      {
        ...partnerEvent,
        localStart: "2030-01-12T18:00",
        startAt: "2030-01-12T17:00:00.000Z",
        duration: 180,
      },
    ];
    const { container } = show("week", false);
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
    expect(container.querySelector(".cal-partner")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "624px" });
    expect(container.querySelector(".cal-event.cal-partner")).toHaveStyle({
      top: "480px",
      height: "142px",
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /Hétvége is/ }));
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
  });
  it("az esti pontos partnerfeladat a saját hetében látható, lapozás után visszaáll az alap", () => {
    officeState.bookings = [];
    workState.tasks = [
      {
        ...partnerEvent,
        type: "task",
        dueDate: "2030-01-07",
        dueTime: "20:37",
        status: "open",
      },
    ];
    const { container } = show("week", false);
    expect(container.querySelectorAll(".cal-task-time.cal-partner")).toHaveLength(1);
    expect(container.querySelector(".cal-task-time")).toHaveTextContent("20:37");
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "672px" });
    fireEvent.click(screen.getByRole("button", { name: "Következő időszak" }));
    expect(container.querySelector(".cal-body")).toHaveStyle({ height: "480px" });
    expect(container.querySelector(".cal-task-time")).toBeNull();
  });
  it.each(["day", "month", "agenda"])("a személyes %s nézetben a hétvége megmarad", (view) => {
    officeState.bookings = [];
    workState.events = [
      {
        ...partnerEvent,
        localStart: "2030-01-12T07:00",
        startAt: "2030-01-12T06:00:00.000Z",
      },
    ];
    const { container } = show(view, false, vi.fn(), "2030-01-12");
    expect(screen.getByText(/Szakmai egyeztetés/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Hétvége is/ })).not.toBeInTheDocument();
    if (view === "day") {
      expect(container.querySelector(".cal-body")).toHaveStyle({ height: "1152px" });
      expect(screen.getByText("7:00")).toBeInTheDocument();
      expect(screen.getByText("23:00")).toBeInTheDocument();
    }
    if (view === "month") expect(container.querySelectorAll(".cal-month-head")).toHaveLength(7);
  });
  it.each(["week", "day", "month", "agenda"])("önálló lila jelölés és kartonlink: %s", (view) => {
    officeState.bookings = [];
    workState.events = [partnerEvent];
    workState.tasks = [
      {
        ...partnerEvent,
        id: 100,
        type: "task",
        title: "Tanúsítvány feladat",
        dueDate: "2030-01-07",
        status: "open",
      },
    ];
    const { container } = show(view, false);
    const chips = container.querySelectorAll(".cal-partner");
    expect(chips.length).toBeGreaterThanOrEqual(2);
    const button = Array.from(chips).find((c) => c.textContent?.includes("Szakmai egyeztetés"))!;
    fireEvent.click(button);
    expect(screen.getByRole("link", { name: "Partnerkarton megnyitása" })).toHaveAttribute(
      "href",
      "/partnerek/1",
    );
  });
  it("éjfélen átnyúló esemény a havi nézetben továbbra is mindkét napon látható", () => {
    officeState.bookings = [];
    workState.events = [
      {
        ...partnerEvent,
        startAt: "2030-01-07T22:30:00Z",
        localStart: "2030-01-07T23:30",
        duration: 120,
      },
    ];
    const { container } = show("month", false);
    expect(container.querySelectorAll(".cal-partner")).toHaveLength(2);
  });
  it("irodafoglaló nézetbe nem kerülnek személyes partneres tételek", () => {
    workState.events = [partnerEvent];
    const { container } = show("week", true);
    expect(container.querySelector(".cal-partner")).toBeNull();
  });
});

describe("óra–perces feladat a naptárban", () => {
  it.each(["week", "day", "month", "agenda"])("megfelelő időpont, duplázás nélkül: %s", (view) => {
    officeState.bookings = [];
    workState.tasks = [
      {
        ...partnerEvent,
        id: 101,
        type: "task",
        title: "Pontos feladat",
        dueDate: "2030-01-07",
        dueTime: "14:37",
        localStart: "2030-01-07T14:37",
        startAt: "2030-01-07T13:37:00.000Z",
        status: "open",
        duration: 0,
      },
    ];
    const { container } = show(view, false);
    const chips = Array.from(container.querySelectorAll(".cal-partner")).filter((c) =>
      c.textContent?.includes("Pontos feladat"),
    );
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveTextContent("14:37");
    expect(container.querySelector(".cal-allday .cal-partner")).toBeNull();
    if (view === "week") expect(chips[0]).toHaveStyle({ top: "317.6px" });
    if (view === "day") expect(chips[0]).toHaveStyle({ top: "701.6px" });
    fireEvent.click(chips[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Szerkesztés" }));
    expect(screen.getByLabelText("Időpont (óra–perc, Budapest)")).toHaveValue("14:37");
  });
});

describe("ügyfélkartonról mentett naptári esemény", () => {
  it("a saját esemény csak megerősítésre kerül lemondott állapotba, azonosítóval és revízióval", () => {
    officeState.bookings = [];
    workState.events = [{ ...partnerEvent, customerEvent: true, customerLeadId: 7 }];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { container } = show("week", false);
    fireEvent.click(container.querySelector(".cal-partner")!);
    fireEvent.click(screen.getByRole("button", { name: "Esemény törlése" }));
    expect(workState.mutate).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Esemény törlése" }));
    expect(workState.mutate).toHaveBeenCalledWith(
      {
        action: "status",
        type: "event",
        id: partnerEvent.id,
        revision: partnerEvent.revision,
        status: "cancelled",
      },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
    confirm.mockRestore();
  });
  it("a többi naptári tétel adatlapja nem kap új törlésgombot", () => {
    officeState.bookings = [];
    workState.events = [partnerEvent];
    const { container } = show("week", false);
    fireEvent.click(container.querySelector(".cal-partner")!);
    expect(screen.queryByRole("button", { name: "Esemény törlése" })).not.toBeInTheDocument();
  });
  it.each(["week", "day", "month", "agenda"])(
    "megjelenik és a saját ügyfélkartonra vezet: %s",
    (view) => {
      officeState.bookings = [];
      workState.events = [
        {
          ...partnerEvent,
          title: "Ügyfél esemény",
          partnerId: null,
          partnerName: "",
          customerEvent: true,
          customerLeadId: 7,
        },
      ];
      const { container } = show(view, false);
      const event = Array.from(container.querySelectorAll(".cal-partner")).find((c) =>
        c.textContent?.includes("Ügyfél esemény"),
      )!;
      expect(event).not.toHaveTextContent("· Ügyfél esemény");
      fireEvent.click(event);
      expect(screen.getByRole("link", { name: "Ügyfélkarton megnyitása" })).toHaveAttribute(
        "href",
        "/ugyfelek/7",
      );
      expect(
        screen.queryByRole("link", { name: "Feladatlista megnyitása" }),
      ).not.toBeInTheDocument();
    },
  );
});

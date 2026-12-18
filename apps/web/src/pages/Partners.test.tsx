import type { Partner, PartnerNote, WorkItem } from "@crm/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePersonalWork } from "../api/partners";
import { WorkEditor } from "../components/WorkItems";
import { PartnerDetailPage, PartnersPage } from "./Partners";

const viewer = vi.hoisted(() => ({ id: "owner" }));
vi.mock("../api/crm", () => ({
  useCrm: () => ({ data: { viewer: { id: viewer.id }, leads: [] } }),
}));
const partner: Partner = {
  id: 1,
  name: "Energetikus Péter",
  company: "Partner Kft.",
  phone: "+36301234567",
  email: "p@example.com",
  city: "Debrecen",
  area: "Hajdú-Bihar",
  categories: ["Energetikus"],
  tags: ["gyors"],
  createdById: "owner",
  createdByName: "Tulajdonos",
  shared: true,
  revision: 3,
  createdAt: "2026-11-14T08:00:00Z",
  updatedAt: "2026-11-14T08:00:00Z",
};
let historyNotes: PartnerNote[] = [];
let requests: { url: string; body: Record<string, unknown> }[];
beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
  viewer.id = "owner";
  requests = [];
  historyNotes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      requests.push({ url: path, body });
      if (init?.method === "POST") {
        if (body.action === "edit_note")
          historyNotes = historyNotes.map((n) => ({
            ...n,
            body: body.body,
            editedAt: "2026-11-14T10:00:00Z",
            revision: n.revision + 1,
          }));
        return new Response(JSON.stringify({ id: 1 }));
      }
      if (path.startsWith("/api/work"))
        return new Response(
          JSON.stringify({
            userId: viewer.id,
            tasks: [
              {
                id: 1,
                type: "task",
                title: `Feladat ${viewer.id}`,
                status: "open",
                revision: 1,
                partnerId: 1,
                partnerName: partner.name,
                dueDate: "2026-11-14",
              } as WorkItem,
            ],
            events: [],
          }),
        );
      if (path.includes("?id="))
        return new Response(
          JSON.stringify({
            userId: viewer.id,
            partner,
            personal: { notes: `Titok ${viewer.id}`, revision: 1 },
            notes: historyNotes,
            categories: ["Energetikus"],
          }),
        );
      return new Response(
        JSON.stringify({
          userId: viewer.id,
          partners: [partner],
          categories: ["Energetikus"],
          hasMore: false,
          nextCursor: null,
        }),
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
function Host({ detail = false }: { detail?: boolean }) {
  return (
    <MemoryRouter initialEntries={[detail ? "/partnerek/1" : "/partnerek"]}>
      <Routes>
        <Route path="/partnerek" element={<PartnersPage />} />
        <Route path="/partnerek/:id" element={<PartnerDetailPage />} />
      </Routes>
    </MemoryRouter>
  );
}
function setup(detail = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <Host detail={detail} />
      </QueryClientProvider>,
    ),
  };
}
function WorkProbe() {
  const result = usePersonalWork();
  return <p>{result.data?.tasks[0]?.title ?? "Betöltés"}</p>;
}
describe("partnerfelület", () => {
  it("a többkulcsszavas keresést és a megosztott szűrést továbbítja", async () => {
    setup();
    await screen.findByText(partner.name);
    fireEvent.change(screen.getByRole("textbox", { name: "Partnerek keresése" }), {
      target: { value: "energetikus Debrecen" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Partnerek szűrése" }), {
      target: { value: "shared" },
    });
    await waitFor(() =>
      expect(requests.some((r) => r.url.includes("q=energetikus+Debrecen&scope=shared"))).toBe(
        true,
      ),
    );
  });
  it("a tulajdonos alapadatot és megosztást szerkeszthet, kolléga csak saját munkát", async () => {
    viewer.id = "colleague";
    setup(true);
    await screen.findByRole("heading", { name: partner.name });
    expect(
      screen.queryByRole("button", { name: "Alapadatok szerkesztése" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: "Megosztás a kollégákkal" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Személyes megjegyzés" })).toHaveValue(
      "Titok colleague",
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Személyes megjegyzés" }), {
      target: { value: "Saját javítás" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Megjegyzés mentése" }));
    await waitFor(() =>
      expect(
        requests.some(
          (r) =>
            r.body.action === "personal" &&
            r.body.notes === "Saját javítás" &&
            r.body.revision === 1,
        ),
      ).toBe(true),
    );
  });
  it("a partnerkartonról a meglévő feladat- és esemény API-ba ment", async () => {
    setup(true);
    await screen.findByRole("heading", { name: partner.name });
    fireEvent.click(screen.getByRole("button", { name: "Új feladat" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Megnevezés" }), {
      target: { value: "Dokumentum bekérése" },
    });
    fireEvent.change(screen.getByLabelText("Határidő"), { target: { value: "2026-11-21" } });
    fireEvent.change(screen.getByLabelText("Időpont (óra–perc, Budapest)"), {
      target: { value: "14:37" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(
      requests.some(
        (r) =>
          r.url === "/api/work" &&
          r.body.type === "task" &&
          r.body.partnerId === 1 &&
          r.body.dueTime === "14:37",
      ),
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Új esemény" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Megnevezés" }), {
      target: { value: "Egyeztetés" },
    });
    fireEvent.change(screen.getByLabelText("Kezdés (Budapest)"), {
      target: { value: "2026-11-21T18:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await waitFor(() =>
      expect(
        requests.some(
          (r) =>
            r.url === "/api/work" &&
            r.body.type === "event" &&
            r.body.partnerId === 1 &&
            r.body.localStart === "2026-11-21T18:00",
        ),
      ).toBe(true),
    );
  });
  it("felhasználóváltáskor a lekérdezés nem adja vissza a korábbi felhasználó munkáját", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={client}>
        <WorkProbe />
      </QueryClientProvider>
    );
    const rendered = render(tree());
    await screen.findByText("Feladat owner");
    viewer.id = "colleague";
    rendered.rerender(tree());
    expect(screen.queryByText("Feladat owner")).not.toBeInTheDocument();
    await screen.findByText("Feladat colleague");
  });
});

it("partnernél jól látható saját szerkesztés és az eredeti bejegyzés megőrzése", async () => {
  historyNotes = [
    {
      id: 1,
      partnerId: 1,
      actorId: "owner",
      actorName: "Tulajdonos",
      origin: "manual",
      body: "Eredeti történet",
      createdAt: "2026-11-14T08:00:00Z",
      editedAt: "",
      revision: 1,
    },
  ];
  setup(true);
  const button = await screen.findByRole("button", { name: "Bejegyzés szerkesztése" });
  expect(button).toHaveTextContent("Szerkesztés");
  fireEvent.click(button);
  fireEvent.change(screen.getByRole("textbox", { name: "Bejegyzés szövege" }), {
    target: { value: "Módosított történet" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
  await waitFor(() =>
    expect(screen.queryByRole("textbox", { name: "Bejegyzés szövege" })).not.toBeInTheDocument(),
  );
  expect(await screen.findByText("Módosított történet")).toBeInTheDocument();
  expect(historyNotes[0]?.createdAt).toBe("2026-11-14T08:00:00Z");
  expect(requests.find((r) => r.body.action === "edit_note")?.body).toMatchObject({
    noteId: 1,
    expectedBody: "Eredeti történet",
    revision: 1,
  });
});

it("a naptárból nyitott feladatszerkesztő megőrzi a megnyitáskori verziót", async () => {
  const client = new QueryClient();
  const item: WorkItem = {
    id: 4,
    type: "task",
    partnerId: 1,
    partnerName: "Partner",
    title: "Eredeti",
    notes: "",
    dueDate: "2026-11-21",
    dueTime: "14:37",
    startAt: "2026-11-21T13:37:00Z",
    localStart: "2026-11-21T14:37",
    duration: 0,
    location: "",
    eventType: "deadline",
    status: "open",
    revision: 1,
  };
  const onClose = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <WorkEditor type="task" item={item} onClose={onClose} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Megnevezés" }), {
    target: { value: "Saját piszkozat" },
  });
  view.rerender(
    <QueryClientProvider client={client}>
      <WorkEditor
        type="task"
        item={{ ...item, revision: 2, title: "Másik eszköz módosítása" }}
        onClose={onClose}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
  await waitFor(() =>
    expect(requests.find((r) => r.body.action === "update")?.body).toMatchObject({
      revision: 1,
      title: "Saját piszkozat",
      dueTime: "14:37",
    }),
  );
});

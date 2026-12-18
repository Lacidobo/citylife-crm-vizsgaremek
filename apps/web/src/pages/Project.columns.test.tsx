import { projectColumns } from "@crm/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ProjectResponse } from "../api/types";
import { ProjectPage } from "./Project";
import { Projects } from "./Projects";

vi.mock("../components/Toast", () => ({ useToast: () => vi.fn() }));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(
  create = false,
  options: { multiple?: boolean; failDelete?: boolean; failImport?: boolean; sales?: boolean } = {},
) {
  const columns = projectColumns().map((c) => ({
    ...c,
    label: c.key === "code" ? "Parkoló száma" : c.label,
    visible: ["code", "status", "price"].includes(c.key),
  }));
  const data: ProjectResponse = {
    viewer: { id: "admin", name: "Admin", role: "admin", initials: "A" },
    project: {
      id: "parking",
      name: "Parkolók",
      description: "",
      active: true,
      sortOrder: 0,
      updatedAt: "",
      columns,
      counts: { total: 1, available: 1, reserved: 0, sold: 0 },
    },
    units: [
      {
        id: "p12",
        code: "P-12",
        building: "Megmarad",
        floor: "",
        areaSqm: "",
        terraceSqm: "",
        totalSqm: "",
        price: "8 000 000 Ft",
        status: "available",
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
      },
    ],
  };
  if (options.sales) data.viewer.role = "sales";
  if (options.multiple)
    data.units.push({ ...data.units[0]!, id: "p13", code: "P-13", status: "reserved" });
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (String(url).endsWith("/units/bulk-delete") && init?.method === "POST") {
      if (options.failDelete)
        return Response.json({ error: "A kijelölés megváltozott." }, { status: 409 });
      data.units = data.units.filter((unit) => !body.unitIds.includes(unit.id));
    }
    if (String(url).endsWith("/units") && init?.method === "POST" && options.failImport)
      return Response.json(
        { error: "9. sor: A(z) emelet legfeljebb 10 karakter." },
        { status: 400 },
      );
    if (init?.method === "PATCH" && String(url).endsWith("/parking"))
      Object.assign(data.project, body);
    if (init?.method === "POST" && String(url) === "/api/projects")
      Object.assign(data.project, body);
    if (String(url) === "/api/projects" && (!init?.method || init.method === "GET"))
      return Response.json({ viewer: data.viewer, projects: create ? [] : [data.project] });
    return Response.json(data);
  });
  vi.stubGlobal("fetch", fetcher);
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
      }
    >
      <MemoryRouter initialEntries={[create ? "/projektek" : "/projektek/parking"]}>
        <Routes>
          <Route path="/projektek" element={<Projects />} />
          <Route path="/projektek/:projectId" element={<ProjectPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetcher;
}

describe("projekt oszlopai a felületen", () => {
  it("létrehozáskor átnevezhető és elrejthető, a kötelező mezők láthatók maradnak", async () => {
    const fetcher = setup(true);
    fireEvent.click(await screen.findByRole("button", { name: "Új projekt" }));
    fireEvent.change(screen.getByLabelText(/Projekt neve/), { target: { value: "Garázs" } });
    fireEvent.change(screen.getByLabelText("Lakáskód oszlop neve"), {
      target: { value: "Parkoló száma" },
    });
    for (const name of ["Épület", "Emelet", "Alapt. m²", "Terasz m²", "Össz m²"])
      fireEvent.click(screen.getByLabelText(name + " megjelenítése"));
    expect(screen.getByLabelText("Lakáskód megjelenítése")).toBeDisabled();
    expect(screen.getByLabelText("Állapot megjelenítése")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Létrehozás" }));
    await screen.findByRole("columnheader", { name: "Parkoló száma" });
    const request = fetcher.mock.calls.find(
      ([url, init]) => url === "/api/projects" && init?.method === "POST",
    );
    expect(
      JSON.parse(String(request?.[1]?.body))
        .columns.filter((c: { visible: boolean }) => c.visible)
        .map((c: { label: string }) => c.label),
    ).toEqual(["Parkoló száma", "Állapot", "Ár"]);
  });

  it("meglévő projekt módosítható; az import és szerkesztés a látható oszlopokat követi", async () => {
    const fetcher = setup();
    await screen.findByRole("columnheader", { name: "Parkoló száma" });
    expect(screen.queryByRole("columnheader", { name: "Épület" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Projekt beállításai" }));
    fireEvent.change(screen.getByLabelText("Lakáskód oszlop neve"), {
      target: { value: "Beálló száma" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("columnheader", { name: "Beálló száma" });
    fireEvent.click(screen.getByRole("button", { name: "Beillesztés" }));
    fireEvent.change(screen.getByLabelText("Beillesztett sorok"), {
      target: { value: "P-13\tSzabad\t9000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "1 tétel felvétele" }));
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some(
          ([url, init]) => String(url).endsWith("/units") && init?.method === "POST",
        ),
      ).toBe(true),
    );
    const imported = fetcher.mock.calls.find(
      ([url, init]) => String(url).endsWith("/units") && init?.method === "POST",
    );
    expect(JSON.parse(String(imported?.[1]?.body)).units[0]).toMatchObject({
      code: "P-13",
      price: "9000000",
      building: "",
    });
    await waitFor(() =>
      expect(screen.queryByLabelText("Beillesztett sorok")).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "P-12 szerkesztése" }));
    expect(screen.getByLabelText(/Beálló száma/)).toHaveValue("P-12");
    expect(screen.queryByLabelText("Épület")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some(
          ([url, init]) => String(url).endsWith("/units/p12") && init?.method === "PATCH",
        ),
      ).toBe(true),
    );
    const saved = fetcher.mock.calls.find(
      ([url, init]) => String(url).endsWith("/units/p12") && init?.method === "PATCH",
    );
    expect(JSON.parse(String(saved?.[1]?.body)).building).toBe("Megmarad");
  });
});

describe("csoportos törlés és látható mentési hibák", () => {
  it("kijelölés, megerősítés és kizárólag a kijelölt sorok törlése", async () => {
    const fetcher = setup(false, { multiple: true });
    fireEvent.click(await screen.findByLabelText("P-13 kijelölése"));
    fireEvent.click(screen.getByRole("button", { name: "Kijelöltek törlése" }));
    const dialog = screen.getByRole("dialog", { name: "Kijelölt tételek törlése" });
    expect(within(dialog).getByText(/Foglalt vagy eladott/)).toBeInTheDocument();
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/bulk-delete"))).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "1 tétel végleges törlése" }));
    await waitFor(() => expect(screen.queryByLabelText("P-13 kijelölése")).not.toBeInTheDocument());
    expect(screen.getByLabelText("P-12 kijelölése")).toBeInTheDocument();
    const request = fetcher.mock.calls.find(([url]) => String(url).endsWith("/bulk-delete"));
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({ unitIds: ["p13"] });
  });
  it("összes kijelölés és megszakítás; szűréskor törli a kijelölést", async () => {
    const fetcher = setup(false, { multiple: true });
    fireEvent.click(await screen.findByLabelText("Összes látható tétel kijelölése"));
    expect(screen.getByText("2 tétel kijelölve")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Kijelöltek törlése" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Kijelölt tételek törlése" })).getByRole("button", {
        name: "Mégsem",
      }),
    );
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/bulk-delete"))).toBe(false);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "P-12" } });
    expect(screen.queryByRole("button", { name: "Kijelöltek törlése" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("P-12 kijelölése")).not.toBeChecked();
  });
  it("hibás törléskor a megerősítő ablakban látszik a hiba, a kijelölés megmarad", async () => {
    setup(false, { failDelete: true });
    fireEvent.click(await screen.findByLabelText("P-12 kijelölése"));
    fireEvent.click(screen.getByRole("button", { name: "Kijelöltek törlése" }));
    const dialog = screen.getByRole("dialog", { name: "Kijelölt tételek törlése" });
    fireEvent.click(within(dialog).getByRole("button", { name: "1 tétel végleges törlése" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("A kijelölés megváltozott.");
    expect(screen.getByLabelText("P-12 kijelölése")).toBeChecked();
  });
  it("az import szerverhibája az ablak látható láblécében marad a bemásolt adatokkal", async () => {
    setup(false, { failImport: true });
    fireEvent.click(await screen.findByRole("button", { name: "Beillesztés" }));
    const text = "P-13\tSzabad\t9000000";
    fireEvent.change(screen.getByLabelText("Beillesztett sorok"), { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "1 tétel felvétele" }));
    const dialog = screen.getByRole("dialog", { name: "Tételek beillesztése táblázatból" });
    const error = await within(dialog).findByRole("alert");
    expect(error).toHaveTextContent("9. sor: A(z) emelet legfeljebb 10 karakter.");
    expect(error.closest(".dialog-foot")).not.toBeNull();
    expect(screen.getByLabelText("Beillesztett sorok")).toHaveValue(text);
  });
  it("munkatársnak nincs csoportos törlés vagy kijelölés", async () => {
    setup(false, { sales: true });
    await screen.findByRole("columnheader", { name: "Parkoló száma" });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kijelöltek törlése" })).not.toBeInTheDocument();
  });
});

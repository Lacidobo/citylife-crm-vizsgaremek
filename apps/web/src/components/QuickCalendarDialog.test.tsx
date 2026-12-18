import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickCalendarDialog } from "./QuickCalendarDialog";

const { link, save, toast } = vi.hoisted(() => ({ link: vi.fn(), save: vi.fn(), toast: vi.fn() }));
vi.mock("../api/crm", () => ({ useCrm: () => ({ data: { leads: [{ id: 1, name: "Ügyfél" }] } }) }));
vi.mock("../api/modules", () => ({
  customerCalendarLink: link,
  saveCustomerCalendar: save,
  useCalendarSettings: () => ({
    data: { templates: [], preferences: { durationMinutes: 30, reminders: [60, 30] } },
  }),
}));
vi.mock("./Toast", () => ({ useToast: () => toast }));
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
  link.mockImplementation(async (_form: unknown, target: string) =>
    target === "google"
      ? "https://calendar.google.com/calendar/render?action=TEMPLATE"
      : "/api/customer-calendar/event.ics?eventId=one",
  );
  save.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});
function setup() {
  const close = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <QuickCalendarDialog
          leadId="1"
          initialText="Ügyfél – Egyeztetés"
          initialStart="2030-11-12T14:00"
          onClose={close}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { close, invalidate };
}
describe("karton gyors naptárbejegyzése", () => {
  it("napválasztáskor bezárja a hónapot, az óra és perc külön választható, a mentett időpont megmarad", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Dátum kiválasztása" }));
    fireEvent.click(screen.getByRole("button", { name: "Következő hónap" }));
    fireEvent.click(screen.getByRole("button", { name: "2030-12-20" }));
    expect(screen.queryByRole("region", { name: "Nap kiválasztása" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Óra"), { target: { value: "09" } });
    fireEvent.change(screen.getByLabelText("Perc"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: "Dátum kiválasztása" }));
    fireEvent.keyDown(screen.getByRole("region", { name: "Nap kiválasztása" }), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Nap kiválasztása" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mentés a CRM naptárába" }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0].localStart).toBe("2030-12-20T09:45");
  });
  it("az óramezőre lépve bezárja a hónaptáblát, és a gyorsgomb a külön mezőket is frissíti", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Dátum kiválasztása" }));
    fireEvent.focus(screen.getByLabelText("Óra"));
    expect(screen.queryByRole("region", { name: "Nap kiválasztása" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+15 perc" }));
    expect(screen.getByLabelText("Óra")).toHaveValue("14");
    expect(screen.getByLabelText("Perc")).toHaveValue("15");
  });
  it("a CRM-be külön is menthető, frissíti a naptárt, majd bezár", async () => {
    const { close, invalidate } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Mentés a CRM naptárába" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      leadId: "1",
      title: "Ügyfél – Egyeztetés",
      localStart: "2030-11-12T14:00",
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["work"] });
    expect(link).not.toHaveBeenCalled();
  });
  it("az eszköznaptár ág nem kényszerít ICS-letöltést és nem nyit üres lapot", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Naptár megnyitása" }));
    const anchor = await screen.findByRole("link", { name: "Naptár megnyitása" });
    expect(anchor).toHaveAttribute("target", "_self");
    expect(anchor).not.toHaveAttribute("download");
    expect(document.querySelector("iframe")).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("CRM naptárába mentve");
  });
  it("Google és eszköznaptár ugyanazzal a mentési azonosítóval működik; a mentett adat nem írható át a nyitott űrlapon", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Google Naptár" }));
    const dialog = await screen.findByRole("dialog", { name: "Google Naptár megnyitása" });
    expect(within(dialog).getByRole("link", { name: "Naptár megnyitása" })).toHaveAttribute(
      "target",
      "_blank",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Bezárás" }));
    await waitFor(() => expect(screen.getByLabelText("Esemény szövege")).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Eszköz naptára" }));
    await screen.findByRole("dialog", { name: "Naptár megnyitása" });
    expect(link).toHaveBeenCalledTimes(2);
    expect(link.mock.calls[0]?.[0].eventId).toBe(link.mock.calls[1]?.[0].eventId);
    expect(screen.getByRole("button", { name: "Mentve a CRM-be" })).toBeDisabled();
  });
  it("mentési hiba esetén nyitva és szerkeszthető marad, újrapróbáláskor ugyanaz az azonosító", async () => {
    save.mockRejectedValueOnce(new Error("Átmeneti hiba"));
    const { close } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Mentés a CRM naptárába" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Átmeneti hiba", "error"));
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Esemény szövege")).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Mentés a CRM naptárába" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0].eventId).toBe(save.mock.calls[1]?.[0].eventId);
  });
});

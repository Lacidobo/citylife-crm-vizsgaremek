import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddToCalendar } from "./AddToCalendar";

vi.mock("./Toast", () => ({ useToast: () => vi.fn() }));
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});
describe("naptár előkészítés", () => {
  it("irodafoglalásnál az eszköz naptára az első gomb, és nem jelez fájlletöltést", async () => {
    localStorage.setItem("crm.calendarTarget", "google");
    const tab = { opener: window };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const path = "/api/office-bookings/one/calendar?target=apple&open=1";
    render(<AddToCalendar deviceCalendar resolve={() => path} />);
    fireEvent.click(screen.getByRole("button", { name: "Naptár megnyitása" }));
    await screen.findByRole("button", { name: "Naptár megnyitása" });
    expect(open).toHaveBeenCalledWith(new URL(path, window.location.origin).href, "_self");
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.queryByText(/letöltése elindult/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Google Naptár" })).toBeInTheDocument();
  });
  it("az eszköznaptár tartalék hivatkozása sem nyit külön üres lapot", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const path = "/api/office-bookings/one/calendar?target=apple&open=1";
    render(<AddToCalendar deviceCalendar resolve={async () => path} />);
    fireEvent.click(screen.getByRole("button", { name: "Naptár megnyitása" }));
    const link = await screen.findByRole("link", { name: "Naptár megnyitása" });
    expect(link).toHaveAttribute("target", "_self");
    expect(link).toHaveAttribute("href", new URL(path, window.location.origin).href);
    expect(link).not.toHaveAttribute("download");
    expect(open).not.toHaveBeenCalled();
  });
  it("aszinkron Google-linknél kattintható megnyitást kínál, a mentést nem jelzi sikeresnek", async () => {
    localStorage.setItem("crm.calendarTarget", "google");
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    const opened = vi.fn(),
      open = vi.spyOn(window, "open").mockReturnValue(null);
    const url = "https://calendar.google.com/calendar/render?action=TEMPLATE";
    render(<AddToCalendar resolve={async () => url} onOpened={opened} />);
    fireEvent.click(screen.getByRole("button", { name: /Google Naptárba/ }));
    const link = await screen.findByRole("link", { name: "Naptár megnyitása" });
    expect(link).toHaveAttribute("href", url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(opened).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(opened).toHaveBeenCalledOnce();
  });
});

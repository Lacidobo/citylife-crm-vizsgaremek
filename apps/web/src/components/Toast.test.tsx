import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "./Toast";

const originalShow = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover");
const originalHide = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "hidePopover");
afterEach(() => {
  for (const [name, descriptor] of [
    ["showPopover", originalShow],
    ["hidePopover", originalHide],
  ] as const) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLElement.prototype, name);
  }
  vi.useRealTimers();
});
function Trigger() {
  const toast = useToast();
  return (
    <dialog open aria-label="Szerkesztés">
      <button type="button" onClick={() => toast("A mentés nem sikerült.", "error")}>
        Hibás mentés
      </button>
    </dialog>
  );
}
describe("értesítések natív ablak felett", () => {
  it("manuális popover a legfelső rétegben, új üzenetkor újra fölülre kerül", () => {
    vi.useFakeTimers();
    const show = vi.fn();
    const hide = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "showPopover", {
      configurable: true,
      value: show,
    });
    Object.defineProperty(HTMLElement.prototype, "hidePopover", {
      configurable: true,
      value: hide,
    });
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hibás mentés" }));
    expect(screen.getByText("A mentés nem sikerült.").parentElement).toHaveAttribute(
      "popover",
      "manual",
    );
    expect(show).toHaveBeenCalledTimes(1);
    expect(hide.mock.invocationCallOrder.at(-1)).toBeLessThan(
      show.mock.invocationCallOrder.at(-1)!,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hibás mentés" }));
    expect(show).toHaveBeenCalledTimes(2);
  });
  it("popover nélküli környezetben is megjeleníti az üzenetet", () => {
    vi.useFakeTimers();
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hibás mentés" }));
    expect(screen.getByText("A mentés nem sikerült.")).toBeInTheDocument();
  });
});

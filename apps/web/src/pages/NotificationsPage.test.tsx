import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsPage } from "./NotificationsPage";

const state = vi.hoisted(() => ({ query: vi.fn(), mutate: vi.fn() }));
vi.mock("../api/crm", () => ({
  useNotifications: (...args: unknown[]) => {
    state.query(...args);
    return { data: { notifications: [], attentionCount: 117, unreadCount: 0 }, isLoading: false };
  },
  useNotificationAction: () => ({ mutate: state.mutate }),
}));
function Host() {
  const location = useLocation();
  return (
    <>
      <NotificationsPage />
      <p data-testid="location">{location.search}</p>
    </>
  );
}
beforeEach(() => vi.clearAllMocks());
describe("notification category list", () => {
  it("opens the requested pending category and can return to complete history", () => {
    render(
      <MemoryRouter initialEntries={["/ertesitesek?category=tasks"]}>
        <Host />
      </MemoryRouter>,
    );
    expect(state.query).toHaveBeenLastCalledWith(0, true, "tasks");
    expect(screen.getByRole("combobox", { name: "Értesítési kategória" })).toHaveValue("tasks");
    fireEvent.click(screen.getByRole("button", { name: /Összes/ }));
    expect(state.query).toHaveBeenLastCalledWith(0, false, "");
    expect(screen.getByTestId("location")).toHaveTextContent("?history=1");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "invitations" } });
    expect(state.query).toHaveBeenLastCalledWith(0, true, "invitations");
  });
  it("ignores an unknown category rather than requesting an invalid filter", () => {
    render(
      <MemoryRouter initialEntries={["/ertesitesek?category=unknown"]}>
        <Host />
      </MemoryRouter>,
    );
    expect(state.query).toHaveBeenLastCalledWith(0, true, "");
  });
});

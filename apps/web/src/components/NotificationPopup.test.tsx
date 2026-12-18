import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationPopup } from "./NotificationPopup";

const state = vi.hoisted(() => ({
  data: undefined as unknown,
  mutate: vi.fn(),
  refetch: vi.fn(),
  visibility: "visible",
  error: null,
}));
vi.mock("../api/crm", () => ({
  useNotifications: () => ({ data: state.data, error: state.error, refetch: state.refetch }),
  useNotificationAction: () => ({ mutate: state.mutate }),
}));
vi.mock("../lib/notification-badge", () => ({ updateNotificationBadge: vi.fn() }));
beforeAll(() => {
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => state.visibility as DocumentVisibilityState,
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
const item = {
  id: 1,
  title: "Új irodai időpontkérés",
  body: "Meeting · Kanapé",
  kind: "office_booking",
  url: "/irodafoglalas?booking=x",
  readAt: "",
  resolvedAt: "",
  requiresResponse: true,
  sourceType: "office_invite",
  createdAt: "2026-11-13T09:00:00Z",
  eventAt: "2030-01-07T08:00:00Z",
};
const data = (extra = {}) => ({
  userId: "u1",
  serverNow: "2026-11-13T09:00:00Z",
  snoozedUntil: "",
  popupEligible: true,
  attentionCount: 1,
  summary: [{ category: "invitations", count: 1 }],
  pending: [item],
  ...extra,
});
function Host({ userId = "u1" }: { userId?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <>
      <NotificationPopup key={userId} userId={userId} />
      <p data-testid="location">
        {location.pathname}
        {location.search}
      </p>
      <button type="button" onClick={() => navigate("/other")}>
        Másik oldal
      </button>
      <Routes>
        <Route path="*" element={<p>CRM</p>} />
      </Routes>
    </>
  );
}
const client = new QueryClient();
function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}
beforeEach(() => {
  state.visibility = "visible";
  state.data = data();
  state.error = null;
  state.mutate.mockReset();
  state.refetch.mockReset().mockImplementation(async () => ({ data: state.data, isError: false }));
});

const visibility = (value: string) => {
  state.visibility = value;
  fireEvent(document, new Event("visibilitychange"));
};

describe("login notification popup", () => {
  it("empty inbox has no popup", () => {
    state.data = data({ pending: [], attentionCount: 0, popupEligible: false });
    render(<Host />, { wrapper });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("new invitation opens the modal, uses original logo and marks only viewed rows", () => {
    render(<Host />, { wrapper });
    expect(screen.getByRole("dialog", { name: "Új értesítéseid vannak!" })).toHaveAttribute("open");
    expect(screen.getByAltText("City Life")).toHaveAttribute("src", "/city-life-logo.png");
    expect(state.mutate).toHaveBeenCalledWith({ action: "mark_seen", ids: [1] });
    expect(screen.getByText(/Válaszra vár/)).toBeInTheDocument();
  });
  it("X closes without acknowledging, refetch and route changes do not reopen", () => {
    const view = render(<Host />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Bezárás" }));
    state.data = data({ serverNow: "2026-11-13T09:01:00Z" });
    view.rerender(<Host />);
    fireEvent.click(screen.getByRole("button", { name: "Másik oldal" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(state.mutate.mock.calls.every(([payload]) => payload.action === "mark_seen")).toBe(true);
  });
  it("each foreground return refetches and reopens even an unchanged inbox", async () => {
    render(<Host />, { wrapper });
    for (let visit = 0; visit < 2; visit++) {
      fireEvent.click(screen.getByRole("button", { name: "Bezárás" }));
      visibility("hidden");
      visibility("visible");
      fireEvent(window, new Event("focus"));
      fireEvent(window, new Event("pageshow"));
      await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
      expect(state.refetch).toHaveBeenCalledTimes(visit + 1);
    }
    expect(state.mutate).toHaveBeenCalledTimes(1);
  });
  it.each([
    { popupEligible: false, snoozedUntil: "2026-11-13T09:30:00Z" },
    { popupEligible: false, attentionCount: 0, pending: [], summary: [] },
  ])("return waits for fresh snooze/work state before showing anything: %j", async (fresh) => {
    const view = render(<Host />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Bezárás" }));
    let finish!: (value: unknown) => void;
    state.refetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    visibility("hidden");
    visibility("visible");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    state.data = data(fresh);
    await act(async () => finish({ data: state.data, isError: false }));
    view.rerender(<Host />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("a failed return check cannot reopen cached work", async () => {
    render(<Host />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Bezárás" }));
    state.refetch.mockResolvedValue({ data: state.data, isError: true });
    visibility("hidden");
    await act(async () => visibility("visible"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("does not reopen when a return request finishes in the background", async () => {
    render(<Host />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Bezárás" }));
    let finish!: (value: unknown) => void;
    state.refetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    visibility("hidden");
    visibility("visible");
    visibility("hidden");
    await act(async () => finish({ data: state.data, isError: false }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("removes return listeners when unmounted", () => {
    const view = render(<Host />, { wrapper });
    view.unmount();
    visibility("hidden");
    visibility("visible");
    expect(state.refetch).not.toHaveBeenCalled();
  });
  it("snooze waits for a successful server mutation", () => {
    render(<Host />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Később emlékeztess (30 perc múlva)" }));
    expect(state.mutate).toHaveBeenLastCalledWith(
      { action: "snooze" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("server snooze suppresses popup, expiration can reopen it", () => {
    state.data = data({ popupEligible: false, snoozedUntil: "2026-11-13T09:30:00Z" });
    const view = render(<Host />, { wrapper });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    state.data = data({ serverNow: "2026-11-13T09:30:01Z", snoozedUntil: "2026-11-13T09:30:00Z" });
    view.rerender(<Host />);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("another device snoozing or resolving closes an open popup", () => {
    const view = render(<Host />, { wrapper });
    state.data = data({ popupEligible: false, snoozedUntil: "2026-11-13T09:30:00Z" });
    view.rerender(<Host />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("a user switch never renders the previous user's cached inbox", () => {
    const view = render(<Host />, { wrapper });
    view.rerender(<Host userId="u2" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    state.data = data({ userId: "u2", pending: [{ ...item, id: 2, title: "Másik meghívó" }] });
    view.rerender(<Host userId="u2" />);
    expect(state.mutate).toHaveBeenLastCalledWith({ action: "mark_seen", ids: [2] });
    expect(screen.queryByText(item.title)).not.toBeInTheDocument();
  });
  it("batches even a partial inbox into exact summary rows and opens the matching filter", () => {
    state.data = data({
      attentionCount: 147,
      summary: [
        { category: "invitations", count: 130 },
        { category: "tasks", count: 7 },
        { category: "viewings", count: 10 },
      ],
      pending: [item],
    });
    render(<Host />, { wrapper });
    expect(document.querySelectorAll(".notification-popup-item")).toHaveLength(3);
    expect(screen.getByText("130 meetingmeghívás")).toBeInTheDocument();
    expect(
      screen.getByText("147 figyelmet igénylő esemény vár rád a CRM-ben."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /7 mai ügyfélfeladat/ }));
    expect(screen.getByTestId("location")).toHaveTextContent("/ertesitesek?category=tasks");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(state.mutate.mock.calls.every(([payload]) => payload.action === "mark_seen")).toBe(true);
  });
  it("primary button opens the inbox and does not acknowledge", () => {
    render(<Host />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Értesítések megnyitása" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(state.mutate.mock.calls.every(([payload]) => payload.action === "mark_seen")).toBe(true);
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { crmKey, useCrm } from "../api/crm";
import type { CrmSnapshot, LeadNote } from "../api/types";
import { dateTime } from "../lib/format";
import { HistoryNote } from "./HistoryNote";

const note: LeadNote = {
  id: 12,
  leadId: 1,
  matchId: null,
  kind: "note",
  origin: "manual",
  body: "Eredeti szöveg",
  actorId: "author",
  actorName: "Szerző",
  createdAt: "2026-01-02T10:00:00Z",
  editedAt: "",
};
function HistoryHost({ viewerId }: { viewerId: string }) {
  const { data } = useCrm();
  return (
    <ul>
      <HistoryNote note={data!.notes[0]!} viewerId={viewerId} />
    </ul>
  );
}
function setup(extra: Partial<LeadNote> = {}, user = "author") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const snapshot: CrmSnapshot = {
    mode: "live",
    viewer: {
      id: user,
      name: "Szerző",
      email: "author@example.test",
      role: "sales",
      canViewAll: false,
      canReassign: false,
      officialPhone: "",
      avatarUrl: "",
    },
    leads: [],
    notes: [{ ...note, ...extra }],
    matches: [],
    assignments: [],
    team: [],
  };
  client.setQueryData(crmKey, snapshot);
  render(
    <QueryClientProvider client={client}>
      <HistoryHost viewerId={user} />
    </QueryClientProvider>,
  );
  return { client, snapshot };
}
afterEach(() => vi.unstubAllGlobals());
describe("ügyféltörténet szerkesztő", () => {
  it("csak a saját kézi bejegyzésnél jelenik meg ceruza, a szöveg és dátum előtöltött", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Bejegyzés szerkesztése" }));
    expect(screen.getByRole("textbox")).toHaveValue(note.body);
    expect(screen.getByRole("textbox")).toHaveFocus();
    expect(screen.getByText(dateTime(note.createdAt))).toBeInTheDocument();
  });
  it.each([{ origin: "system" }, { actorId: "someone-else" }])(
    "idegen vagy automatikus bejegyzésnél nincs szerkesztés: %j",
    (extra) => {
      setup(extra);
      expect(
        screen.queryByRole("button", { name: "Bejegyzés szerkesztése" }),
      ).not.toBeInTheDocument();
      expect(screen.getByText(note.body)).toBeInTheDocument();
    },
  );
  it("a Mégse eldobja a piszkozatot, de nem küld mentést", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Bejegyzés szerkesztése" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Piszkozat" } });
    fireEvent.click(screen.getByRole("button", { name: "Mégse" }));
    expect(screen.getByText(note.body)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Bejegyzés szerkesztése" }));
    expect(screen.getByRole("textbox")).toHaveValue(note.body);
  });
  it("mentés után a friss pillanatkép jelenik meg, az eredeti dátummal", async () => {
    const { client, snapshot } = setup();
    const updated = { ...note, body: "Javított szöveg", editedAt: "2026-11-14T10:00:00Z" };
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ ...snapshot, notes: [updated] }), {
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(screen.getByRole("button", { name: "Bejegyzés szerkesztése" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: updated.body } });
    fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(screen.getByText(updated.body)).toBeInTheDocument();
    expect(screen.getByText(dateTime(note.createdAt))).toBeInTheDocument();
    expect(screen.getByText(`Szerkesztve: ${dateTime(updated.editedAt)}`)).toBeInTheDocument();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      action: "edit_note",
      leadId: 1,
      noteId: 12,
      body: updated.body,
      expectedBody: note.body,
      expectedEditedAt: "",
    });
    expect((client.getQueryData(crmKey) as CrmSnapshot).notes[0]?.body).toBe(updated.body);
  });
  it("a hibás vagy ütköző mentés megőrzi a beírt szöveget, és újrapróbálható", async () => {
    setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Másik eszköz módosította." }), { status: 409 }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Bejegyzés szerkesztése" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Megőrzendő piszkozat" } });
    fireEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Másik eszköz módosította.");
    expect(screen.getByRole("textbox")).toHaveValue("Megőrzendő piszkozat");
    await waitFor(() => expect(screen.getByRole("button", { name: "Mentés" })).not.toBeDisabled());
  });
  it("üres vagy csak szóközös szöveg nem menthető", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Bejegyzés szerkesztése" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  " } });
    expect(screen.getByRole("button", { name: "Mentés" })).toBeDisabled();
  });
});

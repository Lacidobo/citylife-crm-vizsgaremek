import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Lead } from "../api/types";
import { CustomerSharingDialog } from "./CustomerSharingDialog";

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("./Toast", () => ({ useToast: () => toast }));
vi.mock("../api/crm", () => ({
  crmKey: ["crm"],
  useCrm: () => ({
    data: {
      team: [
        { id: "one", name: "Eredeti kolléga" },
        { id: "two", name: "Új kolléga" },
        { id: "third", name: "Harmadik kolléga" },
      ],
    },
  }),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function setup(fail = false) {
  const members = [{ id: 1, ownerId: "one", ownerName: "Eredeti kolléga", status: "open" }];
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      if (fail) return Response.json({ error: "A megosztás nem menthető." }, { status: 409 });
      members.push({ id: 2, ownerId: "two", ownerName: "Új kolléga", status: "open" });
      return Response.json({ workspaceId: 2, created: true });
    }
    return Response.json({ workspaces: [...members] });
  });
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CustomerSharingDialog lead={{ id: 1 } as Lead} onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetcher;
}

describe("BOSS ügyfélmegosztási felület", () => {
  it("kifejezett kollégaválasztás kell, a már bevont tag nem választható újra; siker után frissít", async () => {
    const fetcher = setup();
    const submit = screen.getByRole("button", { name: "Üres munkatér létrehozása" });
    expect(submit).toBeDisabled();
    await screen.findByRole("link", { name: "Eredeti kolléga munkatere" });
    expect(screen.queryByRole("option", { name: "Eredeti kolléga" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Új kolléga"), { target: { value: "two" } });
    fireEvent.click(submit);
    await screen.findByRole("link", { name: "Új kolléga munkatere" });
    expect(fetcher.mock.calls.find(([, init]) => init?.method === "POST")?.[1]?.body).toBe(
      JSON.stringify({ ownerId: "two" }),
    );
    expect(screen.getByLabelText("Új kolléga")).toHaveValue("");
    expect(submit).toBeDisabled();
    expect(toast).toHaveBeenCalled();
  });
  it("hiba esetén megőrzi a választást és a szerver hibaüzenetét mutatja", async () => {
    setup(true);
    await screen.findByRole("link", { name: "Eredeti kolléga munkatere" });
    fireEvent.change(screen.getByLabelText("Új kolléga"), { target: { value: "two" } });
    fireEvent.click(screen.getByRole("button", { name: "Üres munkatér létrehozása" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("A megosztás nem menthető."),
    );
    expect(screen.getByLabelText("Új kolléga")).toHaveValue("two");
    expect(toast).not.toHaveBeenCalled();
  });
});

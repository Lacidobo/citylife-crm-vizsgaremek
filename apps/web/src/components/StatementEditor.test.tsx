import type { StatementProvider } from "@crm/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead, PropertyMatch, Statement } from "../api/types";
import { StatementEditor } from "./StatementEditor";

const mocks = vi.hoisted(() => ({
  providers: null as unknown,
  draft: vi.fn(),
  finalize: vi.fn(),
  capture: vi.fn(),
  storedPreview: vi.fn(),
  draw: vi.fn(),
}));
vi.mock("../api/modules", async (original) => ({
  ...(await original<typeof import("../api/modules")>()),
  useStatementProviders: () => ({ data: mocks.providers, isLoading: false, error: null }),
  useStatementDraft: () => ({ mutate: mocks.draft, isPending: false }),
  useStatementFinalize: () => ({ mutate: mocks.finalize, isPending: false }),
  captureStatementPreviews: (...args: unknown[]) => mocks.capture(...args),
  loadStatementPreview: (...args: unknown[]) => mocks.storedPreview(...args),
}));
vi.mock("../lib/document-render", async (original) => ({
  ...(await original<typeof import("../lib/document-render")>()),
  renderStatement: (...args: unknown[]) => mocks.draw(...args),
}));
vi.mock("./SignaturePad", () => ({
  SignaturePad: ({ onChange }: { onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange("data:image/png;base64,c2lnbg==")}>
      Tesztaláírás
    </button>
  ),
}));
const provider: StatementProvider = {
  legalForm: "ev",
  legalName: "Szilágyiné Fekete Tünde Erzsébet",
  address: "4025 Debrecen, Példa utca 1.",
  taxNumber: "11111111-1-29",
  registrationNumber: "10000001",
  statisticalNumber: "11111111683123109",
  registeredAt: "2018-06-01",
  state: "Működő",
  addressEffectiveFrom: "2022-08-31",
  privacyUrl: "https://city-life.hu/adatvedelem/szilagyine-fekete-tunde-erzsebet-ev/",
  userId: "szilagyi-tunde",
  contactName: "Szilágyi Tünde",
  email: "szilagyi.tunde@city-life.hu",
  phone: "+36701234500",
};
const lead = {
  id: 1,
  name: "Teszt Ügyfél",
  address: "Debrecen",
  phone: "+36301112222",
  email: "test@example.test",
  ownerId: "szilagyi-tunde",
  ownerName: "Szilágyi Tünde",
} as Lead;
const match = {
  id: 7,
  leadId: 1,
  title: "Lakás",
  location: "Debrecen",
  reference: "R-7",
  url: "https://ingatlan.com/123",
  sourceCategory: "city_life",
} as PropertyMatch;
const picture = "data:image/png;base64,cGhvdG8=";
const open = (draft?: Statement) =>
  render(
    <StatementEditor
      leads={[lead]}
      matches={[match]}
      initialLeadId={1}
      initialMatchIds={[7]}
      draft={draft}
      salespersonName="Szilágyi László"
      salespersonEmail="boss@gmail.com"
      onClose={() => {}}
      onSaved={() => {}}
    />,
  );
const next = () => fireEvent.click(screen.getByRole("button", { name: "Tovább" }));
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  mocks.providers = {
    providers: [
      { userId: provider.userId, name: provider.contactName, profile: provider, issues: [] },
    ],
    defaultUserId: provider.userId,
  };
  mocks.capture.mockResolvedValue([
    { url: match.url, dataUrl: picture, capturedAt: "2026-11-10T09:00:00Z" },
  ]);
  mocks.storedPreview.mockResolvedValue(picture);
  mocks.draw.mockResolvedValue([
    { dataUrl: "data:image/jpeg;base64,/9gBAQ==", width: 1240, height: 1754, links: [] },
  ]);
});

describe("személyre szabott nyilatkozat varázsló", () => {
  it("a kiválasztott ÜK adatai és automatikusan rögzített képe kerül előnézetbe és véglegesítésbe", async () => {
    open();
    next();
    next();
    await waitFor(() => expect(mocks.draw).toHaveBeenCalled());
    expect(mocks.capture).toHaveBeenCalledWith([match.url]);
    expect(mocks.draw.mock.calls[0]?.[0]).toMatchObject({
      provider,
      salespersonEmail: provider.email,
      projects: [{ previewDataUrl: picture }],
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Tovább" })).not.toBeDisabled());
    next();
    fireEvent.click(screen.getByRole("button", { name: "Tesztaláírás" }));
    fireEvent.click(screen.getByRole("button", { name: "Véglegesítés és mentés" }));
    await waitFor(() => expect(mocks.finalize).toHaveBeenCalled());
    expect(mocks.finalize.mock.calls[0]?.[0]).toMatchObject({
      provider,
      providerUserId: provider.userId,
      projects: [{ previewDataUrl: picture }],
    });
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  it("hiányzó saját adatvédelmi URL-nél nem lép aláírásra és nem véglegesít", async () => {
    mocks.providers = {
      providers: [
        {
          userId: provider.userId,
          name: provider.contactName,
          profile: { ...provider, privacyUrl: "" },
          issues: ["saját adatvédelmi oldal címe"],
        },
      ],
      defaultUserId: provider.userId,
    };
    open();
    next();
    next();
    await waitFor(() => expect(mocks.draw).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: "Tovább" })).not.toBeDisabled());
    next();
    expect(screen.getByText(/Hiányzó szolgáltatói adatok:/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tesztaláírás" })).not.toBeInTheDocument();
    expect(mocks.finalize).not.toHaveBeenCalled();
  });

  it("a mentett hirdetésképet az archivált objektumból tölti be, nem az élő hirdetésből", async () => {
    const draft = {
      id: 9,
      leadId: 1,
      draftStep: 2,
      customerName: lead.name,
      customerAddress: lead.address,
      customerPhone: lead.phone,
      customerEmail: lead.email,
      createdAt: "2026-11-10T08:00:00Z",
      provider,
      projects: [
        {
          name: "Lakás",
          address: "Debrecen",
          identifier: "",
          reference: "",
          url: match.url,
          sourceCategory: "city_life",
          sourceMatchId: null,
          previewObjectKey: "viewing-statement-draft-previews/DRAFT-test/preview.png",
          previewCapturedAt: "2026-11-10T09:00:00Z",
        },
      ],
    } as Statement;
    open(draft);
    next();
    await waitFor(() => expect(mocks.draw).toHaveBeenCalled());
    expect(mocks.storedPreview).toHaveBeenCalledWith(
      "/api/viewing-statements/preview?id=9&index=0",
    );
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.draw.mock.calls[0]?.[0].projects[0].previewDataUrl).toBe(picture);
  });
});

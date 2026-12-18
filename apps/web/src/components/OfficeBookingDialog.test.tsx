import type { OfficeBooking } from "@crm/domain";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OfficeBookingForm, officeCalendarLink } from "./OfficeBookingDialog";

const { mutate, toast } = vi.hoisted(() => ({ mutate: vi.fn(), toast: vi.fn() }));
vi.mock("../api/crm", () => ({
  useCrm: () => ({
    data: {
      viewer: { id: "a", name: "Szilágyi László" },
      team: [
        { id: "a", name: "Szilágyi László" },
        { id: "b", name: "Szilágyi Tünde" },
      ],
    },
  }),
}));
vi.mock("../api/office-bookings", () => ({
  useOfficeAction: () => ({ mutate, isPending: false }),
  useOfficeBooking: () => ({}),
}));
vi.mock("./Toast", () => ({ useToast: () => toast }));
beforeEach(() => vi.clearAllMocks());
const sample: OfficeBooking = {
  id: "booking",
  organizerId: "a",
  room: "sofa",
  kind: "own",
  localStart: "2030-01-07T09:00",
  localEnd: "2030-01-07T10:00",
  startAt: "2030-01-07T08:00:00Z",
  endAt: "2030-01-07T09:00:00Z",
  topic: "Szerződés",
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  participants: [{ id: "a", name: "Szilágyi László", response: "accepted" }],
  proposals: [],
  state: "confirmed",
  revision: 1,
  createdAt: "",
  updatedAt: "",
};
describe("irodafoglalási űrlap", () => {
  it("az eszköznaptárhoz megnyitási módot kér a változatlan eseményazonosítóval", () => {
    expect(officeCalendarLink(sample, "apple")).toBe(
      "/api/office-bookings/booking/calendar?target=apple&open=1",
    );
  });
  it("a külön tárgy az ügyfélnév után jelenik meg, és a hosszabb témával együtt mentődik", () => {
    render(<OfficeBookingForm start="2030-01-07T09:00" onSaved={() => {}} />);
    const customer = screen.getByLabelText("Ügyfél neve");
    const subject = screen.getByLabelText("Tárgy");
    const topic = screen.getByLabelText("Találkozó típusa *");
    expect(
      customer.compareDocumentPosition(subject) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(subject.compareDocumentPosition(topic) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(customer, { target: { value: "Kovács Anna" } });
    fireEvent.change(subject, { target: { value: "Szerződés egyeztetése" } });
    fireEvent.change(topic, {
      target: { value: "A szerződés részletes átbeszélése az ügyféllel." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Foglalás rögzítése" }));
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({
      customerName: "Kovács Anna",
      subject: "Szerződés egyeztetése",
      topic: "A szerződés részletes átbeszélése az ügyféllel.",
    });
  });
  it("szerkesztéskor betölti és külön módosítja a tárgyat", () => {
    render(<OfficeBookingForm booking={{ ...sample, subject: "Régi tárgy" }} onSaved={() => {}} />);
    expect(screen.getByLabelText("Tárgy")).toHaveValue("Régi tárgy");
    fireEvent.change(screen.getByLabelText("Tárgy"), { target: { value: "Új tárgy" } });
    fireEvent.click(screen.getByRole("button", { name: "Módosítás mentése" }));
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({
      subject: "Új tárgy",
      topic: sample.topic,
      revision: sample.revision,
    });
  });
  it("saját foglalás: kötelező szabad szöveg, opcionális ügyféladatok", () => {
    render(<OfficeBookingForm start="2030-01-07T09:00" onSaved={() => {}} />);
    expect(screen.getByLabelText("Találkozó típusa *")).toBeRequired();
    expect(screen.getByLabelText("Ügyfél neve")).not.toBeRequired();
    expect(screen.getByLabelText("Ügyfél neve").closest("details")).toBeNull();
    expect(screen.getByLabelText("Telefonszám")).not.toBeRequired();
    expect(screen.getByLabelText("E-mail-cím")).not.toBeRequired();
    fireEvent.change(screen.getByLabelText("Találkozó típusa *"), {
      target: { value: "Foglalózás" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Foglalás rögzítése" }));
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({
      kind: "own",
      topic: "Foglalózás",
      participantIds: [],
      room: "sofa",
    });
  });
  it("közös foglalás: teljes nevek és kötelező ügyfél/téma", () => {
    render(<OfficeBookingForm start="2030-01-07T09:00" onSaved={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Közös időpont" }));
    expect(screen.getByLabelText("Ügyfél neve *")).toBeRequired();
    expect(screen.getByLabelText("Milyen ügyben érkezik, mi a téma? *")).toBeRequired();
    fireEvent.click(screen.getByLabelText("Szilágyi Tünde"));
    fireEvent.change(screen.getByLabelText("Ügyfél neve *"), { target: { value: "Kovács Péter" } });
    fireEvent.change(screen.getByLabelText("Milyen ügyben érkezik, mi a téma? *"), {
      target: { value: "Demó" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Időpontkérés küldése" }));
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({
      kind: "shared",
      customerName: "Kovács Péter",
      topic: "Demó",
      participantIds: ["b"],
    });
  });
  it("háttérfrissítés nem emelheti a nyitott szerkesztő verzióját", () => {
    const onSaved = vi.fn();
    const view = render(<OfficeBookingForm booking={sample} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Találkozó típusa *"), {
      target: { value: "Saját piszkozat" },
    });
    view.rerender(
      <OfficeBookingForm
        booking={{ ...sample, revision: 2, topic: "Másik szerkesztés" }}
        onSaved={onSaved}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Módosítás mentése" }));
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({ revision: 1, topic: "Saját piszkozat" });
  });
  it("időpontjavaslat betöltése annak időtartamát tartja meg", () => {
    render(
      <OfficeBookingForm
        booking={sample}
        proposal={{
          userId: "b",
          name: "Szilágyi Tünde",
          room: "meeting",
          localStart: "2030-01-07T11:00",
          localEnd: "2030-01-07T13:00",
        }}
        onSaved={() => {}}
      />,
    );
    expect(screen.getByLabelText("Időtartam (perc) *")).toHaveValue(120);
    expect(screen.getByRole("button", { name: /Tárgyaló/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

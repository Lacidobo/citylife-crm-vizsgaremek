import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveContactButton } from "./SaveContactButton";

const { saveBlob, toast } = vi.hoisted(() => ({ saveBlob: vi.fn(), toast: vi.fn() }));
vi.mock("../lib/files", () => ({ saveBlob }));
vi.mock("./Toast", () => ({ useToast: () => toast }));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
});
beforeEach(() => {
  saveBlob.mockReset();
  toast.mockReset();
});
async function downloadedText() {
  const [file] = saveBlob.mock.calls[0]!;
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(file);
  });
}
function open() {
  fireEvent.click(screen.getByRole("button", { name: "Névjegy mentése" }));
}
function download() {
  fireEvent.click(screen.getByRole("button", { name: "Névjegy letöltése" }));
}

describe("névjegy mezőinek ellenőrzése", () => {
  it("előnézet és jóváhagyás után ment, külön névmezőkkel és mobil címkével", async () => {
    render(
      <SaveContactButton
        contact={{ name: "Dr.Kelemen György", phone: "+36301234567", email: "gyorgy@example.test" }}
      />,
    );
    open();
    expect(saveBlob).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Névelőtag")).toHaveValue("Dr.");
    expect(screen.getByLabelText("Családnév")).toHaveValue("Kelemen");
    expect(screen.getByLabelText("Utónév")).toHaveValue("György");
    expect(screen.getByLabelText("Telefonszám típusa")).toHaveValue("cell");
    download();
    expect(saveBlob).toHaveBeenCalledTimes(1);
    expect(saveBlob.mock.calls[0]![1]).toBe("Dr_Kelemen_Gyorgy.vcf");
    const text = await downloadedText();
    expect(text).toContain("FN:Dr. Kelemen György\r\n");
    expect(text).toContain("N:Kelemen;György;;Dr.;\r\n");
    expect(text).toContain("TEL;TYPE=CELL:+36301234567\r\n");
    expect(text).toContain("EMAIL;TYPE=INTERNET:gyorgy@example.test\r\n");
    expect(text).not.toContain("VOICE");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("összetett név, névelőtag és telefontípus javítható; az eredeti karton változatlan", async () => {
    const contact = { name: "Kiss Nagy Anna Mária", phone: "+3652123456" };
    render(<SaveContactButton contact={contact} />);
    open();
    fireEvent.change(screen.getByLabelText("Családnév"), { target: { value: "Kiss Nagy" } });
    fireEvent.change(screen.getByLabelText("Utónév"), { target: { value: "Anna Mária" } });
    fireEvent.change(screen.getByLabelText("Telefonszám típusa"), { target: { value: "work" } });
    download();
    const text = await downloadedText();
    expect(text).toContain("N:Kiss Nagy;Anna Mária;;;\r\n");
    expect(text).toContain("TEL;TYPE=WORK:+3652123456\r\n");
    expect(contact).toEqual({ name: "Kiss Nagy Anna Mária", phone: "+3652123456" });
  });
  it("megszakításkor nincs letöltés, újranyitás az aktuális kartonból tölt elő", () => {
    const { rerender } = render(<SaveContactButton contact={{ name: "Kovács Anna" }} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Mégsem" }));
    expect(saveBlob).not.toHaveBeenCalled();
    rerender(<SaveContactButton contact={{ name: "Nagy Éva" }} />);
    open();
    expect(screen.getByLabelText("Családnév")).toHaveValue("Nagy");
    expect(screen.getByLabelText("Utónév")).toHaveValue("Éva");
  });
  it("üres névmezőket nem ment", () => {
    render(<SaveContactButton contact={{ name: "Anna" }} />);
    open();
    fireEvent.change(screen.getByLabelText("Utónév"), { target: { value: "" } });
    download();
    expect(saveBlob).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Adj meg családnevet vagy utónevet.");
  });
  it("mentési hiba az ellenőrző ablakban marad, az adatok megőrzésével", () => {
    saveBlob.mockImplementation(() => {
      throw new Error("download failed");
    });
    render(<SaveContactButton contact={{ name: "Anna" }} />);
    open();
    download();
    expect(screen.getByRole("alert")).toHaveTextContent("A névjegy mentése nem sikerült.");
    expect(screen.getByLabelText("Utónév")).toHaveValue("Anna");
  });
});

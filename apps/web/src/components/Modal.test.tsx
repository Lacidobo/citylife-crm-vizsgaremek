import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Modal, ModalCancel } from "./Modal";

beforeAll(() => {
  // A jsdom nem valósítja meg a <dialog> modális megnyitását.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

function Harness({ dirty, onClose }: { dirty: boolean; onClose: () => void }) {
  const [text, setText] = useState("");
  return (
    <Modal open title="Teszt" dirty={dirty} onClose={onClose} footer={<ModalCancel />}>
      <input aria-label="mező" value={text} onChange={(event) => setText(event.target.value)} />
    </Modal>
  );
}

describe("Modal: nem mentett módosítások", () => {
  it("módosítás nélkül azonnal bezár", () => {
    const onClose = vi.fn();
    render(<Harness dirty={false} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Mégse", hidden: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("módosítással a Mégse és az X előbb rákérdez, és a Maradok nem zár", () => {
    const onClose = vi.fn();
    render(<Harness dirty onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Mégse", hidden: true }));
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByText("Nem mentett módosításaid vannak. Biztosan bezárod?"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Maradok", hidden: true }));
    expect(
      screen.queryByText("Nem mentett módosításaid vannak. Biztosan bezárod?"),
    ).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Bezárás", hidden: true }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a „Bezárás mentés nélkül” gomb ténylegesen bezár", () => {
    const onClose = vi.fn();
    render(<Harness dirty onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Mégse", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "Bezárás mentés nélkül", hidden: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

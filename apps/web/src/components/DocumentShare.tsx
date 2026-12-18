// Nyilatkozat és foglaló okirat megosztása: közös az Dokumentumok oldalon és az ügyfélkartonon.
import { Mail, Share2 } from "lucide-react";
import { useState } from "react";
import { documentPdfPath, useStatementShare } from "../api/modules";
import type { CommitmentDocument, Statement } from "../api/types";
import { canShareFile, saveBlob, shareFile } from "../lib/files";
import { dateTime } from "../lib/format";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

/** A foglaló okirat PDF-je fájlként a rendszer megosztólapján; ha ez nem megy, letöltődik. */
export function CommitmentShareButton({ document }: { document: CommitmentDocument }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const share = async () => {
    setBusy(true);
    try {
      const response = await fetch(documentPdfPath("commitment", document.id), {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("A PDF letöltése nem sikerült.");
      const fileName = `foglalo-okirat-${document.id}.pdf`;
      const file = new File([await response.blob()], fileName, { type: "application/pdf" });
      if (canShareFile(file)) {
        await shareFile(file, "Foglaló okirat");
      } else {
        saveBlob(file, fileName);
        toast("A PDF letöltődött.");
      }
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "A megosztás nem sikerült.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className="btn btn-sm" disabled={busy} onClick={share}>
      <Share2 size={14} /> {busy ? "…" : "Megosztás"}
    </button>
  );
}

/** Nyilatkozat küldése az ügyfélnek (a régi shareWithCustomer): a PDF fájlként megy, a címzettet előbb megerősítjük. */
export function ShareDialog({ statement, onClose }: { statement: Statement; onClose: () => void }) {
  const share = useStatementShare();
  const toast = useToast();
  const [email, setEmail] = useState(statement.customerEmail);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const recipient = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      toast("Ellenőrizd a címzett e-mail-címét.", "error");
      return;
    }
    if (!window.confirm(`A dokumentumot ennek a címzettnek készíted elő: ${recipient}. Folytatod?`))
      return;
    setBusy(true);
    try {
      // A PDF csak a CRM-be belépett munkamenettel érhető el, ezért fájlként adjuk tovább, nem hivatkozásként.
      const response = await fetch(documentPdfPath("statement", statement.id), {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("A PDF nem tölthető le.");
      const file = new File([await response.blob()], `${statement.documentId}.pdf`, {
        type: "application/pdf",
      });
      let mode: "native_share" | "mail_draft";
      if (canShareFile(file)) {
        mode = "native_share";
        await navigator.clipboard?.writeText(recipient).catch(() => undefined);
        await navigator.share({
          files: [file],
          title: statement.documentId,
          text: `Címzett: ${recipient}\nA címzett e-mail-címe a vágólapra került.`,
        });
      } else {
        mode = "mail_draft";
        saveBlob(file, file.name);
        window.location.href = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent("City Life megtekintési nyilatkozat")}&body=${encodeURIComponent("A PDF letöltődött. Kérlek, csatold ehhez az e-mailhez.")}`;
      }
      await share.mutateAsync({ id: statement.id, recipientEmail: recipient, mode });
      toast(
        mode === "native_share"
          ? "A megosztás naplózva."
          : "A PDF letöltődött, a levelező megnyílt — csatold a fájlt a levélhez.",
      );
      onClose();
    } catch (cause) {
      // A megosztólap megszakítása nem hiba, és nem naplózzuk megosztásként.
      if ((cause as Error)?.name !== "AbortError")
        toast(cause instanceof Error ? cause.message : "A megosztás nem sikerült.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      narrow
      title="Nyilatkozat küldése az ügyfélnek"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Mégse
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || share.isPending}
            onClick={submit}
          >
            <Mail size={15} /> {busy ? "Előkészítés…" : "Küldés ügyfélnek"}
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span className="field-label">Címzett e-mail-címe *</span>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="ugyfel@example.com"
          />
        </label>
        <p className="field-hint">
          Telefonon a rendszer megosztólapja nyílik meg a PDF-fel, a címzett e-mail-címe pedig a
          vágólapra kerül. Számítógépen a PDF letöltődik, és megnyílik a levelező, amelyhez a fájlt
          csatolni kell. Az ügyfélnek nem küldünk semmit automatikusan; a megosztás tényét a
          rendszer naplózza. Utolsó módosítás: {dateTime(statement.updatedAt)}.
        </p>
      </div>
    </Modal>
  );
}

// Egyedi City Life Ajánlat PDF-előnézete (fantom vagy Fresh Meat ingatlanról): mentés és megosztás.
import { Download, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { canShareFile, saveBlob, shareFile } from "../lib/files";
import { buildOfferPdf, type OfferPdf, type PhantomOffer } from "../lib/offer-pdf";
import { Modal } from "./Modal";

export function OfferPdfDialog({
  code,
  offer: given,
  onClose,
}: {
  /** Fantom ajánlati kód: az ajánlatot a szerverről töltjük. */
  code?: string;
  /** Kész ajánlat (például a Fresh Meat szerver által összeállított). */
  offer?: PhantomOffer;
  onClose: () => void;
}) {
  const [pdf, setPdf] = useState<OfferPdf | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setPdf(null);
    setError("");
    (async () => {
      try {
        const offer =
          given ??
          (
            await api<{ offer: PhantomOffer }>(
              `/api/phantom-properties/offer?code=${encodeURIComponent(code ?? "")}`,
            )
          ).offer;
        const built = await buildOfferPdf(offer);
        if (cancelled) return;
        setPdf(built);
        setFile(new File([built.blob], built.fileName, { type: "application/pdf" }));
      } catch (cause) {
        if (!cancelled)
          setError(cause instanceof Error ? cause.message : "Az ajánlati PDF nem készíthető el.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, given]);

  async function share() {
    if (!file) return;
    try {
      await shareFile(file, "Egyedi City Life Ajánlat");
    } catch {
      setError("A PDF megosztása nem sikerült. A PDF mentése továbbra is használható.");
    }
  }

  return (
    <Modal
      open
      title="Egyedi City Life Ajánlat"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Bezárás
          </button>
          {file && canShareFile(file) ? (
            <button type="button" className="btn" onClick={() => void share()}>
              <Share2 size={16} /> Megosztás / Küldés
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!pdf}
            onClick={() => pdf && saveBlob(pdf.blob, pdf.fileName)}
          >
            <Download size={16} /> PDF mentése
          </button>
        </>
      }
    >
      {error ? (
        <p className="notice notice-danger" role="alert">
          {error}
        </p>
      ) : null}
      {pdf ? (
        <div className="pdf-preview-pages offer-preview">
          <img src={pdf.previewDataUrl} alt="Az Egyedi City Life Ajánlat PDF előnézete" />
        </div>
      ) : error ? null : (
        <p className="muted">Az ajánlati PDF készül…</p>
      )}
    </Modal>
  );
}

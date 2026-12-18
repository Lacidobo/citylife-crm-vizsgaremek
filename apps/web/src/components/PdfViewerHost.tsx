import { X } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { closePdf, currentPdf, subscribePdfViewer } from "../lib/pdf-viewer";

/** Teljes képernyős PDF-nézegető; az alkalmazás gyökerében egyszer kell megjeleníteni. */
export function PdfViewerHost() {
  const pdf = useSyncExternalStore(subscribePdfViewer, currentPdf, currentPdf);

  useEffect(() => {
    if (!pdf) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePdf();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [pdf]);

  if (!pdf) return null;
  return (
    <div className="pdf-viewer" role="dialog" aria-modal="true" aria-label={pdf.title}>
      <header>
        <strong>{pdf.title}</strong>
        <button type="button" className="btn" onClick={closePdf}>
          <X size={18} /> Bezárás
        </button>
      </header>
      <iframe src={pdf.url} title={pdf.title} />
    </div>
  );
}

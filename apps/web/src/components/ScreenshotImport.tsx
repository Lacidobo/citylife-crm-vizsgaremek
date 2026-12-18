// Ügyfél-előnézet SMS/iMessage képernyőképekből: a szerver (OpenAI látás) csak javaslatot ad, az űrlapot
// a felhasználó ellenőrzi és menti. Ügyféladat ebben a lépésben nem kerül az adatbázisba.
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ImageUp, ScanText, X } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../api/client";

const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

export type ExtractionField =
  | "name"
  | "phone"
  | "email"
  | "address"
  | "requirements"
  | "propertyType"
  | "city"
  | "district"
  | "minBudget"
  | "maxBudget"
  | "minArea"
  | "roomCount";

export interface Extraction extends Record<ExtractionField, string> {
  confidence: Record<ExtractionField, string>;
  warnings: string[];
  processedImages: number;
}

interface Capabilities {
  configured: boolean;
}

interface Picked {
  file: File;
  url: string;
}

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("A kép nem tölthető be."));
    reader.readAsDataURL(file);
  });

export function ScreenshotImport({ onExtracted }: { onExtracted: (result: Extraction) => void }) {
  const capabilities = useQuery({
    queryKey: ["customer-screenshot"],
    queryFn: () => api<Capabilities>("/api/customer-screenshot"),
    staleTime: 5 * 60_000,
  });
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);

  function choose(files: FileList | null) {
    setError("");
    setWarnings([]);
    const list = [...(files ?? [])];
    if (!list.length) return;
    if (list.length > MAX_IMAGES) {
      setError("Legfeljebb hat képet válassz.");
      return;
    }
    if (list.some((file) => !TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES)) {
      setError(
        "Legfeljebb hat PNG-, JPEG- vagy WebP-képet válassz, képenként maximum 8 MB mérettel.",
      );
      return;
    }
    if (list.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) {
      setError("A képek együttes mérete legfeljebb 12 MB lehet.");
      return;
    }
    for (const item of picked) URL.revokeObjectURL(item.url);
    setPicked(list.map((file) => ({ file, url: URL.createObjectURL(file) })));
  }

  function clear() {
    for (const item of picked) URL.revokeObjectURL(item.url);
    setPicked([]);
    setWarnings([]);
    setError("");
    if (input.current) input.current.value = "";
  }

  async function extract() {
    setBusy(true);
    setError("");
    setWarnings([]);
    try {
      const images = await Promise.all(picked.map((item) => readDataUrl(item.file)));
      const result = await api<Extraction>("/api/customer-screenshot", { body: { images } });
      setWarnings(result.warnings);
      onExtracted(result);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `${cause.message.replace(/\s*Ügyféladat nem lett mentve\.?$/, "")} Ügyféladat nem lett mentve.`
          : "A képek feldolgozása nem sikerült. Ügyféladat nem lett mentve.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (capabilities.data && !capabilities.data.configured) {
    return (
      <p className="notice">
        <ScanText size={18} /> A képfelismeréshez még nincs beállítva az adminisztrátori
        OpenAI-kulcs.
      </p>
    );
  }

  return (
    <section className="card card-pad stack" aria-labelledby="kepernyokep">
      <div className="section-head">
        <h2 id="kepernyokep">Kitöltés képernyőképekből</h2>
        <span className="muted">PNG, JPEG vagy WebP · legfeljebb hat kép · 8 MB/kép</span>
      </div>
      <p className="muted">
        Válaszd ki az ügyféllel folytatott SMS- vagy iMessage-beszélgetés képernyőképeit. A
        felismert adatok az űrlapba kerülnek; mentés előtt ellenőrizd őket.
      </p>
      <input
        ref={input}
        type="file"
        accept={TYPES.join(",")}
        multiple
        hidden
        onChange={(event) => choose(event.target.files)}
      />
      {picked.length ? (
        <div className="screenshot-strip">
          {picked.map((item) => (
            <img key={item.url} src={item.url} alt={item.file.name} />
          ))}
        </div>
      ) : null}
      <div className="row-wrap">
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          <ImageUp size={16} /> {picked.length ? "Másik képek" : "Képernyőképek kiválasztása"}
        </button>
        {picked.length ? (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void extract()}
            >
              <ScanText size={16} /> {busy ? "Előnézet készítése…" : "Adatok kiolvasása"}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={clear}>
              <X size={16} /> Képek törlése
            </button>
          </>
        ) : null}
      </div>
      {error ? (
        <p className="notice notice-danger" role="alert">
          <AlertTriangle size={18} /> {error}
        </p>
      ) : null}
      {warnings.length ? (
        <div className="notice" role="status">
          <AlertTriangle size={18} />
          <ul className="plain-list">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

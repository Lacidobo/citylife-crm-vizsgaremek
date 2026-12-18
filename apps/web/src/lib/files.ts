import { openPdf } from "./pdf-viewer";

// Böngészős fájlkezelés: letöltés mentésként és megosztás (iOS/Android megosztólap), ha az eszköz tudja.

/** A blob letöltése a megadott fájlnévvel. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Megosztható-e fájl a rendszer megosztólapján. */
export function canShareFile(file: File): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  return typeof navigator.canShare !== "function" || navigator.canShare({ files: [file] });
}

/**
 * Megosztás a rendszer megosztólapján; ha az eszköz nem tud fájlt megosztani, új lapon nyitja meg.
 * Visszaadja, hogy a felhasználó megszakította-e.
 */
export async function shareFile(
  file: File,
  title: string,
): Promise<"shared" | "opened" | "cancelled"> {
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(file);
  openPdf(url, title);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "opened";
}

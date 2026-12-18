// A régi rendszer alkalmazáson belüli PDF-nézegetője: egyetlen, teljes képernyős `iframe` a CRM-en belül.
import { shouldUseInAppPdfViewer } from "./pwa";

export interface OpenPdf {
  url: string;
  title: string;
}

let current: OpenPdf | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

export const subscribePdfViewer = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const currentPdf = () => current;

export function closePdf() {
  current = null;
  emit();
}

/** PDF megnyitása: iPhone-on és telepített alkalmazásban a nézegetőben, egyébként új lapon. */
export function openPdf(url: string, title = "PDF") {
  if (shouldUseInAppPdfViewer()) {
    current = { url, title };
    emit();
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Hivatkozás-kattintás: nézegetős módban megszakítja a böngésző saját navigációját. */
export function handlePdfLinkClick(
  event: { preventDefault: () => void },
  url: string,
  title?: string,
) {
  if (!shouldUseInAppPdfViewer()) return;
  event.preventDefault();
  openPdf(url, title);
}

// Eszközfelismerés a telepíthető alkalmazáshoz (Főképernyőre kitett CRM) és a PDF-nézegetőhöz.

/** iPhone / iPad / iPod, az iPadOS-t is beleértve (az asztali Safarinak álcázza magát). */
export function isIosDevice(
  userAgent = navigator.userAgent,
  touchPoints = navigator.maxTouchPoints,
) {
  return /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && touchPoints > 1);
}

/** A CRM Főképernyőről / telepített alkalmazásként fut-e (önálló ablak). */
export function isStandaloneApp(): boolean {
  const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  const displayMode =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  return iosStandalone || displayMode;
}

/**
 * iPhone-on, vagy Főképernyőről indított alkalmazásban az új lap nem nyílik meg megbízhatóan,
 * ezért a PDF-et az alkalmazáson belül, teljes képernyős nézegetőben mutatjuk.
 */
export function shouldUseInAppPdfViewer(): boolean {
  return isIosDevice() || isStandaloneApp();
}

/** iPhone-on a push csak a Főképernyőre kitett alkalmazásban érhető el. */
export function needsHomeScreenForPush(): boolean {
  return isIosDevice() && !isStandaloneApp();
}

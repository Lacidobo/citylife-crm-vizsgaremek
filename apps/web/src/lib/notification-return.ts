/** Only an actual return to the app counts, not ordinary focus or CRM route changes. */
export function listenForCrmReturn(
  onReturn: () => void,
  page: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> = document,
  browser: Pick<Window, "addEventListener" | "removeEventListener"> = window,
) {
  let away = page.visibilityState === "hidden";
  const leave = () => {
    away = true;
  };
  const resume = () => {
    if (!away || page.visibilityState !== "visible") return;
    away = false;
    onReturn();
  };
  const visibility = () => {
    if (page.visibilityState === "hidden") leave();
    else resume();
  };
  page.addEventListener("visibilitychange", visibility);
  browser.addEventListener("pagehide", leave);
  browser.addEventListener("pageshow", resume);
  browser.addEventListener("focus", resume);
  return () => {
    page.removeEventListener("visibilitychange", visibility);
    browser.removeEventListener("pagehide", leave);
    browser.removeEventListener("pageshow", resume);
    browser.removeEventListener("focus", resume);
  };
}

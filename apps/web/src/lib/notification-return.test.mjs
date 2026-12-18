import assert from "node:assert/strict";
import { test } from "node:test";
import { listenForCrmReturn } from "./notification-return.ts";

function fixture() {
  const page = new EventTarget();
  page.visibilityState = "visible";
  const browser = new EventTarget();
  let count = 0;
  const stop = listenForCrmReturn(() => count++, page, browser);
  const visibility = (value) => {
    page.visibilityState = value;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  return { page, browser, visibility, stop, count: () => count };
}

test("each hidden/visible cycle counts once despite duplicate focus/pageshow events", () => {
  const f = fixture();
  for (let visit = 1; visit <= 3; visit++) {
    f.visibility("hidden");
    f.browser.dispatchEvent(new Event("focus"));
    assert.equal(f.count(), visit - 1);
    f.visibility("visible");
    f.browser.dispatchEvent(new Event("focus"));
    f.browser.dispatchEvent(new Event("pageshow"));
    assert.equal(f.count(), visit);
  }
  f.stop();
});

test("pagehide/pageshow restores a cached page without a visibility change", () => {
  const f = fixture();
  f.browser.dispatchEvent(new Event("pagehide"));
  f.browser.dispatchEvent(new Event("pageshow"));
  assert.equal(f.count(), 1);
  f.stop();
});

test("ordinary focus and visible events do not count as returning", () => {
  const f = fixture();
  f.browser.dispatchEvent(new Event("focus"));
  f.browser.dispatchEvent(new Event("pageshow"));
  f.visibility("visible");
  assert.equal(f.count(), 0);
  f.stop();
});

test("unmount removes all listeners", () => {
  const f = fixture();
  f.stop();
  f.visibility("hidden");
  f.visibility("visible");
  f.browser.dispatchEvent(new Event("pagehide"));
  f.browser.dispatchEvent(new Event("pageshow"));
  assert.equal(f.count(), 0);
});

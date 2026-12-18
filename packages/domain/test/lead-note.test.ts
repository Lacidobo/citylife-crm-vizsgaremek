import { describe, expect, it } from "vitest";
import { canEditHistoryNote } from "../src/lead-note";

describe("bejegyzés szerkesztési joga", () => {
  it("a kézi bejegyzés kizárólag a szerzőé", () => {
    expect(canEditHistoryNote({ actorId: "u1", origin: "manual" }, "u1")).toBe(true);
    expect(canEditHistoryNote({ actorId: "u1", origin: "manual" }, "admin")).toBe(false);
    expect(canEditHistoryNote({ actorId: "u1", origin: "system" }, "u1")).toBe(false);
    expect(canEditHistoryNote({ actorId: "", origin: "manual" }, "")).toBe(false);
  });
});

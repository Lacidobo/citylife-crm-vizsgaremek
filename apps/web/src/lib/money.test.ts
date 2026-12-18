import { describe, expect, it } from "vitest";
import { displayMoney, sanitizeHuf, sanitizeMillions } from "./money";

describe("money", () => {
  it("Ft: csak számjegyek, ezres tagolással jelenik meg", () => {
    expect(sanitizeHuf("45 000 000 Ft")).toBe("45000000");
    expect(sanitizeHuf("abc")).toBe("");
    expect(displayMoney("45000000", "huf")).toBe("45 000 000");
  });
  it("millió: egy tizedeselválasztó, két tizedes, ponttal tárolva", () => {
    expect(sanitizeMillions("49,9")).toBe("49.9");
    expect(sanitizeMillions("1.2.3")).toBe("1.23");
    expect(sanitizeMillions("12,345")).toBe("12.34");
    expect(sanitizeMillions("ab5")).toBe("5");
    expect(displayMoney("49.9", "million")).toBe("49,9");
  });
});

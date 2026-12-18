import { describe, expect, it } from "vitest";
import { senderEmailOf, senderFor } from "../src/offer-mail";

describe("céges feladói cím", () => {
  it("csak céges címet fogad el és normalizálja", () => {
    expect(senderEmailOf("  Anna@City-Life.hu ")).toBe("anna@city-life.hu");
    expect(senderEmailOf("")).toBe("");
    for (const value of [
      "anna@gmail.com",
      "anna@city-life.hu.evil.test",
      "a\r\nb@city-life.hu",
      null,
      1,
    ]) {
      expect(senderEmailOf(value)).toBeNull();
    }
  });

  it("az admin által mentett cím felülírja a régi térképet és a belépési címet", () => {
    const viewer = { id: "anna", email: "login@city-life.hu", senderEmail: "Anna@City-Life.hu" };
    expect(senderFor(viewer, '{"anna":"legacy@city-life.hu"}')).toBe("anna@city-life.hu");
    expect(senderFor(viewer, "hibás JSON")).toBe("anna@city-life.hu");
    expect(senderFor({ ...viewer, senderEmail: "anna@gmail.com" }, undefined)).toBeNull();
  });

  it("üres mezőnél megőrzi a korábbi feladóválasztást", () => {
    const viewer = { id: "anna", email: "login@city-life.hu", senderEmail: "" };
    expect(senderFor(viewer, '{"anna":"legacy@city-life.hu"}')).toBe("legacy@city-life.hu");
    expect(senderFor(viewer, undefined)).toBe("login@city-life.hu");
    expect(senderFor({ ...viewer, email: "anna@gmail.com" }, undefined)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { greeting } from "./greeting";

describe("irányítópult köszöntés", () => {
  it("a főnök Boss, a munkatársak ahogy hívják őket", () => {
    expect(greeting("szilagyi-laszlo", "Szilágyi László")).toBe("Hello BOSS!");
    expect(greeting("szilagyi-laszlo-jr", "Szilágyi László jr.")).toBe("Hello Laci!");
    expect(greeting("x", "Szilágyi-Varga Anna")).toBe("Hello Panni!");
    expect(greeting("x", "Szilágyi Tünde")).toBe("Hello Tündi!");
  });
  it("ismeretlen név: keresztnév", () => {
    expect(greeting("x", "Kiss Béla")).toBe("Hello Béla!");
  });
});

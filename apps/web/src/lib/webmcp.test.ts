import { afterEach, describe, expect, it, vi } from "vitest";
import { createCustomerTool } from "./webmcp";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WebMCP create_customer", () => {
  it("a régi sémát adja, és csak a megengedett mezőket küldi", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ success: true, id: 5 }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const created = vi.fn();
    const tool = createCustomerTool(created);
    expect(tool.inputSchema.required).toEqual(["name", "phone"]);
    await tool.execute({ name: "Nagy Éva", phone: "+36301112222", ownerId: "anna", extra: "x" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/customers");
    expect(JSON.parse(String(init.body))).toEqual({
      name: "Nagy Éva",
      phone: "+36301112222",
      email: "",
      note: "",
      owner_id: "anna",
    });
    expect(created).toHaveBeenCalledWith({ success: true, id: 5 });
  });

  it("a szerver hibaüzenetét adja tovább", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Ez az ügyfél már szerepel a CRM-ben." }), {
            status: 409,
          }),
      ),
    );
    await expect(createCustomerTool(() => {}).execute({ name: "A", phone: "1" })).rejects.toThrow(
      "Ez az ügyfél már szerepel a CRM-ben.",
    );
  });
});

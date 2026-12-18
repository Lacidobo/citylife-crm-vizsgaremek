import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, resetAll } from "./helpers";

beforeEach(resetAll);
afterEach(() => vi.restoreAllMocks());

const pngBytes = [
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0,
];
const png = `data:image/png;base64,${btoa(String.fromCharCode(...pngBytes))}`;
const key = { OPENAI_API_KEY: "sk-test" };
const shot = (body: unknown, env: Record<string, unknown> = key, user = "sales1") =>
  call("/api/customer-screenshot", user, { body: body as Record<string, unknown>, env });

const modelOutput = (over: Record<string, unknown> = {}) => ({
  name: "Kiss Árpád",
  phone: "+36301234567",
  email: "",
  address: "",
  requirements: "3 szobás lakás",
  propertyType: "Lakás",
  city: "Debrecen",
  district: "",
  minBudget: "30,5",
  maxBudget: "45",
  minArea: "",
  roomCount: "3",
  confidence: Object.fromEntries(
    [
      "name",
      "phone",
      "email",
      "address",
      "requirements",
      "propertyType",
      "city",
      "district",
      "minBudget",
      "maxBudget",
      "minArea",
      "roomCount",
    ].map((k) => [k, "medium"]),
  ),
  warnings: ["Ellenőrizd a számot"],
  ...over,
});
const mockOpenAi = (output: unknown, init: ResponseInit = {}) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      Response.json({ status: "completed", output_text: JSON.stringify(output) }, init),
    );

describe("/api/customer-screenshot", () => {
  it("GET: beállítottság és korlátok; bejelentkezés nélkül 401", async () => {
    expect(await (await call("/api/customer-screenshot", "sales1")).json()).toMatchObject({
      configured: false,
      model: "gpt-4o-mini",
      maxImages: 6,
    });
    expect(
      await (await call("/api/customer-screenshot", "sales1", { env: key })).json(),
    ).toMatchObject({ configured: true });
    expect((await call("/api/customer-screenshot", null)).status).toBe(401);
  });
  it("sikeres feldolgozás: az OpenAI csak a megengedett címre megy, a válasz validált és normalizált", async () => {
    const fetcher = mockOpenAi(modelOutput());
    const res = await shot({ images: [png, png] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      name: "Kiss Árpád",
      minBudget: "30.5",
      processedImages: 2,
      warnings: ["Ellenőrizd a számot"],
    });
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init.redirect).toBe("manual");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ model: "gpt-4o-mini", store: false });
    expect(sent.input[0].content).toHaveLength(3); // szöveg + 2 kép
  });
  it("kérés-ellenőrzések: típus, kulcs, képek száma és tartalma, méret", async () => {
    mockOpenAi(modelOutput());
    expect(
      (
        await call("/api/customer-screenshot", "sales1", {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          env: key,
        })
      ).status,
    ).toBe(415);
    const noKey = await shot({ images: [png] }, {});
    expect(noKey.status).toBe(503);
    expect(await noKey.json()).toMatchObject({ code: "vision_not_configured" });
    for (const body of [{}, { images: [] }, { images: Array(7).fill(png) }])
      expect(await (await shot(body)).json()).toMatchObject({ code: "invalid_images" });
    expect(await (await shot({ images: ["data:image/png;base64,AAAA"] })).json()).toMatchObject({
      code: "invalid_images",
    });
    const big = `data:image/png;base64,${btoa(String.fromCharCode(...pngBytes))}${"A".repeat(40)}`;
    expect((await shot({ images: [big] })).status).toBe(400);
    const broken = await call("/api/customer-screenshot", "sales1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      env: key,
    });
    expect(await broken.json()).toMatchObject({ code: "invalid_json" });
  });
  it("túl nagy törzs 413", async () => {
    const huge = JSON.stringify({ images: ["x".repeat(17 * 1024 * 1024)] });
    const res = await call("/api/customer-screenshot", "sales1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: undefined,
      env: key,
    });
    expect(res.status).toBe(400); // üres törzs
    const big = await call("/api/customer-screenshot", "sales1", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": String(huge.length) },
      env: key,
    });
    expect(big.status).toBe(413);
  });
  it.each([
    [401, 503, "vision_auth_failed"],
    [403, 503, "vision_auth_failed"],
    [429, 429, "vision_rate_limited"],
    [404, 503, "vision_model_unavailable"],
    [500, 502, "vision_failed"],
  ])("OpenAI %s → %s %s", async (upstream, status, code) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response("{}", { status: upstream }),
    );
    const res = await shot({ images: [png] });
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ code });
  });
  it("érvénytelen modellkimenet, elutasítás, átirányítás és időtúllépés elegáns hibák", async () => {
    mockOpenAi(modelOutput({ propertyType: "Palota" }));
    expect(await (await shot({ images: [png] })).json()).toMatchObject({
      code: "vision_invalid_output",
    });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ output: [{ content: [{ type: "refusal" }] }] }),
    );
    expect((await shot({ images: [png] })).status).toBe(502);
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(null, { status: 302, headers: { Location: "https://evil.example" } }),
    );
    expect(await (await shot({ images: [png] })).json()).toMatchObject({ code: "vision_failed" });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      throw Object.assign(new Error("lejárt"), { name: "TimeoutError" });
    });
    const timeout = await shot({ images: [png] });
    expect(timeout.status).toBe(504);
    expect(await timeout.json()).toMatchObject({ code: "vision_timeout" });
  });
  it("módosító kérés idegen eredetről 403 invalid_origin kóddal", async () => {
    const res = await call("/api/customer-screenshot", "sales1", {
      body: { images: [png] },
      headers: { Origin: "https://evil.example" },
      env: key,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "invalid_origin" });
  });
});

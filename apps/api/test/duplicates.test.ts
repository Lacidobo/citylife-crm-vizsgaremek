import { env } from "cloudflare:workers";
import { createDb } from "@crm/db";
import { beforeEach, describe, expect, it } from "vitest";
import { findDuplicateCustomer } from "../src/services/customers";
import { post, resetAll } from "./helpers";

beforeEach(resetAll);

async function seed(count: number) {
  const ids: number[] = [];
  for (let i = 1; i <= count; i += 1) {
    const snap = (await (
      await post("sales1", {
        action: "create_lead",
        name: i === 1 ? "Árvíztűrő Tükörfúró" : `Ügyfél ${i}`,
        phone: `+3630111${String(1000 + i)}`,
        email: `ugyfel${i}@example.test`,
      })
    ).json()) as { leads: { id: number }[] };
    ids.push(Math.max(...snap.leads.map((lead) => lead.id)));
  }
  return ids;
}

describe("duplikátum-keresés", () => {
  it("a legrégebbi ügyfelet is megtalálja, ha több oldalnyi újabb van nála", async () => {
    const ids = await seed(7);
    const db = createDb(env.DB);
    // 2 soros oldalakkal a legrégebbi (7. oldal) is elérhető: a régi 2000-es korlát itt buktatott volna.
    const byPhone = await findDuplicateCustomer(db, { phone: "+36301111001" }, undefined, 2);
    expect(byPhone.strong?.customerId).toBe(ids[0]);
    const byEmail = await findDuplicateCustomer(
      db,
      { email: "UGYFEL1@example.test " },
      undefined,
      2,
    );
    expect(byEmail.strong?.customerId).toBe(ids[0]);
  });

  it("a névegyezés ékezet- és kisbetű-független, és csak figyelmeztetés (nem erős)", async () => {
    const ids = await seed(5);
    const db = createDb(env.DB);
    const found = await findDuplicateCustomer(db, { name: "arvizturo tukorfuro" }, undefined, 2);
    expect(found.name?.customerId).toBe(ids[0]);
    expect(found.strong).toBeNull();
  });

  it("az erős és a névegyezést külön találja meg, és a szerkesztett ügyfelet kihagyja", async () => {
    const ids = await seed(5);
    const db = createDb(env.DB);
    const both = await findDuplicateCustomer(
      db,
      { name: "Ügyfél 2", phone: "+36301111005" },
      undefined,
      2,
    );
    expect(both.strong?.customerId).toBe(ids[4]);
    expect(both.name?.customerId).toBe(ids[1]);
    const except = await findDuplicateCustomer(db, { phone: "+36301111005" }, ids[4], 2);
    expect(except.strong).toBeNull();
  });

  it("nincs találat, ha senki sem egyezik", async () => {
    await seed(4);
    const none = await findDuplicateCustomer(
      createDb(env.DB),
      { name: "Senki", phone: "+36709999999", email: "senki@example.test" },
      undefined,
      2,
    );
    expect(none).toEqual({ strong: null, name: null });
  });
});

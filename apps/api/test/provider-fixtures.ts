import { env } from "cloudflare:workers";
import type { ServiceProvider, StatementProvider } from "@crm/domain";

export const TEST_SERVICE_PROVIDER: ServiceProvider = {
  legalForm: "ev",
  legalName: "Eladó Egy",
  address: "4025 Debrecen, Példa utca 1.",
  taxNumber: "12345678-1-09",
  registrationNumber: "12345678",
  statisticalNumber: "12345678683123109",
  registeredAt: "2020-01-01",
  state: "Működő",
  addressEffectiveFrom: "2020-01-01",
  privacyUrl: "https://city-life.hu/adatvedelem/elado-egy-ev/",
};

export const TEST_STATEMENT_PROVIDER: StatementProvider = {
  ...TEST_SERVICE_PROVIDER,
  userId: "sales1",
  contactName: "Eladó Egy",
  email: "sales1@city-life.hu",
  phone: "+36301112222",
};

export async function seedTestProvider() {
  await env.DB.prepare(
    "UPDATE crm_users SET service_provider_json=?,sender_email=?,official_phone=? WHERE id='sales1'",
  )
    .bind(
      JSON.stringify(TEST_SERVICE_PROVIDER),
      TEST_STATEMENT_PROVIDER.email,
      TEST_STATEMENT_PROVIDER.phone,
    )
    .run();
}

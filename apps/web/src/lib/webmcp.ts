// WebMCP: a böngészőben futó AI-asszisztens (document.modelContext) számára regisztrált CRM-eszköz.
// A régi felülettel azonos `create_customer` eszköz; a hívás a /api/customers végpontot használja, amely
// érvényes telefonszámot vár, és duplikátumot sosem ír felül.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { crmKey } from "../api/crm";

interface ModelContext {
  registerTool: (tool: Record<string, unknown>, options?: { signal?: AbortSignal }) => unknown;
}

const clean = (input: unknown) => {
  const value = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return {
    name: String(value.name ?? ""),
    phone: String(value.phone ?? ""),
    email: String(value.email ?? ""),
    note: String(value.note ?? ""),
    owner_id: String(value.owner_id ?? value.ownerId ?? ""),
  };
};

export function createCustomerTool(onCreated: (result: unknown) => void) {
  return {
    name: "create_customer",
    title: "Új ügyfél létrehozása a City Life Ügyfélfolyamatban",
    description:
      "Hozz létre egy új ügyfélkartont a City Life Ügyfélfolyamatban. Csak akkor használd, ha a felhasználó kifejezetten ügyfél rögzítését kéri. A művelet valódi ügyfélrekordot hoz létre, ezért a végrehajtás előtt ellenőrizd a megadott nevet és telefonszámot.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Az ügyfél teljes neve." },
        phone: { type: "string", description: "Telefonszám, például +36301234567." },
        email: { type: "string", description: "Opcionális e-mail-cím." },
        note: { type: "string", description: "Opcionális megjegyzés." },
        owner_id: { type: "string", description: "Opcionális felelős értékesítő azonosítója." },
      },
      required: ["name", "phone"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, untrustedContentHint: false },
    async execute(input: unknown) {
      const response = await fetch("/api/customers", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(clean(input)),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok)
        throw new Error(String(result.error || "Az ügyfél létrehozása nem sikerült."));
      onCreated(result);
      return result;
    },
  };
}

/** Regisztrálja a CRM-eszközt, amint a böngésző WebMCP-felülete elérhető. */
export function useWebMcpTools(enabled: boolean): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let registered = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const register = () => {
      if (registered || controller.signal.aborted) return;
      const context = (document as Document & { modelContext?: ModelContext }).modelContext;
      if (!context?.registerTool) {
        timer = setTimeout(register, 250);
        return;
      }
      registered = true;
      const tool = createCustomerTool(() => {
        void client.invalidateQueries({ queryKey: crmKey });
      });
      Promise.resolve(context.registerTool(tool, { signal: controller.signal })).catch((error) => {
        registered = false;
        console.error("City Life Ügyfélfolyamat WebMCP registration failed", error);
      });
    };
    register();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [enabled, client]);
}

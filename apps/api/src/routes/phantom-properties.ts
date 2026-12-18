// /api/phantom-properties: belső ("fantom") kínálat kezelése, képek, ellenőrzés, ügyfél-illesztés + ajánlati adatok.
import { createDb } from "@crm/db";
import { initials } from "@crm/domain";
import { Hono } from "hono";
import {
  checkPhantom,
  createPhantom,
  listPhantoms,
  phantomImageResponse,
  phantomMatchesForLead,
  phantomOffer,
  replacePhantomImage,
  updatePhantom,
} from "../services/phantom";
import type { AppEnv } from "../types";

export const phantomProperties = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store" };
const actorView = (v: { id: string; name: string; role: string }) => ({
  id: v.id,
  name: v.name,
  role: v.role,
  initials: initials(v.name),
});

/** A régi állapotkód-találgatás: ismert felhasználói hibaüzenetek 400, a többi 500. */
const statusFor = (message: string) =>
  /kötelező|válaszd|érvénytelen|csak jpg|legfeljebb 8 mb|aktiválás/i.test(message) ? 400 : 500;

function payloadOf(form: FormData): Record<string, unknown> {
  const parsed = JSON.parse(String(form.get("payload") ?? "{}"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("A fantom ingatlan adatai nem olvashatók.");
  return parsed as Record<string, unknown>;
}

phantomProperties.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const params = new URL(c.req.url).searchParams;
    const mode = params.get("mode") ?? "list";
    if (mode === "image")
      return phantomImageResponse(db, c.env.DOCUMENTS, Number(params.get("id")));
    if (mode === "matches") {
      const result = await phantomMatchesForLead(db, viewer, Number(params.get("leadId")));
      return result.ok
        ? Response.json({ matches: result.matches }, { headers: noStore })
        : Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json(
      { viewer: actorView(viewer), properties: await listPhantoms(db, viewer) },
      { headers: noStore },
    );
  } catch (error) {
    console.error("Phantom properties read failed", error);
    return Response.json({ error: "A fantom ingatlanok most nem tölthetők be." }, { status: 500 });
  }
});

phantomProperties.get("/offer", async (c) => {
  try {
    const code = new URL(c.req.url).searchParams.get("code")?.trim() ?? "";
    if (!code) return Response.json({ error: "Az ajánlati azonosító hiányzik." }, { status: 400 });
    const result = await phantomOffer(createDb(c.env.DB), code);
    return result.ok
      ? Response.json(result, { headers: noStore })
      : Response.json({ error: result.error }, { status: result.status, headers: noStore });
  } catch (error) {
    console.error("City Life phantom offer read failed", error);
    return Response.json(
      { error: "Az ajánlati PDF adatai most nem tölthetők be." },
      { status: 500 },
    );
  }
});

phantomProperties.post("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const respond = async (status = 200) =>
      Response.json(
        { viewer: actorView(viewer), properties: await listPhantoms(db, viewer) },
        { status, headers: noStore },
      );

    if ((c.req.header("content-type") ?? "").includes("multipart/form-data")) {
      const form = await c.req.formData();
      const action = String(form.get("action") ?? "");
      const input = payloadOf(form);
      const file = form.get("image");
      const image = file instanceof File && file.size ? file : null;
      if (action === "replace_image") {
        const result = await replacePhantomImage(
          db,
          c.env.DOCUMENTS,
          Number(form.get("id")),
          image,
          viewer,
        );
        if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
      } else if (action === "create_draft")
        await createPhantom(db, c.env.DOCUMENTS, input, viewer, image, "draft");
      else if (action === "create")
        await createPhantom(db, c.env.DOCUMENTS, input, viewer, image, "active");
      else if (["update", "update_draft", "activate"].includes(action)) {
        const mode =
          action === "update_draft" ? "draft" : action === "activate" ? "activate" : "update";
        const result = await updatePhantom(
          db,
          c.env.DOCUMENTS,
          Number(form.get("id")),
          input,
          viewer,
          image,
          mode,
        );
        if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
      } else
        return Response.json({ error: "Ismeretlen fantom ingatlan művelet." }, { status: 400 });
      return respond(action === "create" ? 201 : 200);
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    if (String(body.action ?? "") === "check") {
      const result = await checkPhantom(db, Number(body.id), viewer);
      return result.ok
        ? respond()
        : Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({ error: "Ismeretlen fantom ingatlan művelet." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "A mentés nem sikerült.";
    console.error("Phantom property write failed", error);
    return Response.json({ error: message }, { status: statusFor(message) });
  }
});

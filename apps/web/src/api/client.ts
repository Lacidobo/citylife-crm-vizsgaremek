// Vékony fetch-réteg: JSON, azonos eredet, a szerver magyar hibaüzenetét ApiError-ban adja tovább.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const FALLBACK = "A kérés most nem sikerült. Próbáld újra.";

/** Bejelentkezési / jogosultsági hiba: ilyenkor a belépőképernyő jön. */
export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new ApiError(0, "Nincs kapcsolat a szerverrel. Ellenőrizd az internetet.");
  }
  if (!response.ok) {
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : FALLBACK;
    throw new ApiError(response.status, message, body);
  }
  return response;
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; blob?: Blob; signal?: AbortSignal } = {},
): Promise<T> {
  const method =
    init.method ?? (init.body === undefined && init.blob === undefined ? "GET" : "POST");
  const response = await request(path, {
    signal: init.signal,
    method,
    // Bináris feltöltésnél (pl. profilkép) a böngésző a Blob típusát küldi Content-Type-ként.
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.blob ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
  });
  const text = await response.text();
  try {
    return (text ? JSON.parse(text) : null) as T;
  } catch {
    throw new ApiError(response.status, FALLBACK, null);
  }
}

/** Multipart feltöltés (fantom ingatlan képe, Fresh Meat fotó). */
export async function apiForm<T>(path: string, form: FormData, method = "POST"): Promise<T> {
  const response = await request(path, { method, body: form });
  const text = await response.text();
  try {
    return (text ? JSON.parse(text) : null) as T;
  } catch {
    throw new ApiError(response.status, FALLBACK, null);
  }
}

/** Bináris válasz (PDF, CSV) és a fájlnév a fejlécből. */
export async function apiBlob(
  path: string,
  init: RequestInit = {},
): Promise<{ blob: Blob; fileName: string }> {
  const response = await request(path, init);
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  return { blob: await response.blob(), fileName: match?.[1] ?? "citylife-letoltes" };
}

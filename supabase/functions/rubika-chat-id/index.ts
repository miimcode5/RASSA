const DEFAULT_ORIGINS = [
  "https://miimcode5.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

function configuredOrigins(): string[] {
  return (Deno.env.get("SITE_ORIGINS") ?? DEFAULT_ORIGINS.join(","))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function headersFor(origin: string | null): HeadersInit {
  const allowed = configuredOrigins();
  return {
    "Access-Control-Allow-Origin": origin && allowed.includes(origin) ? origin : "null",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin",
  };
}

function json(status: number, body: Record<string, unknown>, headers: HeadersInit): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = headersFor(origin);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" }, headers);
  if (!origin || !configuredOrigins().includes(origin)) {
    return json(403, { ok: false, error: "origin_not_allowed" }, headers);
  }

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 2_000) return json(413, { ok: false, error: "request_too_large" }, headers);

  let token = "";
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json(400, { ok: false, error: "invalid_request" }, headers);
    }
    token = typeof body.token === "string" ? body.token.trim() : "";
  } catch {
    return json(400, { ok: false, error: "invalid_request" }, headers);
  }

  if (!token || token.length > 500 || /\s/.test(token)) {
    return json(422, { ok: false, error: "invalid_token" }, headers);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`https://botapi.rubika.ir/v3/${encodeURIComponent(token)}/getUpdates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 10 }),
      signal: controller.signal,
    });
    if (!response.ok) return json(502, { ok: false, error: "rubika_unavailable" }, headers);

    const result = await response.json().catch(() => null);
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      return json(502, { ok: false, error: "rubika_invalid_response" }, headers);
    }
    if (result.status && result.status !== "OK") {
      return json(422, { ok: false, error: "rubika_rejected_token" }, headers);
    }

    const updates = Array.isArray(result.updates) ? result.updates : [];
    const uniqueIds = new Set<string>();
    for (const update of updates) {
      if (!update || typeof update !== "object" || Array.isArray(update)) continue;
      const chatId = (update as Record<string, unknown>).chat_id;
      if (typeof chatId === "string" && chatId.length > 0 && chatId.length <= 200) uniqueIds.add(chatId);
    }

    // The token and complete update payload are never persisted or logged.
    return json(200, { ok: true, chatIds: [...uniqueIds] }, headers);
  } catch (error) {
    return json(502, {
      ok: false,
      error: error instanceof DOMException && error.name === "AbortError"
        ? "rubika_timeout"
        : "rubika_unavailable",
    }, headers);
  } finally {
    clearTimeout(timeout);
    token = "";
  }
});

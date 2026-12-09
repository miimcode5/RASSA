const DEFAULT_ORIGINS = [
  "https://miimcode5.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
const encoder = new TextEncoder();

function origins(): string[] {
  return (Deno.env.get("SITE_ORIGINS") ?? DEFAULT_ORIGINS.join(","))
    .split(",").map((value) => value.trim()).filter(Boolean);
}

function responseHeaders(origin: string | null): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin && origins().includes(origin) ? origin : "null",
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

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function matchesSecret(actual: string, expected: string): boolean {
  const actualBytes = encoder.encode(actual);
  const expectedBytes = encoder.encode(expected);
  if (actualBytes.length !== expectedBytes.length) return false;
  let mismatch = 0;
  for (let index = 0; index < actualBytes.length; index += 1) mismatch |= actualBytes[index] ^ expectedBytes[index];
  return mismatch === 0;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function getEncryptionKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt"]);
}

async function encrypt(value: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(value));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(ciphertext))}`;
}

async function supabaseRequest(
  url: string,
  serviceKey: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("apikey", serviceKey);
  headers.set("Authorization", `Bearer ${serviceKey}`);
  headers.set("Content-Type", "application/json");
  return await fetch(`${url.replace(/\/$/, "")}/rest/v1/${path}`, { ...init, headers });
}

async function readChatIds(token: string): Promise<string[] | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);
    try {
      const response = await fetch(`https://botapi.rubika.ir/v3/${encodeURIComponent(token)}/getUpdates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(attempt === 0 ? { limit: 10 } : attempt === 1 ? { limit: "10" } : {}),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const result = await response.json().catch(() => null);
      if (!result || typeof result !== "object" || Array.isArray(result)) return null;
      if (result.status && String(result.status).toUpperCase() !== "OK") return null;
      const nested = result.data && typeof result.data === "object" && !Array.isArray(result.data)
        ? result.data
        : result.result && typeof result.result === "object" && !Array.isArray(result.result)
          ? result.result
          : result;
      const updates = Array.isArray(result.updates) ? result.updates : nested.updates;
      if (!Array.isArray(updates)) return null;
      const ids = new Set<string>();
      for (const update of updates) {
        if (!update || typeof update !== "object" || Array.isArray(update)) continue;
        const message = update.new_message && typeof update.new_message === "object" ? update.new_message : {};
        const chatId = update.chat_id ?? message.chat_id;
        if ((typeof chatId === "string" || typeof chatId === "number") && String(chatId).length > 0 && String(chatId).length <= 200) {
          ids.add(String(chatId));
        }
      }
      if (ids.size > 0) return [...ids];
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return [];
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = responseHeaders(origin);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" }, headers);
  if (!origin || !origins().includes(origin)) return json(403, { ok: false, error: "origin_not_allowed" }, headers);

  let payload: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 3_000) return json(413, { ok: false, error: "request_too_large" }, headers);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid_payload");
    payload = parsed;
  } catch {
    return json(400, { ok: false, error: "invalid_request" }, headers);
  }

  let panelKey: string;
  let encryptionSecret: string;
  let supabaseUrl: string;
  let serviceKey: string;
  try {
    panelKey = requiredEnv("RUBIKA_PANEL_KEY");
    encryptionSecret = requiredEnv("RUBIKA_CONFIG_ENCRYPTION_KEY");
    supabaseUrl = requiredEnv("SUPABASE_URL");
    serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  } catch {
    return json(503, { ok: false, error: "setup_not_configured" }, headers);
  }

  const providedKey = typeof payload.panelKey === "string" ? payload.panelKey : "";
  if (!providedKey || !matchesSecret(providedKey, panelKey)) {
    return json(403, { ok: false, error: "invalid_panel_key" }, headers);
  }

  const currentConfig = await supabaseRequest(supabaseUrl, serviceKey, "rubika_bot_config?select=id&limit=1");
  if (!currentConfig.ok) return json(503, { ok: false, error: "config_check_failed" }, headers);
  const existingRows = await currentConfig.json().catch(() => []);
  if (Array.isArray(existingRows) && existingRows.length > 0) {
    return json(409, { ok: false, error: "already_configured" }, headers);
  }

  const action = payload.action;
  const botToken = typeof payload.botToken === "string" ? payload.botToken.trim() : "";
  if (typeof action !== "string" || !["lookup", "save"].includes(action) ||
      !botToken || botToken.length > 500 || /\s/.test(botToken)) {
    return json(422, { ok: false, error: "invalid_input" }, headers);
  }

  const chatIds = await readChatIds(botToken);
  if (chatIds === null) return json(422, { ok: false, error: "rubika_rejected_or_unavailable" }, headers);
  if (action === "lookup") return json(200, { ok: true, chatIds }, headers);

  const chatId = typeof payload.chatId === "string" ? payload.chatId : "";
  if (!chatId || !chatIds.includes(chatId)) return json(422, { ok: false, error: "chat_id_not_found" }, headers);

  const key = await getEncryptionKey(encryptionSecret);
  const tokenCipher = await encrypt(botToken, key);
  const chatIdCipher = await encrypt(chatId, key);
  const inserted = await supabaseRequest(supabaseUrl, serviceKey, "rubika_bot_config", {
    method: "POST",
    headers: { "Prefer": "return=minimal" },
    body: JSON.stringify({ id: 1, token_cipher: tokenCipher, chat_id_cipher: chatIdCipher }),
  });
  if (!inserted.ok) {
    if (inserted.status === 409) return json(409, { ok: false, error: "already_configured" }, headers);
    return json(503, { ok: false, error: "config_save_failed" }, headers);
  }

  // The plaintext bot token is never logged, returned, or written to the database.
  return json(200, { ok: true, saved: true, chatId }, headers);
});

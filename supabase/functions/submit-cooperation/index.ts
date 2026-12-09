const DEFAULT_ORIGINS = [
  "https://miimcode5.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

const VALID_FEATURES = new Set([
  "طراحی رابط کاربری (UI)",
  "طراحی سه بعدی",
  "طراحی تجربه کاربری (UX)",
  "پیاده سازی و توسعه",
  "ادیت ویدیو",
]);

const encoder = new TextEncoder();

function getCorsHeaders(origin: string | null): HeadersInit {
  const configured = (Deno.env.get("SITE_ORIGINS") ?? DEFAULT_ORIGINS.join(","))
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return {
    "Access-Control-Allow-Origin": origin && configured.includes(origin) ? origin : "null",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}

function json(status: number, body: Record<string, unknown>, headers: HeadersInit) {
  return new Response(JSON.stringify(body), { status, headers });
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function getIpAddress(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip")?.trim() || "";
}

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function decryptSecret(value: string, secret: string): Promise<string> {
  const [ivText, cipherText] = value.split(".");
  if (!ivText || !cipherText) throw new Error("invalid_ciphertext");
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  const key = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(ivText) }, key, fromBase64(cipherText));
  return new TextDecoder().decode(plaintext);
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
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

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = getCorsHeaders(origin);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" }, headers);

  const allowedOrigins = (Deno.env.get("SITE_ORIGINS") ?? DEFAULT_ORIGINS.join(","))
    .split(",").map((value) => value.trim()).filter(Boolean);
  if (!origin || !allowedOrigins.includes(origin)) {
    return json(403, { ok: false, error: "origin_not_allowed" }, headers);
  }

  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > 16_000) return json(413, { ok: false, error: "request_too_large" }, headers);

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 16_000) return json(413, { ok: false, error: "request_too_large" }, headers);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid_body");
  } catch {
    return json(400, { ok: false, error: "invalid_json" }, headers);
  }

  // Quietly discard bot submissions using the existing hidden form field.
  if (cleanText(body.company_website, 200)) return json(200, { ok: true, notificationSent: true }, headers);

  const firstName = cleanText(body.firstName, 100);
  const lastName = cleanText(body.lastName, 100);
  const phoneNumber = cleanText(body.phoneNumber, 32);
  const email = cleanText(body.email, 254).toLowerCase();
  const projectDetail = cleanText(body.projectDetail, 5000);
  const budget = cleanText(body.budget, 100);
  const hasBudget = body.hasBudget === true;
  const features = Array.isArray(body.features)
    ? [...new Set(body.features.filter((item): item is string => typeof item === "string" && VALID_FEATURES.has(item)))]
    : [];
  const phoneDigits = phoneNumber.replace(/[^0-9\u06F0-\u06F9\u0660-\u0669]/g, "");

  if (body.privacyConsent !== true || firstName.length < 2 || lastName.length < 2 || features.length === 0 || projectDetail.length < 3 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || phoneDigits.length < 8 ||
      phoneDigits.length > 15 || (hasBudget && !budget)) {
    return json(422, { ok: false, error: "validation_failed" }, headers);
  }

  let supabaseUrl: string;
  let serviceKey: string;
  let rateLimitSalt: string;
  try {
    supabaseUrl = requiredEnv("SUPABASE_URL");
    serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    rateLimitSalt = requiredEnv("RATE_LIMIT_SALT");
  } catch {
    console.error("cooperation_submission_unconfigured");
    return json(503, { ok: false, error: "service_not_configured" }, headers);
  }

  const ip = getIpAddress(req);
  if (!ip) return json(503, { ok: false, error: "rate_limit_unavailable" }, headers);
  const fingerprint = await sha256(`${rateLimitSalt}:${ip}`);
  try {
    const limit = await supabaseRequest(supabaseUrl, serviceKey, "rpc/consume_cooperation_rate_limit", {
      method: "POST",
      body: JSON.stringify({ p_fingerprint: fingerprint, p_window_seconds: 3600, p_max_hits: 5 }),
    });
    if (!limit.ok) {
      console.error("cooperation_rate_limit_error", limit.status);
      return json(503, { ok: false, error: "rate_limit_unavailable" }, headers);
    }
    if (await limit.json() !== true) return json(429, { ok: false, error: "rate_limited" }, headers);
  } catch {
    console.error("cooperation_rate_limit_unavailable");
    return json(503, { ok: false, error: "rate_limit_unavailable" }, headers);
  }

  const inserted = await supabaseRequest(supabaseUrl, serviceKey, "cooperation_requests?select=id", {
    method: "POST",
    headers: { "Prefer": "return=representation" },
    body: JSON.stringify({
      first_name: firstName,
      last_name: lastName,
      phone_number: phoneNumber,
      email,
      features,
      budget: hasBudget ? budget : null,
      project_detail: projectDetail,
      notification_status: "pending",
    }),
  });
  if (!inserted.ok) {
    console.error("cooperation_database_insert_failed", inserted.status);
    return json(503, { ok: false, error: "storage_failed" }, headers);
  }

  const rows = await inserted.json().catch(() => []);
  const requestId = Array.isArray(rows) && rows[0]?.id ? String(rows[0].id) : "";
  if (!requestId) {
    console.error("cooperation_database_missing_id");
    return json(503, { ok: false, error: "storage_failed" }, headers);
  }

  const message = [
    "درخواست همکاری جدید استودیو رسا",
    `شناسه: ${requestId}`,
    `نام: ${firstName} ${lastName}`,
    `شماره موبایل: ${phoneNumber}`,
    `ایمیل: ${email}`,
    `خدمات: ${features.join("، ")}`,
    `بودجه: ${hasBudget ? budget : "اعلام نشده"}`,
    `توضیحات پروژه: ${projectDetail}`,
  ].join("\n");

  let notificationSent = false;
  let notificationError = "";
  let botToken = "";
  let chatId = "";
  try {
    const configResponse = await supabaseRequest(supabaseUrl, serviceKey, "rubika_bot_config?select=token_cipher,chat_id_cipher&id=eq.1");
    const configRows = configResponse.ok ? await configResponse.json().catch(() => []) : [];
    const config = Array.isArray(configRows) ? configRows[0] : null;
    const encryptionSecret = Deno.env.get("RUBIKA_CONFIG_ENCRYPTION_KEY")?.trim() ?? "";
    if (!config || !encryptionSecret) {
      notificationError = "rubika_not_configured";
    } else {
      botToken = await decryptSecret(String(config.token_cipher), encryptionSecret);
      chatId = await decryptSecret(String(config.chat_id_cipher), encryptionSecret);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      try {
        const rubika = await fetch(`https://botapi.rubika.ir/v3/${encodeURIComponent(botToken)}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: message }),
          signal: controller.signal,
        });
        const result = await rubika.json().catch(() => ({}));
        notificationSent = rubika.ok && (!result?.status || String(result.status).toUpperCase() === "OK");
        if (!notificationSent) notificationError = `rubika_http_${rubika.status}`;
      } catch (error) {
        notificationError = error instanceof DOMException && error.name === "AbortError" ? "rubika_timeout" : "rubika_network_error";
      } finally {
        clearTimeout(timeout);
      }
    }
  } catch {
    notificationError = "rubika_config_unavailable";
    console.error("rubika_config_read_failed", requestId);
  } finally {
    botToken = "";
    chatId = "";
  }

  const statusUpdate = await supabaseRequest(supabaseUrl, serviceKey, `cooperation_requests?id=eq.${encodeURIComponent(requestId)}`, {
    method: "PATCH",
    body: JSON.stringify({
      notification_status: notificationSent ? "sent" : "failed",
      notification_error: notificationSent ? null : notificationError,
    }),
  });
  if (!statusUpdate.ok) console.error("cooperation_status_update_failed", requestId, statusUpdate.status);
  if (!notificationSent) console.error("rubika_notification_failed", requestId, notificationError);

  return json(200, { ok: true, requestId, notificationSent }, headers);
});

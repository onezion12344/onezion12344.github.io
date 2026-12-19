/**
 * Cloudflare Worker variant of the subscription backend.
 *
 * Dashboard deploy:
 *   1. Workers & Pages -> Create -> Worker, paste this file as the worker code.
 *   2. Storage & Databases -> D1 -> Create database (e.g. onezion-signup).
 *   3. Worker -> Settings -> Bindings -> add D1 binding named DB.
 *   4. Optional: add a secret named EXPORT_TOKEN to enable GET /export.
 *   5. Set data/signup.json "endpoint" to
 *        https://onezion-signup.onezion12344.workers.dev/subscribe
 *      and rebuild/redeploy the site.
 *
 * Routes:
 *   POST /subscribe  { email, list, project?, source, locale }
 *   GET  /health
 *   GET  /export?token=...  (CSV; only when EXPORT_TOKEN is set)
 *
 * Dedupe key: (email, list), enforced by the table's primary key. No PII is
 * logged. Basic per-IP rate limit is stored in D1 (12 requests / 10 minutes).
 */

const LISTS = {
  "onedse-open": "onedse",
  blog: "",
};

const LOCALES = new Set(["en", "zh-Hans", "zh-Hant"]);
const MAX_BODY = 4096;
const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$/;
const RATE_LIMIT = 12;
const RATE_WINDOW_SECONDS = 600;
const COLUMNS = ["email", "list", "project", "source", "locale", "timestamp"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(status, payload, extra = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...CORS,
      ...extra,
    },
  });
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

let schemaReady = false;

async function ensureSchema(db) {
  if (schemaReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS subscriptions (
        email TEXT NOT NULL,
        list TEXT NOT NULL,
        project TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        locale TEXT NOT NULL DEFAULT '',
        timestamp TEXT NOT NULL,
        PRIMARY KEY (email, list)
      )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS rate_limits (
        ip TEXT NOT NULL,
        window_start INTEGER NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (ip, window_start)
      )`,
    )
    .run();
  schemaReady = true;
}

function validateSubscription(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "invalid_body" };
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, error: "invalid_email" };

  const list = body.list;
  if (typeof list !== "string" || !Object.prototype.hasOwnProperty.call(LISTS, list)) {
    return { ok: false, error: "invalid_list" };
  }
  const project = LISTS[list];
  if (body.project !== undefined && body.project !== project) {
    return { ok: false, error: "project_mismatch" };
  }

  const source = typeof body.source === "string" ? body.source.trim().replace(/^\/+/, "") : "";
  if (!SOURCE_RE.test(source)) return { ok: false, error: "invalid_source" };

  const locale = body.locale;
  if (typeof locale !== "string" || !LOCALES.has(locale)) {
    return { ok: false, error: "invalid_locale" };
  }

  return {
    ok: true,
    record: {
      email,
      list,
      project,
      source,
      locale,
      timestamp: new Date().toISOString(),
    },
  };
}

async function rateLimited(db, ip) {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - (now % RATE_WINDOW_SECONDS);
  await db
    .prepare("INSERT OR IGNORE INTO rate_limits (ip, window_start, count) VALUES (?, ?, 0)")
    .bind(ip, windowStart)
    .run();
  await db
    .prepare("UPDATE rate_limits SET count = count + 1 WHERE ip = ? AND window_start = ?")
    .bind(ip, windowStart)
    .run();
  const row = await db
    .prepare("SELECT count FROM rate_limits WHERE ip = ? AND window_start = ?")
    .bind(ip, windowStart)
    .first();
  if (Math.random() < 0.01) {
    await db
      .prepare("DELETE FROM rate_limits WHERE window_start < ?")
      .bind(windowStart - RATE_WINDOW_SECONDS * 6)
      .run();
  }
  return Boolean(row && row.count > RATE_LIMIT);
}

async function handleSubscribe(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (await rateLimited(env.DB, ip)) {
    return json(429, { ok: false, error: "rate_limited" }, { "Retry-After": "600" });
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return json(413, { ok: false, error: "body_too_large" });

  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) {
    return json(413, { ok: false, error: "body_too_large" });
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { ok: false, error: "invalid_json" });
  }
  const checked = validateSubscription(body);
  if (!checked.ok) return json(400, { ok: false, error: checked.error });

  const rec = checked.record;
  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO subscriptions (email, list, project, source, locale, timestamp) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(rec.email, rec.list, rec.project, rec.source, rec.locale, rec.timestamp)
    .run();
  const changed = result && result.meta ? result.meta.changes : 0;
  if (!changed) return json(200, { ok: true, duplicate: true });
  return json(201, { ok: true });
}

async function handleExport(request, env, url) {
  const expected = env.EXPORT_TOKEN;
  if (!expected) return json(404, { ok: false, error: "not_found" });
  const auth = request.headers.get("authorization") || "";
  const token =
    url.searchParams.get("token") || (auth.startsWith("Bearer ") ? auth.slice(7) : "");
  if (token !== expected) return json(403, { ok: false, error: "forbidden" });

  const list = url.searchParams.get("list") || "";
  const statement = list
    ? env.DB.prepare(
        `SELECT ${COLUMNS.join(", ")} FROM subscriptions WHERE list = ? ORDER BY timestamp`,
      ).bind(list)
    : env.DB.prepare(`SELECT ${COLUMNS.join(", ")} FROM subscriptions ORDER BY timestamp`);
  const { results } = await statement.all();
  const lines = [COLUMNS.join(",")];
  for (const row of results || []) {
    lines.push(COLUMNS.map((column) => csvCell(row[column])).join(","));
  }
  return new Response(`${lines.join("\n")}\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...CORS,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (!env.DB) return json(500, { ok: false, error: "server_not_configured" });
    try {
      await ensureSchema(env.DB);
      if (request.method === "GET" && url.pathname === "/health") {
        return json(200, { ok: true, lists: Object.keys(LISTS) });
      }
      if (request.method === "GET" && url.pathname === "/export") {
        return await handleExport(request, env, url);
      }
      if (request.method !== "POST" || url.pathname !== "/subscribe") {
        return json(404, { ok: false, error: "not_found" });
      }
      return await handleSubscribe(request, env);
    } catch {
      return json(500, { ok: false, error: "server_error" });
    }
  },
};

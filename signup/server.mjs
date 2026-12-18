#!/usr/bin/env node
/**
 * Subscription service for onezion12344.github.io.
 *
 * One small dependency-free Node HTTP service that stores subscriptions in an
 * append-only JSONL file. Every record carries an explicit list and project:
 *
 *   { email, list, project, source, locale, timestamp }
 *
 * Lists are configured in LISTS below. A future project adds one entry here
 * (list slug -> project slug), one entry in data/signup.json, and
 * `"signup": "<list-slug>"` on its project in data/projects.json.
 *
 *   POST /subscribe  { email, list, project?, source, locale }
 *   GET  /health
 *
 * Dedupe key: (email, list). Duplicates are a 200 success and are not stored.
 * Logs never include the email address or request body.
 *
 * Run:
 *   node server.mjs            # 127.0.0.1:8781, ./data/subscriptions.jsonl
 *   PORT=9000 DATA_FILE=/path/subscriptions.jsonl node server.mjs
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LISTS = {
  "onedse-open": "onedse",
  blog: "",
};

export const LOCALES = new Set(["en", "zh-Hans", "zh-Hant"]);
export const MAX_BODY = 4096;
export const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
export const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$/;

export function normalizeEmail(raw) {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function isValidEmail(email) {
  return typeof email === "string" && email.length <= 254 && EMAIL_RE.test(email);
}

export function validateSubscription(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "invalid_body" };
  }
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) return { ok: false, error: "invalid_email" };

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

/** Sliding fixed-window limiter, in memory: `limit` requests per `windowMs` per key. */
export function createRateLimiter({ limit = 12, windowMs = 10 * 60 * 1000 } = {}) {
  const hits = new Map();
  return function allow(key, now = Date.now()) {
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
      if (hits.size > 5000) hits.clear();
    }
    const entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      hits.set(key, { start: now, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "unknown";
}

export function openStore(dataFile) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  const seen = new Set();
  if (fs.existsSync(dataFile)) {
    for (const line of fs.readFileSync(dataFile, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line);
        if (rec && typeof rec.email === "string" && typeof rec.list === "string") {
          seen.add(`${rec.list}\u0000${rec.email}`);
        }
      } catch {
        // A malformed line is skipped rather than failing startup.
      }
    }
  }
  return {
    has(email, list) {
      return seen.has(`${list}\u0000${email}`);
    },
    add(record) {
      const key = `${record.list}\u0000${record.email}`;
      if (seen.has(key)) return false;
      fs.appendFileSync(dataFile, `${JSON.stringify(record)}\n`, { mode: 0o600 });
      seen.add(key);
      return true;
    },
  };
}

export function createServer({ dataFile, rateLimit = createRateLimiter(), log = console.log } = {}) {
  const store = openStore(dataFile);

  return http.createServer((req, res) => {
    const started = Date.now();
    const pathname = (req.url || "/").split("?")[0];

    const send = (status, payload, extraHeaders = {}) => {
      const body = payload === null ? "" : JSON.stringify(payload);
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
        ...extraHeaders,
      });
      res.end(body);
      log(`${new Date().toISOString()} ${req.method} ${pathname} ${status} ${Date.now() - started}ms`);
    };

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        "Content-Length": "0",
      });
      res.end();
      log(`${new Date().toISOString()} OPTIONS ${pathname} 204 ${Date.now() - started}ms`);
      return;
    }

    if (req.method === "GET" && pathname === "/health") {
      send(200, { ok: true, lists: Object.keys(LISTS) });
      return;
    }

    if (req.method !== "POST" || pathname !== "/subscribe") {
      send(404, { ok: false, error: "not_found" });
      return;
    }

    if (!rateLimit(clientIp(req))) {
      send(429, { ok: false, error: "rate_limited" }, { "Retry-After": "600" });
      return;
    }

    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_BODY) {
      req.resume();
      send(413, { ok: false, error: "body_too_large" });
      return;
    }

    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("error", () => {
      if (!res.headersSent) send(400, { ok: false, error: "bad_request" });
    });
    req.on("end", () => {
      if (res.headersSent) return;
      if (tooLarge) {
        send(413, { ok: false, error: "body_too_large" });
        return;
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        send(400, { ok: false, error: "invalid_json" });
        return;
      }
      const checked = validateSubscription(body);
      if (!checked.ok) {
        send(400, { ok: false, error: checked.error });
        return;
      }
      const record = checked.record;
      if (store.has(record.email, record.list)) {
        send(200, { ok: true, duplicate: true });
        return;
      }
      try {
        store.add(record);
      } catch (err) {
        log(`store_error ${err && err.code ? err.code : "unknown"}`);
        send(500, { ok: false, error: "server_error" });
        return;
      }
      send(201, { ok: true });
    });
  });
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const port = Number(process.env.PORT || 8781);
  const host = process.env.HOST || "127.0.0.1";
  const dataFile =
    process.env.DATA_FILE ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "data", "subscriptions.jsonl");
  const server = createServer({ dataFile });
  server.listen(port, host, () => {
    console.log(`signup service listening on http://${host}:${port} (data: ${dataFile})`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

-- D1 schema for signup/worker/worker.js. The worker also creates these tables
-- lazily on first request, so running this file by hand is optional.

CREATE TABLE IF NOT EXISTS subscriptions (
  email TEXT NOT NULL,
  list TEXT NOT NULL,
  project TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT '',
  timestamp TEXT NOT NULL,
  PRIMARY KEY (email, list)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  ip TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (ip, window_start)
);

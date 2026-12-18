# Signup backend

One shared subscription backend for the site. The OneDSE page posts to list
`onedse-open` (project `onedse`); the blog posts to list `blog` (project empty).
Each record stores:

```json
{ "email": "you@example.com", "list": "blog", "project": "", "source": "blog/", "locale": "en", "timestamp": "2026-12-18T15:40:00.000Z" }
```

- `list` / `project` are derived from the fixed `LISTS` map on the server
  (`{ "onedse-open": "onedse", "blog": "" }`); the client cannot invent one.
- Dedupe key is `(email, list)`. A duplicate returns 200 `{ ok: true, duplicate: true }`
  and writes nothing. Email is trimmed and lower-cased.
- The endpoint allows `*` CORS (no credentials or cookies), caps the body at
  4 KB, validates email/list/source/locale, and rate-limits each client IP to
  12 requests per 10 minutes. Logs contain method, path, status and duration
  only — never an email or request body.
- Adding a future project: add `"<list>": "<project>"` to `LISTS` in both
  backends, add the list to `data/signup.json` (`lists`), and set
  `"signup": "<list>"` on the project in `data/projects.json`.

## Standalone service (A1)

Node 22+, zero dependencies. Storage is JSONL, one record per line.

```sh
# from this directory; data lands in ./data/subscriptions.jsonl
node server.mjs

# or point at the A1 runtime directory
DATA_FILE=/home/ubuntu/orca/projects/site-signup/data/subscriptions.jsonl \
  PORT=8781 node server.mjs
```

Routes: `POST /subscribe`, `GET /health`.

On A1 the running copy lives in `/home/ubuntu/orca/projects/site-signup/`
and the data file is
`/home/ubuntu/orca/projects/site-signup/data/subscriptions.jsonl`.

### Read the list

```sh
cd /home/ubuntu/orca/projects/site-signup
node export.mjs                    # all lists, CSV on stdout
node export.mjs --list onedse-open # OneDSE open-notice only
node export.mjs --list blog        # blog subscribers
```

`export.mjs` prints the header `email,list,project,source,locale,timestamp`
and then one CSV row per stored record. Pass `--file` or set `DATA_FILE` to
read a different file.

### Behind Tailscale (needs Funnel enabled by the tailnet admin)

The form endpoint would be
`https://<A1-host>.tail4ad8d0.ts.net/subscribe` once Funnel is enabled and
this rule is added without touching the existing `:443` / `:10000` handlers:

```sh
tailscale funnel --bg --https=443 --set-path /subscribe http://127.0.0.1:8781
```

## Cloudflare Worker variant

`worker/worker.js` is a single-file Worker using D1 (SQLite); `worker/schema.sql`
is the schema (the worker also creates the tables lazily).

Dashboard deploy:

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Worker**; paste
   `worker/worker.js` and deploy.
2. **Storage & Databases** → **D1** → **Create database** (e.g. `onezion-signup`).
3. Worker → **Settings** → **Bindings** → add a **D1 database** binding named `DB`
   pointing at that database.
4. Optional: add a secret named `EXPORT_TOKEN` to enable
   `GET /export?token=<EXPORT_TOKEN>` (CSV, optional `&list=blog`). Without the
   secret, `/export` returns 404.
5. Set the site endpoint to the Worker URL plus `/subscribe`, e.g.
   `https://onezion-signup.onezion12344.workers.dev/subscribe`, in
   `data/signup.json` → `"endpoint"`, then rebuild/redeploy the site.

The Worker enforces the same validation, 4 KB cap, `(email, list)` dedupe
(primary key + `INSERT OR IGNORE`) and a D1-backed per-IP rate limit.

## Frontend endpoint

The site has one endpoint constant: `data/signup.json` → `"endpoint"`. The
build writes it into the page script as `SIGNUP_ENDPOINT`; the form posts JSON
to it. While it is empty the form validates the address and shows its error
state instead of sending anything.

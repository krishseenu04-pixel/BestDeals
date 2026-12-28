"use strict";
// BestDeals web server. Uses only Node.js built-in modules.

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createStore } = require("./lib/store");
const { createSerp, UserError } = require("./lib/serpapi");
const { createMailer, esc } = require("./lib/mail");
const { createAlerts, recordHistory } = require("./lib/alerts");
const { parseInput } = require("./lib/link");
const products = require("./lib/products");
const trending = require("./lib/trending");

// Also trust the certificates the computer trusts (antivirus web shields such as Norton add their own),
// however the server is started. Older Node versions need the --use-system-ca option instead.
const tls = require("node:tls");
if (tls.setDefaultCACertificates) {
  tls.setDefaultCACertificates([...new Set([...tls.getCACertificates("default"), ...tls.getCACertificates("system")])]);
}

const PUBLIC = path.join(__dirname, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml" };
const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "SAMEORIGIN",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'"
};

async function createApp(env = process.env) {
  const port = Number(env.PORT) || 3000;
  const publicUrl = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/$/, "");
  const store = createStore(env);
  await store.load();
  const serp = createSerp(store, env);
  const mailer = createMailer(env);
  const alerts = createAlerts({ store, serp, mailer, publicUrl });

  // Per visitor limit, so one person cannot use up the free searches.
  const hits = new Map();
  function limit(req) {
    const forwarded = env.TRUST_PROXY || env.RENDER ? String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() : "";
    const ip = forwarded || req.socket.remoteAddress;
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 600e3);
    if (recent.length >= 90) throw new UserError("Too many requests. Wait a few minutes.", 429);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) hits.clear();
  }

  function send(res, status, body, type = "application/json; charset=utf-8") {
    res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-cache", ...SECURITY });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }

  const page = (res, title, html, status = 200) => send(res, status,
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
     <title>${esc(title)} | BestDeals</title><link rel="stylesheet" href="/styles.css"></head>
     <body><main class="message card"><h1>${esc(title)}</h1>${html}<p><a class="btn primary" href="/">Go to BestDeals</a></p></main></body></html>`, TYPES[".html"]);

  async function readJson(req) {
    if (!String(req.headers["content-type"]).startsWith("application/json")) throw new UserError("Send JSON.", 415);
    let text = "";
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 10000) throw new UserError("Request too large.", 413);
    }
    try { return JSON.parse(text) || {}; } catch { throw new UserError("Invalid request."); }
  }

  const routes = {
    async "POST /api/analyze"(req) {
      limit(req);
      const body = await readJson(req);
      const parsed = await parseInput(body.input);
      if (parsed.needName) return parsed;
      // For Amazon links, look the product up by its code: the link only holds part of the name.
      let exact = null;
      let query = parsed.query;
      if (parsed.asin) {
        try { exact = await products.amazonListing(serp, parsed.asin); }
        catch (e) { if (!query) throw e; }
        if (exact) query = products.shortName(exact.title);
      }
      if (!query || query.split(" ").length < 2) {
        return { needName: true, store: parsed.store, query, reason: "Amazon did not return details for this product.",
          action: "It may be removed or unavailable. Type the brand and model in the box instead." };
      }
      const result = await products.compare(serp, query, { exact });
      if (result.found) result.history = recordHistory(store, query, result.lowest);
      return { ...result, asin: exact ? parsed.asin : null, note: [parsed.note, result.note].filter(Boolean).join(" "), pastedStore: parsed.store };
    },
    async "POST /api/similar"(req) {
      limit(req);
      const b = await readJson(req);
      return products.similar(serp, String(b.query || "").slice(0, 120), String(b.category || ""), Number(b.price));
    },
    async "POST /api/details"(req) {
      limit(req);
      const b = await readJson(req);
      return products.details(serp, String(b.token || "").slice(0, 8000));
    },
    async "POST /api/alerts"(req) {
      limit(req);
      return alerts.create(await readJson(req));
    },
    // Costs no searches: a price is shown only if BestDeals has already seen one.
    async "GET /api/deals"() {
      return trending.map((t) => {
        const seen = store.data.history[t.name.toLowerCase()]?.at(-1);
        return { ...t, price: seen?.price || null, day: seen?.day || null };
      });
    },
    async "GET /api/status"() {
      return { live: Boolean(env.SERPAPI_KEY), email: mailer.enabled, searches: serp.searchesToday() };
    },
    // Called by a free scheduler service so alerts run even when the host sleeps.
    async "GET /api/cron"(req, url) {
      const given = Buffer.from(url.searchParams.get("key") || "");
      const wanted = Buffer.from(env.CRON_SECRET || "");
      if (!wanted.length || given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) throw new UserError("Not allowed.", 403);
      return alerts.check();
    }
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://local");
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) return send(res, 200, await route(req, url));

      // Email links open a page with a button, so mail scanners cannot confirm or delete by just visiting.
      const action = url.pathname.match(/^\/alerts\/(confirm|remove)$/)?.[1];
      if (action) {
        const id = String(url.searchParams.get("id") || "");
        if (!/^[0-9a-f-]{36}$/.test(id)) return page(res, "Invalid link", "<p>This alert link is not valid.</p>", 400);
        if (req.method !== "POST") {
          const label = action === "confirm" ? "Confirm alert" : "Delete alert";
          return page(res, label, `<form method="post" action="/alerts/${action}?id=${id}"><button class="btn primary">${label}</button></form>`);
        }
        const ok = action === "confirm" ? alerts.confirm(id) : alerts.remove(id);
        if (!ok) return page(res, "Alert not found", "<p>It may already have been removed.</p>", 404);
        return page(res, action === "confirm" ? "Alert confirmed" : "Alert deleted",
          action === "confirm" ? `<p>We will email you when the price reaches your target.</p><p><a href="/alerts/remove?id=${id}">Delete this alert</a></p>` : "<p>You will get no more emails for it.</p>");
      }

      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Method not allowed" });
      const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const file = path.join(PUBLIC, path.normalize(name));
      if (!file.startsWith(PUBLIC + path.sep) || !TYPES[path.extname(file)] || !fs.existsSync(file)) return send(res, 404, { error: "Not found" });
      return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)]);
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      send(res, e.status || 500, { error: e instanceof UserError ? e.message : "Something went wrong. Please try again." });
    }
  });

  return { server, store, alerts, port };
}

if (require.main === module) {
  const envFile = path.join(__dirname, ".env");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  createApp().then(({ server, alerts, port }) => {
    server.listen(port, () => console.log(`BestDeals running at http://localhost:${port}`));
    // Daily by default: each checked product costs one search.
    const hours = Math.max(1, Number(process.env.CHECK_HOURS) || 24);
    setInterval(() => alerts.check().catch((e) => console.error(e.message)), hours * 3600e3).unref();
  }).catch((e) => {
    console.error("Could not start:", e.message);
    process.exit(1);
  });
}

module.exports = { createApp };

"use strict";
// SerpApi client with caching and a daily limit, so the free quota is not wasted.

const CACHE_HOURS = 6;
const MAX_CACHE = 200;

class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function createSerp(store, env = process.env) {
  const base = env.SERPAPI_BASE || "https://serpapi.com";
  const dailyLimit = Number(env.DAILY_SEARCH_LIMIT) || 30;

  const today = () => new Date().toISOString().slice(0, 10);

  function usage() {
    if (store.data.usage.day !== today()) store.data.usage = { day: today(), count: 0 };
    return store.data.usage;
  }

  const pending = new Map();

  // Identical searches made at the same moment share one request.
  function search(params, options) {
    const id = JSON.stringify([params, options]);
    if (!pending.has(id)) pending.set(id, run(params, options).finally(() => pending.delete(id)));
    return pending.get(id);
  }

  async function run(params, { maxAgeHours = CACHE_HOURS } = {}) {
    const key = new URLSearchParams(Object.entries(params).sort()).toString();
    const cached = store.data.cache[key];
    if (cached && Date.now() - cached.at < maxAgeHours * 3600e3) return cached.body;

    if (!env.SERPAPI_KEY) throw new UserError("Live prices are not set up yet. Add SERPAPI_KEY to the .env file and restart.", 503);
    if (usage().count >= dailyLimit) {
      if (cached) return cached.body;
      throw new UserError("Today's search limit is used up. Please try again tomorrow.", 429);
    }
    usage().count++;

    const url = `${base}/search.json?${key}&api_key=${encodeURIComponent(env.SERPAPI_KEY)}`;
    let res, body;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      body = await res.json();
    } catch (e) {
      usage().count--; // a request that failed does not use up the daily limit
      // The request address holds the key, so only the error itself is logged.
      console.error("SerpApi request failed:", e.name, e.cause?.code || e.message);
      const certificate = /CERT|SIGNATURE/.test(e.cause?.code || "");
      throw new UserError(certificate
        ? "This computer's antivirus blocked the secure connection. Start the site with start.bat and try again."
        : "The price service did not respond. Check your internet connection and try again.", 502);
    }
    if (!res.ok || body.error) {
      // "No results" is a normal answer, not a failure.
      if (/hasn't returned any results/i.test(body.error || "")) body = { shopping_results: [] };
      else {
        usage().count--;
        console.error("SerpApi error:", res.status, body.error);
        throw new UserError(res.status === 401 ? "The SerpApi key was not accepted. Check SERPAPI_KEY in the .env file and restart."
          : res.status === 429 ? "The SerpApi searches for this month or hour are used up. Try later, or check your account at serpapi.com."
          : "The price service returned an error. Please try again in a few minutes.", 502);
      }
    }
    store.data.cache[key] = { at: Date.now(), body };
    const keys = Object.keys(store.data.cache);
    if (keys.length > MAX_CACHE) delete store.data.cache[keys[0]];
    store.save();
    return body;
  }

  const region = { gl: "in", hl: "en", google_domain: "google.co.in", location: "India" };

  return {
    shopping: (q, extra = {}, options) => search({ engine: "google_shopping", q, ...region, ...extra }, options),
    amazon: (asin, options) => search({ engine: "amazon_product", asin, amazon_domain: "amazon.in" }, options),
    product: (pageToken) => search({ engine: "google_immersive_product", page_token: pageToken, more_stores: "true" }),
    searchesToday: () => ({ used: usage().count, limit: dailyLimit })
  };
}

module.exports = { createSerp, UserError };

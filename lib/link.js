"use strict";
// Turns a pasted store link into a product name. Store pages are never downloaded.

const SHORT_HOSTS = new Set(["amzn.in", "amzn.to", "amzn.eu", "a.co", "fkrt.it", "fkrt.cc", "fkrt.to", "dl.flipkart.com"]);
const NOISE = new Set(["buy", "online", "india", "in", "p", "dp", "product", "products", "goods", "item", "pd", "html", "php"]);
const STORE_NAMES = [["amazon", "Amazon"], ["amzn", "Amazon"], ["flipkart", "Flipkart"], ["fkrt", "Flipkart"], ["realme", "realme"],
  ["croma", "Croma"], ["reliancedigital", "Reliance Digital"], ["vijaysales", "Vijay Sales"], ["myntra", "Myntra"]];

function extractUrl(input) {
  const text = String(input);
  const full = text.match(/https?:\/\/[^\s<>"']+/i);
  if (full) return full[0].replace(/[).,;!\]]+$/, "");
  // Links copied without "https://".
  const bare = text.match(/(?:^|\s)((?:www\.|m\.|dl\.)?[a-z0-9-]+\.(?:in|com|co\.in|to)\/[^\s<>"']*)/i);
  return bare ? "https://" + bare[1] : null;
}

function storeName(host) {
  const hit = STORE_NAMES.find(([key]) => host.includes(key));
  return hit ? hit[1] : host.replace(/^www\./, "");
}

function cleanSlug(segment) {
  let text = segment;
  try { text = decodeURIComponent(segment); } catch { /* keep the raw text */ }
  const words = text.replace(/\.(html?|php)$/i, "").split(/[-_+\s]+/)
    // Product codes are dropped. They contain digits, unlike long words such as "Cancellation".
    .filter((w) => w && !NOISE.has(w.toLowerCase()) && !/^(itm[a-z0-9]+|(?=[a-z]*\d)[a-z0-9]{10,}|\d{5,})$/i.test(w));
  return words.slice(0, 10).join(" ");
}

function nameFromUrl(url) {
  const parts = url.pathname.split("/").filter(Boolean);
  const marker = parts.findIndex((s) => s === "dp" || s === "p");
  if (marker > 0) {
    const before = cleanSlug(parts[marker - 1]);
    if (before.split(" ").length >= 2) return before;
  }
  // Otherwise use the most descriptive hyphenated part of the path.
  const best = parts.map(cleanSlug).filter((s) => s.split(" ").length >= 2)
    .sort((a, b) => b.split(" ").length - a.split(" ").length)[0];
  return best || "";
}

// The Amazon product code, only for amazon.in (other Amazon sites sell in other currencies).
function asinOf(url) {
  if (!/(^|\.)amazon\.in$/i.test(url.hostname)) return null;
  const m = url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:\/|$)/i);
  return m ? m[1].toUpperCase() : null;
}

// Short links hold no name, so read only the redirect address. Limited to known short-link hosts.
async function expand(url, fetchFn = fetch) {
  let current = url;
  for (let hop = 0; hop < 4 && SHORT_HOSTS.has(current.hostname); hop++) {
    try {
      const res = await fetchFn(current, { redirect: "manual", signal: AbortSignal.timeout(6000) });
      const next = res.headers.get("location");
      if (!next) break;
      current = new URL(next, current);
    } catch { break; }
  }
  return current;
}

const TYPE_IT = 'Type the brand and model in the box instead, for example "realme Buds T310".';

// Returns { query, store, asin } or { needName, reason, action }.
async function parseInput(input, fetchFn) {
  const text = String(input || "").trim().slice(0, 2000);
  const ask = (reason, action = TYPE_IT, extra = {}) => ({ query: "", store: null, asin: null, ...extra, needName: true, reason, action });
  const raw = extractUrl(text);
  if (!raw) {
    return text.length < 3 ? ask("That is too short to search for.") : { query: text.slice(0, 120), store: null, asin: null, needName: false };
  }
  let url;
  try { url = new URL(raw); } catch { return ask("That link is not complete.", "Copy the whole link from the address bar and paste it again."); }
  url = await expand(url, fetchFn);
  const store = storeName(url.hostname);
  const searched = url.searchParams.get("k") || url.searchParams.get("q");
  if (searched && /\/(s|search|searchb)\/?$/i.test(url.pathname)) {
    return { query: searched.replace(/:relevance.*$/, "").slice(0, 120), store, asin: null, needName: false,
      note: "That was a search results page, so we searched for its words. For an exact match, open one product and copy its link." };
  }
  if (SHORT_HOSTS.has(url.hostname) && nameFromUrl(url).split(" ").length < 2) return ask(`We could not open this short ${store} link.`, "Open it in your browser, then copy the full link from the address bar.", { store });
  if (url.pathname.replace(/\//g, "").length < 2) return ask(`This is the ${store} home page, not a product.`, "Open the product you want, then copy its link.", { store });

  const asin = asinOf(url);
  const query = nameFromUrl(url).slice(0, 120);
  if (query.split(" ").length < 2 && !asin) return ask(`This ${store} link does not contain the product name.`, TYPE_IT, { store, query });
  return { query, store, asin, needName: false };
}

module.exports = { parseInput, nameFromUrl, extractUrl };

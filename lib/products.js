"use strict";
// Turns raw search results into offers, similar products and product details.

const { isSameProduct, isAccessory, categoryOf, coreTokens, screenSize, isTvQuery } = require("./match");
const { UserError } = require("./serpapi");

const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
const USED = /refurbished|renewed|pre.?owned|second hand|\bused\b|open box/i;

function toItem(r) {
  return {
    title: String(r.title || ""),
    store: String(r.source || "Unknown store"),
    price: Number(r.extracted_price) || 0,
    oldPrice: Number(r.extracted_old_price) || null,
    rating: Number(r.rating) || null,
    reviews: Number(r.reviews) || 0,
    image: safeUrl(r.thumbnail),
    link: safeUrl(r.product_link || r.link),
    delivery: String(r.delivery || ""),
    token: r.immersive_product_page_token || ""
  };
}

// Overseas resellers show converted prices that do not apply in India.
const OVERSEAS = /desertcart|ubuy|\.(ae|uk|sg|sa)\b|\bnorway\b/i;
const usable = (r) => r.price > 0 && !r.second_hand_condition && !USED.test(r.title) && !OVERSEAS.test(r.store);

function parseResults(body) {
  return (body.shopping_results || [])
    .map((r) => ({ ...toItem(r), second_hand_condition: r.second_hand_condition }))
    .filter(usable)
    .map(({ second_hand_condition, ...item }) => item);
}

function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Cheapest matching offer per store. Prices far below normal are usually accessories or fakes.
function matchingOffers(query, items) {
  const matches = items.filter((i) => isSameProduct(query, i.title));
  if (!matches.length) return [];
  // Very high prices are usually bulk or reseller listings and would exaggerate the saving.
  const middle = median(matches.map((m) => m.price));
  const floor = middle * 0.4;
  const perStore = new Map();
  for (const m of matches.filter((m) => m.price >= floor && m.price <= middle * 2).sort((a, b) => a.price - b.price)) {
    const key = m.store.toLowerCase();
    if (!perStore.has(key)) perStore.set(key, m);
  }
  return [...perStore.values()];
}

// A search-friendly name from a long store title.
function shortName(title) {
  // A TV's size and panel type identify it; cutting at the first bracket would lose them.
  const size = screenSize(title);
  if (size && categoryOf(title) === "smart tv") {
    const panel = String(title).match(/neo qled|qled|oled|mini[\s-]?led|crystal uhd|crystal|the frame/i)?.[0] || "";
    return [String(title).split(/\s+/)[0], size, "inch", panel, "4K TV"].filter(Boolean).join(" ");
  }
  const parts = String(title).split(/[|(,\[]| - /).map((s) => s.trim()).filter(Boolean);
  let name = parts.shift() || "";
  while (parts.length && name.split(/\s+/).length < 3) name += " " + parts.shift();
  return name.split(/\s+/).slice(0, 10).join(" ");
}

// The exact listing behind a pasted Amazon link.
async function amazonListing(serp, asin, options) {
  const body = await serp.amazon(asin, options);
  const p = body.product_results;
  if (!p?.title) return null;
  return {
    title: String(p.title), store: "Amazon.in", price: Number(p.extracted_price) || 0, oldPrice: Number(p.extracted_old_price) || null,
    rating: Number(p.rating) || null, reviews: Number(p.reviews) || 0, image: safeUrl(p.thumbnail),
    link: `https://www.amazon.in/dp/${asin}`, delivery: "Your link", token: ""
  };
}

// Well known stores, and their own search pages so the shopper can check them directly.
const MAJOR = [
  ["Amazon", /amazon/i, "https://www.amazon.in/s?k="],
  ["Flipkart", /flipkart|shopsy/i, "https://www.flipkart.com/search?q="],
  ["Croma", /croma/i, "https://www.croma.com/searchB?text="],
  ["Reliance Digital", /reliance ?digital/i, "https://www.reliancedigital.in/products?q="],
  ["Vijay Sales", /vijay ?sales/i, "https://www.vijaysales.com/search-listing?q="],
  ["Tata CLiQ", /tata ?cliq/i, "https://www.tatacliq.com/search/?searchCategory=all&text="],
  ["JioMart", /jiomart/i, "https://www.jiomart.com/search?q="]
];

// Says what happened to every listing, and why a well known store is not in the price list.
function coverage(body, query, offers) {
  const raw = (body.shopping_results || []).map((r) => ({ ...toItem(r), used: Boolean(r.second_hand_condition) || USED.test(r.title || "") }));
  const same = (r) => isSameProduct(query, r.title);
  const counts = { total: raw.length, used: 0, overseas: 0, different: 0 };
  for (const r of raw) {
    if (OVERSEAS.test(r.store)) counts.overseas++;
    else if (r.used) counts.used++;
    else if (!same(r)) counts.different++;
  }
  const missing = MAJOR.filter(([, pattern]) => !offers.some((o) => pattern.test(o.store))).map(([store, pattern, url]) => {
    const theirs = raw.filter((r) => pattern.test(r.store));
    let reason = "No listing from this store came back in the search results.";
    if (theirs.some((r) => same(r) && r.used)) reason = "Only a used or refurbished one was listed.";
    else if (theirs.some(same)) reason = "Its price was far from the others, so it was left out as unreliable.";
    else if (theirs.length) reason = `It listed a different model or variant: "${theirs[0].title.slice(0, 70)}"`;
    return { store, reason, link: url + encodeURIComponent(query) };
  });
  return { ...counts, missing };
}

// Why nothing matched, and what the shopper can do about it.
function explain(raw, items) {
  if (!raw.length) return {
    reason: "No online shop listing was found for this.",
    action: "Vehicles, bookings, services and many local items are not sold through shopping listings. For a product, type its brand and model."
  };
  if (!items.length) return {
    reason: "Only used, refurbished or overseas listings were found, and BestDeals compares new items sold in India.",
    action: "Try a newer model, or check the store you copied the link from."
  };
  return {
    reason: "Listings were found, but none could be confirmed as the same model. The link may hold only part of the product name.",
    action: "Type the brand and model number in the box, or pick one of the products below."
  };
}

async function compare(serp, query, { exact = null, ...options } = {}) {
  const body = await serp.shopping(query, {}, options);
  const items = parseResults(body);
  let offers = matchingOffers(query, items);
  if (exact?.price) {
    // Keep matches in a believable range around the pasted listing, and that listing for Amazon.
    offers = offers.filter((o) => o.price >= exact.price * 0.4 && o.price <= exact.price * 2.5 && !/^amazon(\.in)?$/i.test(o.store));
    offers = [...offers, exact].sort((a, b) => a.price - b.price);
  }
  if (!offers.length) {
    return { found: false, query, coverage: coverage(body, query, []), ...explain(body.shopping_results || [], items),
      suggestions: items.filter((i) => !isAccessory(i.title, query)).slice(0, 6).map((i) => i.title) };
  }
  // The pasted listing, else the English listing with the most reviews, describes the product.
  const hindi = (o) => Number(/[\u0900-\u097F]/.test(o.title));
  const main = exact?.price ? exact : [...offers].sort((a, b) => hindi(a) - hindi(b) || b.reviews - a.reviews)[0];
  const token = main.token || [...offers].filter((o) => o.token).sort((a, b) => b.reviews - a.reviews)[0]?.token || "";
  return {
    found: true,
    query,
    note: [
      exact && !exact.price ? "Amazon shows no price for your link right now, so it may be out of stock there." : "",
      offers.length <= 2 ? `Only ${offers.length === 1 ? "one store" : "two stores"} listed this exact product. See "Why other stores are not shown" below the prices.` : "",
      isTvQuery(query) ? "TV series can differ between shops with the same size and screen type, so check the model number." : ""
    ].filter(Boolean).join(" "),
    single: offers.length === 1,
    coverage: coverage(body, query, offers),
    product: { title: main.title, image: main.image, rating: main.rating, reviews: main.reviews, token, category: categoryOf(`${query} ${main.title}`) },
    offers,
    lowest: offers[0].price,
    highest: offers[offers.length - 1].price
  };
}

async function similar(serp, query, category, price) {
  const cat = categoryOf(category || "") || categoryOf(query);
  if (!cat || !(price > 0)) return { items: [], reason: "Similar products are not available for this kind of item." };
  const min = Math.floor(price * 0.85), max = Math.ceil(price * 1.15);
  const seen = new Set();
  const result = [];
  // Only the same kind of product, inside the price range.
  const collect = (items) => {
    for (const item of items) {
      if (item.price < min || item.price > max || categoryOf(item.title) !== cat) continue;
      if (isAccessory(item.title, cat) || isSameProduct(query, item.title)) continue;
      // Without a model number, three words are enough to spot the same item listed twice.
      const core = coreTokens(item.title);
      const key = (core.some((w) => /\d/.test(w)) ? core : core.slice(0, 3)).join(" ");
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
  };
  // SerpApi's price filter returns nothing for India, so the range is applied here.
  collect(parseResults(await serp.shopping(`${cat} under ${max}`)));
  // A narrow range can leave too few, so search once more. Keep what we have if that fails.
  if (result.length < 3) {
    try { collect(parseResults(await serp.shopping(`best ${cat} price ${min} to ${max}`))); }
    catch (e) { if (!result.length) throw e; }
  }
  return { items: result.slice(0, 8), min, max };
}

async function details(serp, token) {
  if (!token) throw new UserError("No details are available for this product.", 404);
  const p = (await serp.product(token)).product_results || {};
  const reviews = (p.user_reviews || []).map((r) => ({
    title: String(r.title || ""), text: String(r.text || ""), author: String(r.user_name || "Shopper"),
    source: String(r.source || ""), rating: Number(r.rating) || 0, date: String(r.date || "")
  })).filter((r) => r.text);
  return {
    title: p.title || "",
    brand: p.brand || "",
    rating: Number(p.rating) || null,
    reviewCount: Number(p.reviews) || 0,
    description: p.about_the_product?.description || "",
    specs: (p.about_the_product?.features || []).filter((f) => f.title && f.value).map((f) => [String(f.title), String(f.value)]),
    ratings: (p.ratings || []).map((r) => ({ stars: Number(r.stars), amount: Number(r.amount) || 0 })),
    bestReviews: reviews.filter((r) => r.rating >= 4).sort((a, b) => b.rating - a.rating || b.text.length - a.text.length).slice(0, 5),
    criticalReviews: reviews.filter((r) => r.rating && r.rating <= 3).sort((a, b) => b.text.length - a.text.length).slice(0, 3),
    stores: (p.stores || []).map((s) => ({
      store: String(s.name || ""), title: String(s.title || ""), price: Number(s.extracted_price) || 0,
      total: Number(s.extracted_total) || Number(s.extracted_price) || 0, shipping: String(s.shipping || ""),
      link: safeUrl(s.link), rating: Number(s.rating) || null
    })).filter((s) => s.price > 0 && !OVERSEAS.test(s.store) && !USED.test(`${s.title} ${s.store}`))
  };
}

module.exports = { coverage, compare, similar, details, matchingOffers, parseResults, shortName, amazonListing };

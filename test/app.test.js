"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { isSameProduct, categoryOf } = require("../lib/match");
const { parseInput } = require("../lib/link");
const { createApp } = require("../server");
const { bestSpecs } = require("../public/specs");
const { shortName, coverage } = require("../lib/products");
const { createMock, state } = require("./mock-serpapi");

test("matching keeps the same model only", () => {
  assert.ok(isSameProduct("realme Buds T310", "realme Buds T310 Truly Wireless (Black)"));
  assert.ok(isSameProduct("realme Buds Air 6", "realme Buds Air6 TWS"));
  assert.ok(!isSameProduct("realme Buds Air 6", "realme Buds Air 6 Pro"));
  assert.ok(!isSameProduct("realme Buds Air 6 Pro", "realme Buds Air 6"));
  assert.ok(!isSameProduct("realme Buds T310", "realme Buds T300"));
  assert.ok(!isSameProduct("realme Buds T310", "Cover for realme Buds T310"));
  assert.ok(!isSameProduct("realme Buds T310", "Realme Buds T310 के साथ इस्तेमाल होने वाला केस कवर"));
  assert.ok(!isSameProduct("realme Buds T310", "Buds T310 True Wireless Earbuds for realme"));
  assert.ok(isSameProduct("realme Buds T310", "realme Buds T310 12.4mm ड्राइवर के साथ ब्लूटूथ हेडसेट"));
});

test("sizes, straps and categories are read correctly", () => {
  assert.ok(!isSameProduct("Daikin 1.5 Ton 3 Star Split AC", "Voltas 1.5 Ton Split AC"));
  assert.ok(!isSameProduct("Daikin 1.5 Ton 3 Star Split AC", "Daikin 1 Ton Window AC"));
  assert.ok(isSameProduct("Noise Pulse 2", "Noise Pulse 2 Smart Watch with Silicone Strap"));
  assert.ok(!isSameProduct("Noise Pulse 2", "Silicone Strap for Noise Pulse 2"));
  assert.strictEqual(categoryOf("boAt Bassheads 100 wired earphones"), "earphones");
  assert.strictEqual(categoryOf("Daikin 1.5 Ton Split AC"), "air conditioner");
});

test("the category follows the product, not its features", () => {
  const cases = {
    "Samsung Galaxy S26 Plus 5G 50MP Camera": "smartphone",
    "realme P4 5G with 7000mAh Battery and 80W Charger, AI Camera": "smartphone",
    "OnePlus Nord CE4 Lite": "smartphone",
    "HP 15 Laptop with Backpack": "laptop",
    "ASUS Vivobook 16, Intel Core i5, 16GB RAM": "laptop",
    "Samsung Galaxy Tab S9 5G": "tablet",
    "Redmi Watch 5 Lite": "smartwatch",
    "Canon EOS R50 Mirrorless Camera": "camera"
  };
  for (const [title, category] of Object.entries(cases)) assert.strictEqual(categoryOf(title), category, title);
  // Every category name must be recognised again when it comes back from the page.
  for (const category of new Set(Object.values(cases))) assert.strictEqual(categoryOf(category), category);
  for (const category of ["iron box", "table fan", "wifi router", "smart tv", "earphones"]) assert.strictEqual(categoryOf(category), category);
});

test("better specifications are picked only when comparable", () => {
  assert.deepStrictEqual(bestSpecs("RAM", ["8 GB", "12 GB", "6GB"]), [1]);
  assert.deepStrictEqual(bestSpecs("Storage", ["1 TB SSD", "512 GB", undefined]), [0]);
  assert.deepStrictEqual(bestSpecs("Weight", ["1.3 kg", "1500 g"]), [0]);
  assert.deepStrictEqual(bestSpecs("Battery Life", ["40 hours", "40 h"]), []);
  assert.deepStrictEqual(bestSpecs("Colour", ["8 GB", "12 GB"]), []);
});

test("storage is not read as Plus, and TVs match by size and screen type", () => {
  assert.ok(!isSameProduct("Samsung Galaxy S26 Plus 5G", "Samsung Galaxy S26 5G 12+256GB Fresh"));
  assert.ok(isSameProduct("Samsung Galaxy S26 Plus 5G", "Samsung Galaxy S26+ 12/256GB"));
  const name = shortName("Samsung 75 inch (189cm) Crystal UHD 4K Vision AI 2026 Smart TV | UA75UE85AHULXL");
  assert.strictEqual(name, "Samsung 75 inch Crystal UHD 4K TV");
  assert.ok(isSameProduct(name, "SAMSUNG Crystal UHD 189 cm 4K Smart TV"));
  assert.ok(!isSameProduct(name, "Samsung 75 inch Neo QLED 4K Smart TV"));
  assert.ok(!isSameProduct(name, "Samsung 55 inch Crystal UHD 4K TV"));
});

test("missing stores get a reason and a search link", () => {
  const body = { shopping_results: [{ title: "realme Buds T300", source: "Croma", extracted_price: 1999 }] };
  const { missing, different } = coverage(body, "realme Buds T310", []);
  assert.strictEqual(different, 1);
  assert.match(missing.find((m) => m.store === "Croma").reason, /different model/);
  assert.match(missing.find((m) => m.store === "Flipkart").link, /^https:\/\/www\.flipkart\.com\/search\?q=realme/);
});

test("fans are recognised for similar products", () => {
  assert.strictEqual(categoryOf("ACTIVA JETTA 1200MM BLDC Ceiling Fan with Remote"), "ceiling fan");
});

test("product names are read from store links", async () => {
  const amazon = await parseInput("https://www.amazon.in/realme-Buds-T310-Cancellation-Earbuds/dp/B0D5YCYS1G/ref=x");
  assert.match(amazon.query, /^realme Buds T310/);
  assert.strictEqual(amazon.store, "Amazon");
  const flipkart = await parseInput("Look https://www.flipkart.com/realme-buds-t310-bluetooth/p/itm123abc?pid=Z");
  assert.strictEqual(flipkart.query, "realme buds t310 bluetooth");
  assert.strictEqual((await parseInput("https://www.realme.com/in/realme-buds-t310")).query, "realme buds t310");
  assert.strictEqual((await parseInput("https://www.amazon.in/dp/B0D5YCYS1G")).asin, "B0D5YCYS1G");
  assert.match((await parseInput("https://www.amazon.in/Sony-Noise-Cancellation-Headphones/dp/B0D5YCYS1G")).query, /Cancellation/);
  assert.match((await parseInput("https://www.croma.com/sony-ht-s20r-400w-bluetooth-home-theatre/p/224037")).query, /^sony ht s20r/);
  assert.match((await parseInput("https://www.vijaysales.com/p/221234/sony-ht-s20r-soundbar")).query, /^sony ht s20r/);
  assert.strictEqual((await parseInput("www.flipkart.com/realme-buds-t310/p/itm123")).query, "realme buds t310");
  assert.strictEqual((await parseInput("https://www.amazon.in/s?k=realme+buds")).query, "realme buds");
  const app = await parseInput("https://dl.flipkart.com/dl/realme-buds-t310/p/itm123", async () => ({ headers: new Headers() }));
  assert.strictEqual(app.query, "realme buds t310");
  for (const link of ["https://www.flipkart.com/", "https://buy.realme.com/in/goods/828"]) {
    const result = await parseInput(link);
    assert.ok(result.needName && result.reason && result.action, link);
  }
  const short = await parseInput("https://amzn.in/d/abc", async () => ({ headers: new Headers({ location: "https://www.amazon.in/realme-Buds-T310/dp/B0D5YCYS1G" }) }));
  assert.strictEqual(short.query, "realme Buds T310");
});

test("search, details, similar products and price alert", async (t) => {
  const mock = createMock();
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bd-"));
  const env = { SERPAPI_KEY: "test", SERPAPI_BASE: `http://127.0.0.1:${mock.address().port}`, DATA_FILE: path.join(dir, "db.json"), CRON_SECRET: "s3cret" };
  const app = await createApp(env);
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { app.server.close(); mock.close(); await app.store.flush(); fs.rmSync(dir, { recursive: true, force: true }); });

  const post = async (url, body) => {
    const res = await fetch(base + url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  const found = (await post("/api/analyze", { input: "realme Buds T310" })).body;
  assert.deepStrictEqual(found.offers.map((o) => o.store), ["Amazon.in", "Flipkart", "realme"]);
  assert.strictEqual(found.lowest, 2199);

  const similar = (await post("/api/similar", { query: found.query, category: found.product.category, price: found.lowest })).body;
  assert.deepStrictEqual(similar.items.map((i) => i.store), ["Amazon.in", "Flipkart"]);

  const details = (await post("/api/details", { token: found.product.token })).body;
  assert.deepStrictEqual(details.specs, [["Battery", "40 h"]]);
  assert.strictEqual(details.bestReviews.length, 1);

  const linked = (await post("/api/analyze", { input: "https://www.amazon.in/dp/B0D5YCYS1G" })).body;
  assert.strictEqual(linked.offers[0].store, "Amazon.in");
  assert.strictEqual(linked.lowest, 2099);
  assert.strictEqual(linked.asin, "B0D5YCYS1G");
  assert.strictEqual((await post("/api/analyze", { input: "https://www.amazon.in/dp/B000000000" })).body.needName, true);

  assert.strictEqual((await post("/api/alerts", { email: "bad", query: "realme Buds T310", target: 100 })).status, 400);
  const logs = [];
  t.mock.method(console, "log", (line) => logs.push(line));
  await post("/api/alerts", { email: "a@example.com", query: "realme Buds T310", target: 2000 });
  const id = logs.join(" ").match(/confirm\?id=([0-9a-f-]{36})/)[1];

  // Opening the link alone must not confirm; pressing the button does.
  await fetch(`${base}/alerts/confirm?id=${id}`);
  assert.strictEqual(app.store.data.alerts[0].confirmed, false);
  assert.strictEqual((await fetch(`${base}/alerts/confirm?id=${id}`, { method: "POST" })).status, 200);

  assert.strictEqual((await fetch(`${base}/api/cron?key=wrong`)).status, 403);
  assert.strictEqual((await app.alerts.check()).sent, 0);
  state.price = 1899;
  for (const key of Object.keys(app.store.data.cache)) delete app.store.data.cache[key];
  assert.strictEqual((await app.alerts.check()).sent, 1);
  assert.strictEqual((await app.alerts.check()).sent, 0, "no duplicate email");

  const deals = await (await fetch(base + "/api/deals")).json();
  assert.strictEqual(deals.length, 3);

  // An alert made from an Amazon link follows that listing.
  logs.length = 0;
  await post("/api/alerts", { email: "b@example.com", query: linked.query, asin: linked.asin, target: 2100 });
  app.alerts.confirm(logs.join(" ").match(/confirm\?id=([0-9a-f-]{36})/)[1]);
  assert.strictEqual(app.store.data.alerts.at(-1).asin, "B0D5YCYS1G");
  assert.strictEqual((await app.alerts.check()).sent, 1);
  assert.strictEqual((await fetch(base + "/", { method: "HEAD" })).status, 200);

  assert.strictEqual((await fetch(`${base}/..%2fserver.js`)).status, 404);
  assert.strictEqual((await fetch(`${base}/.env`)).status, 404);
});

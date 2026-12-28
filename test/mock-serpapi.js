"use strict";
// A stand-in for SerpApi with made-up data, used only by the tests.
const http = require("node:http");

const row = (title, source, price, extra = {}) => ({
  title, source, extracted_price: price, rating: 4.2, reviews: 1200,
  product_link: "https://example.com/p", immersive_product_page_token: "tok-" + price, ...extra
});

const state = { price: 2199 };

function results(params) {
  if (/ (under|to) \d+$/.test(params.get("q"))) {
    return [row("boAt Airdopes 800 Wireless Earbuds", "Amazon.in", 1999), row("OnePlus Nord Buds 3", "Flipkart", 2299),
      row("realme Buds T310 Black", "Croma", 2199), row("Silicone Case Cover for Earbuds", "X", 2000), row("Noise Buds N1", "X", 9999)];
  }
  return [
    row("realme Buds T310 Truly Wireless Earbuds (Black)", "Amazon.in", state.price),
    row("realme Buds T310 ANC", "Flipkart", 2299),
    row("realme Buds T310", "realme", 2499),
    row("realme Buds T300", "Croma", 1999),
    row("Cover for realme Buds T310", "Meesho", 199),
    row("realme Buds T310 (Refurbished)", "Cashify", 900)
  ];
}

function createMock() {
  return http.createServer((req, res) => {
    const params = new URL(req.url, "http://local").searchParams;
    const body = params.get("engine") === "amazon_product"
      ? (params.get("asin") === "B000000000" ? {} : { product_results: { title: "realme Buds T310 Truly Wireless Earbuds with 46dB ANC, 40H", extracted_price: 2099, rating: 4.1, reviews: 50 } })
      : params.get("engine") === "google_immersive_product"
      ? { product_results: {
          title: "realme Buds T310", rating: 4.3, reviews: 800,
          about_the_product: { description: "Test description", features: [{ title: "Battery", value: "40 h" }] },
          ratings: [{ stars: 5, amount: 60 }, { stars: 1, amount: 10 }],
          user_reviews: [{ title: "Great", text: "Good sound", rating: 5, user_name: "A" }, { title: "Poor", text: "<img src=x onerror=alert(1)>", rating: 2, user_name: "B" }],
          stores: [{ name: "Reliance Digital", extracted_price: 2399, link: "https://example.com/rd" }]
        } }
      : { shopping_results: results(params) };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
}

module.exports = { createMock, state };

if (require.main === module) createMock().listen(4545, "127.0.0.1", () => console.log("Mock SerpApi on 4545"));

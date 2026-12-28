/* BestDeals front end */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "₹" + Math.round(n).toLocaleString("en-IN");

  let current = null;    // result of the latest search
  let details = null;    // ratings, reviews and specs of the searched product
  let similar = [];
  let picked = [];       // indexes of similar products ticked for comparison
  let tab = "reviews";
  let searchId = 0;      // ignores replies from older searches
  let specCache = new Map(); // specifications already loaded for similar products
  let loadingSpecs = false;

  const storage = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem("bd_" + key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem("bd_" + key, JSON.stringify(value)); } catch { /* storage blocked */ } }
  };
  let saved = storage.get("saved", []);

  // Shared by everyone using the site; the day starts at 00:00 UTC.
  async function showQuota() {
    try {
      const { searches } = await api("/api/status");
      const reset = new Date(new Date().setUTCHours(24, 0, 0, 0)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
      const left = Math.max(0, searches.limit - searches.used);
      $("#quota").innerHTML = `<b>${left} of ${searches.limit}</b> searches left today<small>Shared by all visitors · resets ${esc(reset)}</small>`;
      $("#quota").classList.toggle("low", left <= 5);
      $("#quota").hidden = false;
    } catch { /* the counter is optional */ }
  }

  async function api(path, body) {
    let res;
    try {
      res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
    } catch {
      throw new Error("Cannot reach the BestDeals server. Start it with start.bat, then try again.");
    }
    const data = await res.json().catch(() => ({}));
    if (body) showQuota(); // a request with a body may have used a search
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  let toastTimer;
  function toast(text) {
    const el = $("#toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2500);
  }

  const stars = (rating, count) => rating
    ? `<span class="stars">★ ${rating.toFixed(1)}</span> <span class="hint">${count ? count.toLocaleString("en-IN") + " reviews" : ""}</span>`
    : `<span class="hint">No rating yet</span>`;
  const image = (src, alt) => src ? `<img class="thumb" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">` : "";

  // Why a well known store is missing from the price list, with links to check it.
  function leftOut(c) {
    const left = [c.different && `${c.different} other models or variants`, c.overseas && `${c.overseas} from overseas resellers`,
      c.used && `${c.used} used or refurbished`].filter(Boolean).join(", ");
    return `${c.total} listings were checked${left ? `. Left out: ${left}` : ""}.`;
  }
  function coverageHtml(c) {
    if (!c || !c.missing.length) return "";
    return `<article class="store-missing">
      <b>⚠️ Missing stores</b>
      <p class="hint">${leftOut(c)} A store missing here may still sell it.</p>
      <div class="chips">${c.missing.map((m) => `<a class="btn" href="${esc(m.link)}" target="_blank" rel="noopener noreferrer" title="${esc(m.reason)}">🔍 Search ${esc(m.store)}</a>`).join("")}</div>
      <details><summary>Why is each one missing?</summary>
        ${c.missing.map((m) => `<p><b>${esc(m.store)}:</b> ${esc(m.reason)}</p>`).join("")}</details>
    </article>`;
  }

  // A coloured initial for each store.
  function avatar(name) {
    const tone = [...String(name)].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 6;
    return `<span class="avatar tone${tone}" aria-hidden="true">${esc(String(name).charAt(0).toUpperCase())}</span>`;
  }

  async function loadDeals() {
    try {
      const deals = await api("/api/deals");
      const html = deals.map((d) => `<button type="button" class="deal" data-example="${esc(d.name)}">
        <span class="deal-icon">${esc(d.icon)}</span>
        <span><small>${esc(d.tag)} · ${esc(d.type)}</small><b>${esc(d.name)}</b>
        <span class="deal-price">${d.price ? `${money(d.price)} <small>seen ${esc(d.day)}</small>` : "Check price →"}</span></span></button>`).join("");
      document.querySelectorAll(".deals").forEach((el) => { el.innerHTML = html; });
    } catch { document.querySelectorAll(".deals-block").forEach((el) => { el.hidden = true; }); }
  }

  /* ---------- Search ---------- */
  async function search(input) {
    const id = ++searchId;
    const button = $("#searchForm button[type=submit]");
    button.disabled = true;
    $("#results").hidden = true;
    $("#home").hidden = true;
    $("#how").hidden = true;
    window.scrollTo({ top: 0 });
    $("#status").innerHTML = `<div class="loading"><span class="spinner"></span>Reading your link and checking stores…</div>
      <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>`;
    try {
      const data = await api("/api/analyze", { input });
      if (id !== searchId) return;
      const help = `<p><b>Why:</b> ${esc(data.reason)}</p><p><b>What to do:</b> ${esc(data.action)}</p>`;
      if (data.needName) {
        $("#status").innerHTML = `<div class="card"><h2>We could not read the product</h2>${help}</div>`;
        $("#input").value = data.query || "";
        $("#input").focus();
      } else if (!data.found) {
        $("#status").innerHTML = `<div class="card"><h2>No prices for "${esc(data.query)}"</h2>${help}
          ${data.suggestions.length ? `<div class="actions">${data.suggestions.map((s) => `<button class="btn" data-example="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
          </div>${coverageHtml(data.coverage)}`;
      } else {
        $("#status").innerHTML = data.note ? `<div class="banner" ${data.single ? 'id="singleNote"' : ""}>${esc(data.note)}</div>` : "";
        show({ ...data, input }, id);
      }
    } catch (e) {
      if (id === searchId) $("#status").innerHTML = `<div class="banner error">${esc(e.message)}</div>`;
    } finally {
      if (id === searchId) button.disabled = false;
    }
  }

  function show(data, id) {
    current = data;
    details = null;
    similar = [];
    picked = [];
    specCache = new Map();
    loadingSpecs = false;
    $("#results").hidden = false;
    renderProduct();
    renderOffers(data.offers);
    renderAlert();
    renderHistory();
    BD.addHistory({ query: data.query, input: data.input, title: data.product.title, image: data.product.image,
      price: data.lowest, store: data.offers[0].store, stores: data.offers.length });
    renderTab();
    renderCompare();
    loadDetails(id);
    loadSimilar(id);
  }

  function renderProduct() {
    const { product, lowest, highest, offers, pastedStore, query } = current;
    const isSaved = saved.some((s) => s.query === query);
    const keySpecs = (details?.specs || []).filter(([k, v]) => `${k}${v}`.length < 40).slice(0, 4);
    $("#productCard").innerHTML = `${image(product.image, product.title)}
      <div>
        <h2>${esc(product.title)}</h2>
        <div class="chips">
          ${product.rating ? `<span class="chip rating">★ ${product.rating.toFixed(1)}${product.reviews ? ` (${product.reviews.toLocaleString("en-IN")} reviews)` : ""}</span>` : `<span class="chip">No rating yet</span>`}
          <span class="chip ok">${offers.length} store${offers.length === 1 ? "" : "s"} compared</span>
        </div>
        ${keySpecs.length ? `<p class="key-specs">${keySpecs.map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(" • ")}</p>` : ""}
        <div><span class="price">${money(lowest)}</span> at <b>${esc(offers[0].store)}</b>
          ${highest > lowest ? `<span class="save">Save up to ${money(highest - lowest)}</span>` : ""}</div>
        ${pastedStore ? `<p class="hint">Matched from your ${esc(pastedStore)} link as "${esc(query)}". Check that the model is right.</p>` : ""}
        <div class="actions">
          <button class="btn ${isSaved ? "on" : ""}" id="saveBtn" aria-pressed="${isSaved}">${isSaved ? "♥ Saved" : "♡ Save"}</button>
          <button class="btn primary" data-cart="0">🛒 Add to cart</button>
          <button class="btn" id="shareBtn">Copy share link</button>
        </div>
      </div>`;
  }

  function renderOffers(offers) {
    const best = offers[0].price;
    $("#offers").innerHTML = offers.map((o, i) => `
      <article class="offer ${o.price === best ? "best" : ""}">
        <div class="offer-head">${avatar(o.store)}<b>${esc(o.store)}</b>${o.price === best ? '<span class="flag">🏆 Lowest price</span>' : ""}</div>
        <strong>${money(o.price)}</strong>
        <small>${o.price > best ? `${money(o.price - best)} more` : "Best price found"}${o.delivery || o.shipping ? ` · ${esc(o.delivery || o.shipping)}` : ""}</small>
        <small title="${esc(o.title)}">${esc(o.title)}</small>
        <div class="offer-actions">
          ${o.link ? `<a class="btn go" href="${esc(o.link)}" target="_blank" rel="noopener noreferrer">${/\/\/(www\.)?google\./.test(o.link) ? "View on Google" : "Go to store"} ↗</a>` : ""}
          <button class="btn" data-cart="${i}" aria-label="Add the ${esc(o.store)} offer to cart">🛒</button>
        </div>
      </article>`).join("") + coverageHtml(current.coverage);
    animateStyles();
  }

  // The security policy blocks inline style attributes, so set delays from script.
  function animateStyles() {
    document.querySelectorAll(".offer").forEach((el, i) => { el.style.animationDelay = i * 40 + "ms"; });
  }

  // Add stores found on the product page that the first search did not list, and use their direct links.
  function mergeStores(stores) {
    const core = current.offers.map((o) => ({ ...o }));
    const usual = current.offers[0].price;
    for (const s of stores) {
      if (s.price < usual * 0.4 || s.price > usual * 2) continue;
      const found = core.find((o) => o.store.toLowerCase() === s.store.toLowerCase());
      if (!found) core.push({ store: s.store, title: s.title, price: s.price, link: s.link, shipping: s.shipping });
      else if (found.delivery !== "Your link" && s.link && s.price <= found.price) Object.assign(found, { price: s.price, link: s.link, shipping: s.shipping });
    }
    current.offers = core.sort((a, b) => a.price - b.price);
    current.lowest = current.offers[0].price;
    current.highest = current.offers[current.offers.length - 1].price;
  }

  async function loadDetails(id) {
    try {
      const data = await api("/api/details", { token: current.product.token });
      if (id !== searchId) return;
      details = data;
      if (data.stores.length) {
        const before = current.lowest;
        mergeStores(data.stores);
        if (current.offers.length > 1) $("#singleNote")?.remove();
        if (current.lowest !== before && !$("#alertMsg").textContent) renderAlert();
        renderProduct();
        renderOffers(current.offers);
        renderHistory();
        // Stores found on the product page are no longer missing.
        const shown = current.offers.map((o) => o.store.toLowerCase().replace(/[^a-z]/g, ""));
        if (current.coverage) {
          current.coverage.missing = current.coverage.missing.filter((m) => !shown.some((n) => n.includes(m.store.toLowerCase().replace(/[^a-z]/g, ""))));
          renderOffers(current.offers);
        }
      }
    } catch (e) {
      if (id !== searchId) return;
      details = { error: e.message, specs: [], ratings: [], bestReviews: [], criticalReviews: [] };
    }
    renderTab();
    renderProduct();
    renderCompare();
  }

  function renderTab() {
    const body = $("#tabBody");
    document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    if (!details) { body.innerHTML = `<div class="loading"><span class="spinner"></span>Loading details…</div>`; return; }
    if (details.error) { body.innerHTML = `<p class="hint">${esc(details.error)}</p>`; return; }
    if (tab === "specs") {
      body.innerHTML = `${details.description ? `<p>${esc(details.description)}</p>` : ""}` + (details.specs.length
        ? `<div class="table-wrap"><table><tbody>${details.specs.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="hint">No specifications were listed for this product.</p>`);
      return;
    }
    const total = details.ratings.reduce((sum, r) => sum + r.amount, 0);
    const review = (r, low) => `<blockquote class="review ${low ? "low" : ""}">
      <span class="stars">${"★".repeat(Math.round(r.rating))}</span> <b>${esc(r.title)}</b>
      <p>${esc(r.text)}</p><span class="hint">${esc([r.author, r.source, r.date].filter(Boolean).join(" · "))}</span></blockquote>`;
    body.innerHTML = `<p>${stars(details.rating, details.reviewCount)}</p>
      ${total ? `<div class="bars">${[...details.ratings].sort((a, b) => b.stars - a.stars).map((r) =>
        `<div><span>${r.stars} ★</span><progress max="${total}" value="${r.amount}"></progress><span class="hint">${Math.round(r.amount / total * 100)}%</span></div>`).join("")}</div>` : ""}
      ${details.bestReviews.length ? `<h3>Best reviews</h3>${details.bestReviews.map((r) => review(r)).join("")}` : ""}
      ${details.criticalReviews.length ? `<h3>Critical reviews</h3>${details.criticalReviews.map((r) => review(r, true)).join("")}` : ""}
      ${!details.bestReviews.length && !details.criticalReviews.length ? '<p class="hint">No written reviews were found.</p>' : ""}`;
  }

  /* ---------- Similar products and comparison ---------- */
  async function loadSimilar(id) {
    const box = $("#similar");
    box.innerHTML = `<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>`;
    $("#similarTitle").textContent = "Similar products";
    try {
      const data = await api("/api/similar", { query: current.query, category: current.product.category, price: current.lowest });
      if (id !== searchId) return;
      similar = data.items;
      if (data.min) $("#similarTitle").textContent = `Similar products from ${money(data.min)} to ${money(data.max)}`;
      box.innerHTML = similar.length ? similar.map((p, i) => `
        <article class="item">
          ${image(p.image, p.title)}
          <h3 title="${esc(p.title)}">${esc(p.title)}</h3>
          <div>${stars(p.rating, p.reviews)}</div>
          <div><span class="price">${money(p.price)}</span> <span class="hint">${esc(p.store)}</span></div>
          <div class="actions">
            <button class="btn" data-pick="${i}" aria-pressed="false">+ Compare</button>
            <button class="btn" data-example="${esc(p.title)}">All prices</button>
            <button class="btn" data-cart-similar="${i}" aria-label="Add to cart">🛒</button>
          </div>
        </article>`).join("") : `<p class="hint">${esc(data.reason || "No similar products found in this price range.")}</p>`;
      renderCompare();
    } catch (e) {
      if (id === searchId) box.innerHTML = `<p class="hint">${esc(e.message)}</p>`;
    }
  }

  function togglePick(i) {
    if (picked.includes(i)) picked = picked.filter((x) => x !== i);
    else if (picked.length >= 3) return toast("Pick up to 3 products");
    else picked.push(i);
    document.querySelectorAll("[data-pick]").forEach((b) => {
      const on = picked.includes(Number(b.dataset.pick));
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
      b.textContent = on ? "✓ Comparing" : "+ Compare";
    });
    renderCompare();
  }

  // Your product beside the ticked ones (or the first two). Price and rating cost no search; specifications load on request.
  const comparing = () => (picked.length ? picked.map((i) => similar[i]) : similar.slice(0, 2));

  function renderCompare() {
    const columns = [
      { title: current.product.title, price: current.lowest, rating: current.product.rating, specs: details?.specs || [] },
      ...comparing().map((p) => ({ title: p.title, price: p.price, rating: p.rating, specs: specCache.get(p.token) || [] }))
    ];
    const maps = columns.map((c) => new Map(c.specs.map(([k, v]) => [k.toLowerCase(), v])));
    const labels = new Map(columns.flatMap((c) => c.specs.map(([k]) => [k.toLowerCase(), k])));
    const cheapest = Math.min(...columns.map((c) => c.price));
    const top = Math.max(...columns.map((c) => c.rating || 0));
    const many = columns.length > 1;
    const row = (label, cell) => `<tr><th scope="row">${esc(label)}</th>${columns.map((c, i) => `<td>${cell(c, i)}</td>`).join("")}</tr>`;
    const waiting = comparing().some((p) => !specCache.has(p.token));
    $("#compare").innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th></th>${columns.map((c, i) => `<th scope="col"><span class="name" title="${esc(c.title)}">${esc(c.title)}</span>${i === 0 ? '<span class="hint">This product</span>' : ""}</th>`).join("")}</tr></thead>
      <tbody>
      ${row("Price", (c) => many && c.price === cheapest ? `<span class="save">${money(c.price)}</span>` : money(c.price))}
      ${row("Rating", (c) => c.rating ? `<span class="${many && c.rating === top ? "save" : ""}">★ ${c.rating.toFixed(1)}</span>` : "-")}
      ${[...labels].map(([key, label]) => {
        const values = maps.map((m) => m.get(key));
        const best = bestSpecs(label, values);
        return row(label, (c, i) => best.includes(i) ? `<span class="save">${esc(values[i])}</span>` : esc(values[i] || "-"));
      }).join("")}
    </tbody></table></div>
    <div class="table-foot">
      ${waiting ? `<button class="btn primary" id="compareBtn" type="button" ${loadingSpecs ? "disabled" : ""}>${loadingSpecs ? "Loading…" : "Load their specifications"}</button>
        <span class="hint">Uses 1 search for each product.</span>` : ""}
      ${!many ? '<span class="hint">No similar products to compare yet.</span>' : ""}
      ${many && !waiting && !labels.size ? '<span class="hint">These listings have no specification data.</span>' : ""}
    </div>`;
  }

  async function compareSpecs() {
    const id = searchId;
    loadingSpecs = true;
    renderCompare();
    await Promise.all(comparing().filter((p) => !specCache.has(p.token)).map((p) =>
      api("/api/details", { token: p.token }).then((d) => { if (id === searchId) specCache.set(p.token, d.specs); }).catch((e) => toast(e.message))));
    if (id !== searchId) return;
    loadingSpecs = false;
    renderCompare();
  }

  /* ---------- Alerts and history ---------- */
  function renderAlert() {
    const price = current.lowest;
    const range = $("#targetRange");
    range.min = Math.floor(price * 0.5);
    range.max = Math.ceil(price);
    range.value = $("#target").value = Math.floor(price * 0.9);
    $("#targetOut").textContent = money(range.value);
    $("#email").value = BD.email() || storage.get("email", "");
    $("#alertMsg").textContent = "";
  }

  // Real prices only: one point for each day BestDeals checked this product.
  function renderHistory() {
    const today = new Date().toISOString().slice(0, 10);
    const points = (current.history || []).map((p) => ({ ...p }));
    const last = points[points.length - 1];
    if (last?.day === today) last.price = current.lowest;
    else points.push({ day: today, price: current.lowest });

    const now = current.lowest;
    const prices = points.map((p) => p.price);
    const low = Math.min(...prices), high = Math.max(...prices), change = now - prices[0];
    // A store's crossed-out "list price", when one is given.
    const list = Math.max(0, ...current.offers.map((o) => o.oldPrice || 0).filter((v) => v > now && v < now * 3));
    const target = Number($("#target").value) || 0;

    const W = Math.max(300, Math.round($("#priceChart").clientWidth) || 720); // drawn at real width so text stays readable
    const small = W < 500, H = small ? 230 : 250, L = 60, R = 24, T = 20, B = 34;
    const shown = [...prices, list, target].filter(Boolean);
    const pad = (Math.max(...shown) - Math.min(...shown)) * 0.12 || now * 0.08;
    const min = Math.min(...shown) - pad, max = Math.max(...shown) + pad;
    const x = (i) => points.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (points.length - 1);
    const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    const date = (day) => new Date(day + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const line = points.map((p, i) => `${x(i)},${y(p.price)}`).join(" ");
    const level = (value, kind, label) => value ? `<line class="${kind}" x1="${L}" x2="${W - R}" y1="${y(value)}" y2="${y(value)}"/>
      <text class="${kind}-label" x="${W - R}" y="${y(value) - 5}" text-anchor="end">${label} ${money(value)}</text>` : "";
    const step = Math.max(1, Math.ceil(points.length / (small ? 4 : 7)));

    const stat = (label, value, good) => `<div class="stat ${good ? "good" : ""}"><small>${label}</small><b>${value}</b></div>`;
    $("#priceChart").innerHTML = `
      <div class="stats">
        ${stat("Price now", money(now))}
        ${stat("Lowest seen", money(low), now === low && points.length > 1)}
        ${stat("Highest seen", money(high))}
        ${points.length > 1 ? stat("Since first check", change === 0 ? "No change" : `${change < 0 ? "▼" : "▲"} ${money(Math.abs(change))}`, change < 0) : ""}
        ${list ? stat("Below list price", `${Math.round((1 - now / list) * 100)}% off`, true) : ""}
      </div>
      <svg class="chart big" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lowest price on each day checked. Now ${money(now)}.">
        ${[0, 1, 2, 3].map((i) => { const v = min + (max - min) * i / 3; return `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${money(v)}</text>`; }).join("")}
        ${level(list, "list", "List price")}
        ${level(target, "target", "Your target")}
        ${points.length > 1 ? `<polygon class="area" points="${x(0)},${H - B} ${line} ${x(points.length - 1)},${H - B}"/><polyline class="trend" points="${line}"/>` : ""}
        ${points.map((p, i) => `<circle class="${i && p.price < points[i - 1].price ? "dot drop" : "dot"}" cx="${x(i)}" cy="${y(p.price)}" r="6"><title>${date(p.day)}: ${money(p.price)}</title></circle>`).join("")}
        ${points.map((p, i) => i % step === 0 || i === points.length - 1 ? `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${date(p.day)}</text>` : "").join("")}
      </svg>
      <p class="hint">${points.length === 1
        ? "Tracking starts today. A line appears once the price has been checked on a second day. A confirmed price alert also checks it automatically while the site is running."
        : "Green dots mark days when the price dropped. Only days on which BestDeals checked the price are shown."}</p>`;
  }

  /* ---------- Saved products ---------- */
  function renderSaved() {
    $("#savedCount").textContent = saved.length;
    $("#savedList").innerHTML = saved.length ? saved.map((s, i) => `
      <article class="item">${image(s.image, s.title)}<h3>${esc(s.title)}</h3>
        <div><span class="price">${money(s.price)}</span> <span class="hint">when saved</span></div>
        <div class="actions"><button class="btn" data-example="${esc(s.input || s.query)}">Check now</button><button class="btn" data-unsave="${i}">Remove</button></div>
      </article>`).join("") : `<p class="hint">Nothing saved yet. Press "♡ Save" on a product.</p>`;
  }

  /* ---------- Events ---------- */
  $("#searchForm").addEventListener("submit", (e) => { e.preventDefault(); search($("#input").value); });

  $("#pasteBtn").addEventListener("click", async () => {
    try { $("#input").value = await navigator.clipboard.readText(); }
    catch { toast("Press Ctrl+V in the box to paste"); }
    $("#input").focus();
  });

  $("#targetRange").addEventListener("input", (e) => {
    $("#target").value = e.target.value;
    $("#targetOut").textContent = money(e.target.value);
    renderHistory();
  });
  $("#target").addEventListener("input", (e) => {
    $("#targetRange").value = e.target.value;
    $("#targetOut").textContent = money(e.target.value || 0);
    renderHistory();
  });

  $("#alertForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("#alertMsg");
    msg.textContent = "Saving…";
    try {
      const email = $("#email").value.trim();
      const res = await api("/api/alerts", { email, query: current.query, asin: current.asin, target: $("#target").value });
      storage.set("email", email);
      BD.addAlert({ query: current.query, target: Number($("#target").value), email });
      msg.textContent = res.alreadyActive ? "This alert is already active."
        : res.sent ? "Check your email and confirm the alert. Look in spam too."
        : "Alert saved, but email is not set up on this server. The confirmation link is printed in the server window.";
    } catch (err) { msg.textContent = err.message; }
  });

  document.addEventListener("click", async (e) => {
    const el = e.target.closest("button");
    if (!el) return;
    if (el.dataset.example) {
      $("#input").value = el.dataset.example;
      window.scrollTo({ top: 0 });
      search(el.dataset.example);
    } else if (el.dataset.cart !== undefined) {
      const o = current.offers[Number(el.dataset.cart)];
      toast(BD.addToCart({ title: current.product.title, image: current.product.image, store: o.store, price: o.price, link: o.link }) ? "Added to cart" : "Already in your cart");
    } else if (el.dataset.cartSimilar !== undefined) {
      const p = similar[Number(el.dataset.cartSimilar)];
      toast(BD.addToCart({ title: p.title, image: p.image, store: p.store, price: p.price, link: p.link }) ? "Added to cart" : "Already in your cart");
    } else if (el.dataset.pick !== undefined) togglePick(Number(el.dataset.pick));
    else if (el.dataset.tab) { tab = el.dataset.tab; renderTab(); }
    else if (el.dataset.unsave !== undefined) {
      saved.splice(Number(el.dataset.unsave), 1);
      storage.set("saved", saved);
      renderSaved();
      if (current) renderProduct();
    } else if (el.id === "saveBtn") {
      const i = saved.findIndex((s) => s.query === current.query);
      if (i >= 0) saved.splice(i, 1);
      else saved.push({ query: current.query, input: current.input, title: current.product.title, image: current.product.image, price: current.lowest });
      storage.set("saved", saved);
      renderSaved();
      renderProduct();
    } else if (el.id === "shareBtn") {
      const url = `${location.origin}/?q=${encodeURIComponent(current.input)}`;
      try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(url); }
    } else if (el.id === "compareBtn") compareSpecs();
    else if (el.id === "dealsBtn") {
      const spot = [$("#sideDeals"), $("#home")].find((x) => x.offsetParent) || $("#home");
      spot.hidden = false;
      spot.scrollIntoView();
    }
  });

  document.documentElement.dataset.theme = storage.get("theme", "dark");
  $("#themeBtn").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    storage.set("theme", next);
  });

  $("#topBtn").addEventListener("click", () => window.scrollTo({ top: 0 }));
  addEventListener("scroll", () => { $("#topBtn").hidden = scrollY < 600; }, { passive: true });

  let resizeTimer;
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (current && !$("#results").hidden) renderHistory(); }, 200); });

  loadDeals();
  showQuota();
  renderSaved();
  api("/api/status").then((s) => {
    $("#mailNotice").hidden = s.email;
    if (!s.live) $("#notice").innerHTML = `<div class="banner">Live prices are off. Add <b>SERPAPI_KEY</b> to the .env file and restart the server (see README).</div>`;
  }).catch(() => {});

  const shared = new URLSearchParams(location.search).get("q");
  if (shared) { $("#input").value = shared; search(shared); }
})();

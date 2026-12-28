/* Side menu, profile, cart and search history. Everything is kept in this browser only. */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
  const when = (time) => new Date(time).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const safeLink = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  const picture = (src) => safeLink(src) ? `<img src="${esc(src)}" alt="">` : `<span class="no-picture">🛍️</span>`;

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem("bd_" + key)) ?? fallback; } catch { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem("bd_" + key, JSON.stringify(value)); } catch { /* storage blocked */ }
  }

  let cart = read("cart", []);
  let history = read("history", []);
  let alerts = read("alerts", []);
  let profile = read("profile", { name: "", email: "" });

  function renderCart() {
    $("#cartCount").textContent = cart.length;
    $("#cartBody").innerHTML = cart.length ? `${cart.map((item, i) => `
      <div class="line">${picture(item.image)}
        <div><b>${esc(item.title)}</b><small>${esc(item.store)} · ${money(item.price)}</small>
          <div class="line-actions">
            ${safeLink(item.link) ? `<a class="btn primary" href="${esc(item.link)}" target="_blank" rel="noopener noreferrer">Buy at store</a>` : ""}
            <button class="btn" data-remove-cart="${i}">Remove</button>
          </div></div></div>`).join("")}
      <p class="total"><span>Estimated total</span><b>${money(cart.reduce((sum, item) => sum + item.price, 0))}</b></p>
      <p class="hint">You pay on each store's own website. Prices are from when you added the item.</p>`
      : `<p class="hint">Your cart is empty. Press "Add to cart" on any price or product.</p>`;
  }

  function renderHistory() {
    $("#historyCount").textContent = history.length;
    $("#historyBody").innerHTML = history.length ? `${history.map((h, i) => `
      <div class="line">${picture(h.image)}
        <div><b>${esc(h.title)}</b>
          <small>${money(h.price)} at ${esc(h.store)} · ${h.stores} store${h.stores === 1 ? "" : "s"} compared</small>
          <small>${esc(when(h.time))}</small>
          <div class="line-actions">
            <button class="btn primary" data-example="${esc(h.input)}">Compare again</button>
            <button class="btn" data-remove-history="${i}">Remove</button>
          </div></div></div>`).join("")}
      <button class="btn" id="clearHistory">Clear all history</button>`
      : `<p class="hint">Products you compare will be listed here.</p>`;
  }

  function renderProfile() {
    const name = profile.name || "Guest";
    $("#profileInitial").textContent = name.charAt(0).toUpperCase();
    $("#profileName").textContent = `Hi, ${name}`;
    $("#profileEmail").textContent = profile.email || "No email added";
    $("#pName").value = profile.name;
    $("#pEmail").value = profile.email;
    $("#alertList").innerHTML = alerts.length ? alerts.map((a) =>
      `<p><b>${esc(a.query)}</b><br><small>${money(a.target)} or less · ${esc(a.email)}</small></p>`).join("")
      : `<p class="hint">No alerts set from this browser yet.</p>`;
  }

  const open = (id) => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); $(id).showModal(); };

  // Used by app.js
  window.BD = {
    addToCart(item) {
      if (cart.some((c) => c.title === item.title && c.store === item.store)) return false;
      cart.push(item);
      write("cart", cart);
      renderCart();
      return true;
    },
    addHistory(entry) {
      history = [{ ...entry, time: Date.now() }, ...history.filter((h) => h.query !== entry.query)].slice(0, 30);
      write("history", history);
      renderHistory();
    },
    addAlert(alert) {
      alerts = [alert, ...alerts.filter((a) => a.query !== alert.query || a.email !== alert.email)].slice(0, 20);
      write("alerts", alerts);
      renderProfile();
    },
    email: () => profile.email
  };

  $("#menuBtn").addEventListener("click", () => open("#menu"));
  $("#cartBtn").addEventListener("click", () => open("#cart"));
  $("#historyBtn").addEventListener("click", () => open("#historyPanel"));

  $("#profileForm").addEventListener("submit", (e) => {
    e.preventDefault();
    profile = { name: $("#pName").value.trim(), email: $("#pEmail").value.trim() };
    write("profile", profile);
    renderProfile();
    $("#profileSaved").textContent = "Profile saved on this device.";
  });

  document.addEventListener("click", (e) => {
    // A click on the dimmed area outside a panel closes it.
    if (e.target.tagName === "DIALOG") return e.target.close();
    const el = e.target.closest("button, a");
    if (!el) return;
    if (el.dataset.open) open(el.dataset.open);
    else if (el.dataset.removeCart !== undefined) {
      cart.splice(Number(el.dataset.removeCart), 1);
      write("cart", cart);
      renderCart();
    } else if (el.dataset.removeHistory !== undefined) {
      history.splice(Number(el.dataset.removeHistory), 1);
      write("history", history);
      renderHistory();
    } else if (el.id === "clearHistory" && confirm("Clear your whole search history?")) {
      history = [];
      write("history", history);
      renderHistory();
    } else if (el.id === "clearData" && confirm("Delete your profile, cart, history and saved products from this browser?")) {
      Object.keys(localStorage).filter((k) => k.startsWith("bd_")).forEach((k) => localStorage.removeItem(k));
      location.reload();
    } else if (el.matches("[data-example], [data-close], dialog a")) el.closest("dialog")?.close();
  });

  renderCart();
  renderHistory();
  renderProfile();
})();

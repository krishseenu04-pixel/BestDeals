"use strict";
// Price alerts: create, confirm by email, check prices, notify, remove.

const crypto = require("node:crypto");
const { compare, amazonListing } = require("./products");
const { UserError } = require("./serpapi");
const { esc, rupees } = require("./mail");

const MAX_PER_EMAIL = 5;
const MAX_TOTAL = 100;

function recordHistory(store, query, price) {
  const key = query.toLowerCase();
  const list = store.data.history[key] || (store.data.history[key] = []);
  const day = new Date().toISOString().slice(0, 10);
  const last = list[list.length - 1];
  if (last && last.day === day) last.price = Math.min(last.price, price);
  else list.push({ day, price });
  if (list.length > 90) list.shift();
  store.save();
  return list;
}

function createAlerts({ store, serp, mailer, publicUrl }) {
  const link = (action, id) => `${publicUrl}/alerts/${action}?id=${id}`;
  let running = null;

  async function create({ email, query, target, asin }) {
    asin = /^[A-Z0-9]{10}$/.test(asin) ? asin : null;
    email = String(email || "").trim().toLowerCase();
    query = String(query || "").trim().slice(0, 120);
    target = Math.round(Number(target));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw new UserError("Enter a valid email address.");
    if (query.length < 3) throw new UserError("Search for a product first.");
    if (!(target > 0 && target < 1e8)) throw new UserError("Enter a target price above zero.");

    // Forget alerts that were never confirmed, so they cannot fill the list.
    store.data.alerts = store.data.alerts.filter((a) => a.confirmed || Date.now() - a.createdAt < 48 * 3600e3);
    const alerts = store.data.alerts;
    const active = alerts.filter((a) => !a.notifiedAt);
    let alert = active.find((a) => a.email === email && a.query.toLowerCase() === query.toLowerCase() && a.target === target);
    if (alert?.confirmed) return { alreadyActive: true };
    // One confirmation email per alert every 10 minutes.
    if (alert && Date.now() - alert.sentAt < 600e3) return { sent: mailer.enabled };
    if (!alert) {
      if (active.filter((a) => a.email === email).length >= MAX_PER_EMAIL) throw new UserError(`Each email can have ${MAX_PER_EMAIL} active alerts.`);
      if (active.length >= MAX_TOTAL) throw new UserError("The alert list is full.", 503);
      alert = { id: crypto.randomUUID(), email, query, asin, target, createdAt: Date.now(), confirmed: false };
      alerts.push(alert);
    }
    await store.flush();
    let sent;
    try {
      sent = await mailer.send(email, "Confirm your BestDeals price alert",
      `<p>Confirm an alert for <b>${esc(query)}</b> at ${rupees(target)} or lower.</p>
       <p><a href="${link("confirm", alert.id)}">Confirm alert</a></p>
       <p>If you did not ask for this, ignore this email.</p>`);
    } catch (e) {
      console.error(e.message);
      throw new UserError("The confirmation email could not be sent. Check the Brevo key and sender address, then try again.", 502);
    }
    alert.sentAt = Date.now();
    store.save();
    return { sent };
  }

  function confirm(id) {
    const alert = store.data.alerts.find((a) => a.id === id);
    if (alert) { alert.confirmed = true; store.save(); }
    return alert || null;
  }

  function remove(id) {
    const before = store.data.alerts.length;
    store.data.alerts = store.data.alerts.filter((a) => a.id !== id);
    store.save();
    return before !== store.data.alerts.length;
  }

  async function runCheck() {
    const active = store.data.alerts.filter((a) => a.confirmed && !a.notifiedAt);
    const groups = new Map();
    for (const a of active) {
      const key = a.asin || a.query.toLowerCase();
      groups.set(key, [...(groups.get(key) || []), a]);
    }
    let sent = 0;
    for (const group of groups.values()) {
      try {
        // An alert made from an Amazon link also watches that exact listing.
        const { asin, query } = group[0];
        const exact = asin ? await amazonListing(serp, asin, { maxAgeHours: 1 }) : null;
        const result = await compare(serp, query, { exact, maxAgeHours: 1 });
        if (!result.found) continue;
        recordHistory(store, group[0].query, result.lowest);
        const best = result.offers[0];
        for (const a of group) {
          a.lastPrice = result.lowest;
          a.lastChecked = Date.now();
          if (result.lowest > a.target) continue;
          await mailer.send(a.email, `Price drop: ${a.query} is now ${rupees(result.lowest)}`,
            `<p><b>${esc(result.product.title)}</b> is ${rupees(result.lowest)} at ${esc(best.store)}. Your target was ${rupees(a.target)}.</p>
             <p><a href="${esc(best.link)}">View the deal</a></p>
             <p>Prices change quickly. Check the store before paying.</p>
             <p><a href="${link("remove", a.id)}">Delete this alert</a></p>`);
          a.notifiedAt = Date.now();
          sent++;
        }
      } catch (e) {
        console.error(`Alert check failed for "${group[0].query}":`, e.message);
      }
    }
    await store.flush();
    return { checked: groups.size, sent };
  }

  // Two checks at once would send duplicate emails.
  const check = () => running || (running = runCheck().finally(() => { running = null; }));

  return { create, confirm, remove, check };
}

module.exports = { createAlerts, recordHistory };

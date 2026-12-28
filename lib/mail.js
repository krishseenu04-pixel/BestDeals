"use strict";
// Sends email through Brevo's HTTPS API (works on hosts that block normal mail ports).

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupees = (n) => "₹" + Math.round(n).toLocaleString("en-IN");

function createMailer(env = process.env) {
  const enabled = Boolean(env.BREVO_API_KEY && env.MAIL_FROM);

  async function send(to, subject, html) {
    if (!enabled) {
      console.log(`\n[email not configured] To: ${to}\nSubject: ${subject}\n${html.replace(/<a href="([^"]+)">/g, "$1 ").replace(/<[^>]+>/g, " ")}\n`);
      return false;
    }
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { name: "BestDeals", email: env.MAIL_FROM }, to: [{ email: to }], subject, htmlContent: html }),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error(`Email failed (${res.status}): ${await res.text()}`);
    return true;
  }

  return { enabled, send, esc, rupees };
}

module.exports = { createMailer, esc, rupees };

"use strict";
// Decides which search results are the SAME product as the one the user asked for.

const VARIANTS = new Set(["pro", "plus", "max", "lite", "neo", "ultra", "mini", "se", "prime", "fe", "turbo"]);
const FILLER = new Set(("a an the with and or for of in on by to up new latest buy online india price at best " +
  "wireless bluetooth true tws truly earbuds earbud earphones headset headphones ear smartphone mobile phone " +
  "black white blue green red grey gray silver gold yellow purple pink orange").split(" "));
const ACCESSORY = ["cover", "skin", "protector", "pouch", "sleeve", "compatible", "replacement", "eartips", "strap", "holder", "keychain"];

function tokens(text) {
  return String(text).toLowerCase()
    // "S26+" means Plus, but the "+" in "12+256GB" does not.
    .replace(/([a-z0-9])\+(?!\d)/g, "$1 plus ")
    .replace(/इंच/g, " inch ")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

// The words that identify a product: brand, series, model number and variant.
const UNITS = new Set(["ton", "l", "ltr", "litre", "liter", "kg", "ml", "w", "watt", "watts", "inch", "inches", "gb", "tb", "star"]);

// "1.5 ton" or "8 kg" is a size, not a model number.
function isSize(words, i) {
  if (Number(words[i]) >= 100) return false;
  return UNITS.has(words[i + 1]) || (/^\d+$/.test(words[i + 1]) && UNITS.has(words[i + 2]));
}

function coreTokens(query) {
  const words = tokens(query).filter((w) => !FILLER.has(w));
  const firstNumber = words.findIndex((w, i) => /^\d+$/.test(w) && !isSize(words, i));
  if (firstNumber === -1) return words.slice(0, 4);
  let end = firstNumber + 1;
  while (end < words.length && VARIANTS.has(words[end])) end++;
  return words.slice(0, end);
}

// Listings are often in Hindi: "cover", "for use with", "compatible with".
const HINDI_ACCESSORY = /कवर|इस्तेमाल होने वाला|इस्तेमाल किया|के साथ संगत/;

function isAccessory(title, query) {
  // A watch "with silicone strap" or a "skin friendly" trimmer is not an accessory.
  const plain = String(title).replace(/\bwith\b[^|,(]*?\b(strap|holder|pouch|cover)\b/gi, "").replace(/skin[- ]friendly/gi, "");
  const t = tokens(plain), q = new Set(tokens(query));
  if (HINDI_ACCESSORY.test(title)) return true;
  // "Buds T310 for realme" is another maker's item, not a realme one.
  const brand = tokens(query)[0];
  if (brand && t.some((w, i) => w === brand && t[i - 1] === "for")) return true;
  if (ACCESSORY.some((w) => t.includes(w) && !q.has(w))) return true;
  return /\bcase for\b/i.test(title) && !q.has("case");
}

// TVs rarely share a model number across shops, so compare brand, screen size and panel type.
const PANELS = [["neo", /\bneo\b/i], ["qled", /qled/i], ["oled", /\boled\b/i], ["mini", /mini[\s-]?led/i], ["crystal", /crystal/i], ["frame", /\bframe\b/i]];

function screenSize(text) {
  const inches = String(text).match(/(\d{2,3})\s*-?\s*(?:inch|इंच|["”])/i);
  if (inches) return Number(inches[1]);
  const cm = String(text).match(/(\d{2,3}(?:\.\d+)?)\s*cm\b/i);
  return cm ? Math.round(Number(cm[1]) / 2.54) : null;
}

const panelsOf = (text) => PANELS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name).join(" ");

const isTvQuery = (query) => /\btv\b/i.test(query) && screenSize(query) !== null;

function isSameTv(query, title) {
  const brand = tokens(query)[0];
  return tokens(title).includes(brand) && /\btv\b|television|टीवी/i.test(title) &&
    Math.abs(screenSize(title) - screenSize(query)) <= 1 && panelsOf(title) === panelsOf(query);
}

function isSameProduct(query, title) {
  if (isTvQuery(query)) return !isAccessory(title, query) && isSameTv(query, title);
  const core = coreTokens(query);
  if (!core.length) return false;
  const words = tokens(title);
  if (isAccessory(title, query)) return false;
  const positions = core.map((w) => words.indexOf(w));
  if (positions.includes(-1)) return false;
  // "Buds Air 6" must not match "Buds Air 6 Pro".
  const span = words.slice(Math.min(...positions), Math.max(...positions) + 2);
  return !span.some((w) => VARIANTS.has(w) && !core.includes(w));
}

// Order matters: the first match wins, so more specific products come first.
const CATEGORIES = [
  [/laptop (bag|backpack|sleeve)|backpack/i, "backpack"],
  [/power ?bank/i, "power bank"],
  [/neckband/i, "bluetooth neckband"],
  [/ear ?buds?|\bbuds\b|airdopes|airpods|\btws\b|ईयरबड/i, "wireless earbuds"],
  [/headphones?/i, "wireless headphones"],
  [/ear ?phones?/i, "earphones"],
  [/soundbar/i, "soundbar"],
  [/speaker(?!phone)/i, "bluetooth speaker"],
  [/smart ?watch|\bwatch\b|स्मार्टवॉच/i, "smartwatch"],
  [/\btab\b|tablet|\bipad\b|\bpad\b|टैबलेट/i, "tablet"],
  [/laptop|notebook|macbook|chromebook|vivobook|zenbook|ideapad|thinkpad|inspiron|vostro|latitude|pavilion|victus|omen|aspire|nitro \d|legion|लैपटॉप/i, "laptop"],
  [/\btv\b|television/i, "smart tv"],
  [/trimmer/i, "trimmer"],
  [/mixer|grinder/i, "mixer grinder"],
  [/refrigerator|fridge/i, "refrigerator"],
  [/washing machine/i, "washing machine"],
  [/air conditioner|\b(split|window) ac\b|\bton\b.*\bac\b/i, "air conditioner"],
  [/ceiling fan/i, "ceiling fan"],
  [/(table|pedestal|wall|exhaust) fan/i, "table fan"],
  [/air cooler/i, "air cooler"],
  [/air purifier/i, "air purifier"],
  [/geyser|water heater/i, "water heater"],
  [/kettle/i, "electric kettle"],
  [/steam iron|dry iron|iron box/i, "iron box"],
  [/\brouter\b|dongle/i, "wifi router"],
  [/smart ?phone|mobile phone|\biphone\b|galaxy ?(note|z|[amfs]) ?\d|\bredmi\b|\bnarzo\b|\bpoco\b|\biqoo\b|oneplus (nord|open|\d)|\bvivo [vytx] ?\d|\boppo (reno|find|[afk] ?\d)|\brealme (gt|[cp] ?\d|\d)|\bmoto ?[ge] ?\d|motorola (edge|razr)|pixel \d|nothing phone|infinix|\btecno\b|\blava\b|\b5g\b|स्मार्टफोन|स्मार्टफ़ोन|मोबाइल/i, "smartphone"],
  [/camera|dslr|mirrorless/i, "camera"]
];

// Features listed in a title ("50MP camera", "with charger") must not decide what the product is.
function withoutFeatures(text) {
  return String(text)
    .replace(/\bwith\b[^|,()]*/gi, " ")
    .replace(/\b\d+\s?mp\b[^|,()+]*?camera|\b(ai|dual|triple|quad|rear|front|selfie)\s+camera/gi, " ")
    .replace(/\b(fast )?charg(er|ing)\b|\bbattery\b/gi, " ");
}

function categoryOf(text) {
  const plain = withoutFeatures(text);
  const hit = CATEGORIES.find(([pattern]) => pattern.test(plain));
  return hit ? hit[1] : null;
}

module.exports = { screenSize, isTvQuery, tokens, coreTokens, isSameProduct, isAccessory, categoryOf };

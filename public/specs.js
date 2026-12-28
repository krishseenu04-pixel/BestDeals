"use strict";
// Decides which compared values are better, only where "more" or "less" is clearly better.
(function (scope) {
  const MORE = /\bram\b|storage|memory|\bssd\b|battery|play ?(back|time)|refresh rate|megapixel|camera resolution|warranty|driver/i;
  const LESS = /weight/i;
  const UNITS = { tb: ["gb", 1024], gb: ["gb", 1], mb: ["gb", 1 / 1024], kg: ["g", 1000], g: ["g", 1], mah: ["mah", 1],
    hours: ["h", 1], hour: ["h", 1], hrs: ["h", 1], hr: ["h", 1], h: ["h", 1], days: ["h", 24], day: ["h", 24],
    hz: ["hz", 1], mp: ["mp", 1], mm: ["mm", 1], years: ["month", 12], year: ["month", 12], months: ["month", 1], month: ["month", 1] };

  function measure(value) {
    const m = String(value ?? "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*-?\s*(tb|gb|mb|kg|mah|hours?|hrs?|days?|hz|mp|mm|years?|months?|g|h)\b/i);
    if (!m) return null;
    const [unit, factor] = UNITS[m[2].toLowerCase()];
    return { unit, amount: Number(m[1]) * factor };
  }

  // Positions of the best values. Empty when they cannot be compared fairly.
  function bestSpecs(label, values) {
    const lower = LESS.test(label);
    if (!lower && !MORE.test(label)) return [];
    const measured = values.map(measure);
    const known = measured.filter(Boolean);
    if (known.length < 2 || known.some((m) => m.unit !== known[0].unit)) return [];
    const amounts = known.map((m) => m.amount);
    const best = lower ? Math.min(...amounts) : Math.max(...amounts);
    if (amounts.every((a) => a === best)) return [];
    return measured.flatMap((m, i) => (m && m.amount === best ? [i] : []));
  }

  if (typeof module !== "undefined") module.exports = { bestSpecs };
  else scope.bestSpecs = bestSpecs;
})(this);

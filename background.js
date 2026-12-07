// Fetches and caches 10-year monthly climate averages per city (Open-Meteo, free, no key).
const inflight = new Map();
let active = 0;
const queue = [];

function limit(fn) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      active++;
      try { resolve(await fn()); } catch (e) { reject(e); }
      finally { active--; if (queue.length) queue.shift()(); }
    };
    active < 2 ? run() : queue.push(run);
  });
}

async function fetchClimate(city) {
  const geo = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`
  ).then(r => r.json());
  if (!geo.results || !geo.results.length) return { error: "Place not found" };
  const { latitude, longitude, name, country, country_code } = geo.results[0];

  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${latitude}&longitude=${longitude}` +
    `&start_date=2021-01-01&end_date=2025-12-31&daily=temperature_2m_max,temperature_2m_min&timezone=GMT`;
  let data;
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url);
    if (r.ok) { data = await r.json(); break; }
    await new Promise(res => setTimeout(res, 5000 * (i + 1)));
  }
  if (!data) return { error: "Weather service busy, retrying" };
  if (!data.daily) return { error: "No climate data" };

  const sums = Array.from({ length: 12 }, () => ({ hi: 0, lo: 0, n: 0 }));
  data.daily.time.forEach((d, i) => {
    const hi = data.daily.temperature_2m_max[i], lo = data.daily.temperature_2m_min[i];
    if (hi == null || lo == null) return;
    const m = parseInt(d.slice(5, 7), 10) - 1;
    sums[m].hi += hi; sums[m].lo += lo; sums[m].n++;
  });
  const months = sums.map(s => s.n
    ? { hi: Math.round((s.hi / s.n) * 10) / 10, lo: Math.round((s.lo / s.n) * 10) / 10 }
    : null);
  return { name, country, country_code, months };
}

async function getClimate(city) {
  const key = "clim:" + city.toLowerCase();
  const stored = await chrome.storage.local.get(key);
  if (stored[key]) return stored[key];
  if (inflight.has(key)) return inflight.get(key);
  const p = limit(() => fetchClimate(city)).then(async res => {
    if (!res.error || res.error === "Place not found") await chrome.storage.local.set({ [key]: res });
    inflight.delete(key);
    return res;
  }).catch(e => { inflight.delete(key); return { error: String(e) }; });
  inflight.set(key, p);
  return p;
}

// The Economist's Big Mac index: latest price per country, cached for a week.
const BIGMAC_URL = "https://raw.githubusercontent.com/TheEconomist/big-mac-data/master/output-data/big-mac-full-index.csv";
let bigMacPromise = null;

async function fetchBigMac() {
  const text = await fetch(BIGMAC_URL).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); });
  const [head, ...rows] = text.trim().split("\n");
  const col = Object.fromEntries(head.split(",").map((h, i) => [h, i]));
  const latest = rows.reduce((a, r) => (r.slice(0, 10) > a ? r.slice(0, 10) : a), "");
  const cutoff = String(+latest.slice(0, 4) - 2) + latest.slice(4); // drop countries not surveyed in 2 years
  const table = {};
  for (const r of rows) {
    const c = r.split(",");
    const date = c[col.date], iso = c[col.iso_a3];
    if (date < cutoff || (table[iso] && table[iso].date >= date)) continue;
    table[iso] = {
      date, name: c[col.name], currency: c[col.currency_code],
      local: +c[col.local_price], usd: +c[col.dollar_price], vsUsd: +c[col.USD_raw]
    };
  }
  return table;
}

async function getBigMac() {
  const { bigmac } = await chrome.storage.local.get("bigmac");
  if (bigmac && Date.now() - bigmac.at < 7 * 864e5) return bigmac.table;
  bigMacPromise = bigMacPromise || fetchBigMac().then(async table => {
    await chrome.storage.local.set({ bigmac: { at: Date.now(), table } });
    return table;
  }).catch(e => (bigmac ? bigmac.table : { error: String(e) })).finally(() => { bigMacPromise = null; });
  return bigMacPromise;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "climate") {
    getClimate(msg.city).then(sendResponse);
    return true;
  }
  if (msg && msg.type === "bigmac") {
    getBigMac().then(sendResponse);
    return true;
  }
});

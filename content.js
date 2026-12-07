(() => {
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
  const PRICE_RE = /[£$€¥₹₩]\s?\d|\d\s?(?:€|zł|kr|CHF)/;
  const PRICE_LINE = /^(?:from\s+)?(?:[£$€¥₹₩]\s?[\d,.]+|[\d,.]+\s?(?:€|zł|kr|CHF))$/i;
  const CITY_RE = /^[\p{L}][\p{L}\s.'’()-]{1,40}$/u;
  const MAP_SEL = '.gm-style, [aria-roledescription="map"]';

  const cache = new Map();      // city -> climate data
  const pending = new Set();
  const cityMonth = new Map();  // city -> month taken from its list card's dates
  const prefs = { month: "auto", unit: "C", bigmac: true };
  let searchMonth = null, panel, statusEl, bigMac = null, bigMacAsked = false;

  // Geocoder country code (ISO 2) -> Big Mac index code (ISO 3, or EUZ for the euro area).
  const ISO3 = {
    AE:"ARE", AR:"ARG", AU:"AUS", AZ:"AZE", BH:"BHR", BR:"BRA", CA:"CAN", CH:"CHE", CL:"CHL", CN:"CHN",
    CO:"COL", CR:"CRI", CZ:"CZE", DK:"DNK", EG:"EGY", GB:"GBR", GT:"GTM", HK:"HKG", HN:"HND", HU:"HUN",
    ID:"IDN", IN:"IND", IL:"ISR", JO:"JOR", JP:"JPN", KR:"KOR", KW:"KWT", LB:"LBN", LK:"LKA", MD:"MDA",
    MX:"MEX", MY:"MYS", NI:"NIC", NO:"NOR", NZ:"NZL", OM:"OMN", PK:"PAK", PE:"PER", PH:"PHL", PL:"POL",
    QA:"QAT", RO:"ROU", SA:"SAU", SG:"SGP", SE:"SWE", TH:"THA", TR:"TUR", TW:"TWN", UA:"UKR", UY:"URY",
    US:"USA", VE:"VEN", VN:"VNM", ZA:"ZAF"
  };
  const EURO = "AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK AD MC SM VA ME XK".split(" ");
  const EURO_NAMES = /^(austria|belgium|bulgaria|cyprus|germany|estonia|spain|finland|france|greece|croatia|ireland|italy|lithuania|luxembourg|latvia|malta|netherlands|the netherlands|portugal|slovenia|slovakia|andorra|monaco|san marino|vatican city|montenegro|kosovo)$/i;
  const NAME_ALIASES = { "united kingdom": "GBR", "czechia": "CZE", "türkiye": "TUR", "korea": "KOR",
    "republic of korea": "KOR", "united arab emirates": "ARE", "moldova": "MDA", "hong kong sar": "HKG" };

  const isExplore = () => location.pathname.startsWith("/travel/explore");
  const fmt = c => prefs.unit === "F" ? Math.round(c * 9 / 5 + 32) : Math.round(c);
  const OURS = ".et-badge, .et-bm";
  // Text of an element without our own chips, so they never confuse the next scan.
  function ownText(el) {
    let t = el.innerText || "";
    el.querySelectorAll(OURS).forEach(b => { if (b.textContent) t = t.replace(b.textContent, ""); });
    return t;
  }
  const lines = el => ownText(el).split("\n").map(s => s.trim()).filter(Boolean);

  function monthIndex(text) {
    const m = text && text.match(MONTH_RE);
    if (!m) return null;
    const w = m[1].toLowerCase();
    return MONTHS.findIndex(x => w.startsWith(x.toLowerCase()));
  }

  // Month from the search bar: a departure date field, or a flexible-dates chip like "1 week in November".
  function readSearchMonth() {
    for (const inp of document.querySelectorAll("input")) {
      const label = (inp.getAttribute("aria-label") || "") + " " + (inp.placeholder || "");
      if (/depart/i.test(label)) {
        const m = monthIndex(inp.value);
        if (m != null) return m;
      }
    }
    for (const el of document.querySelectorAll('button, [role="button"], [role="combobox"]')) {
      if (el.closest('#et-panel, li, [role="listitem"]') || el.closest(MAP_SEL)) continue;
      const t = (el.innerText || "").trim();
      if (!t || t.length > 60 || !/week|weekend|month|trip|anytime/i.test(t)) continue;
      const m = monthIndex(t);
      if (m != null) return m;
    }
    return null;
  }

  function monthFor(badge) {
    if (prefs.month !== "auto") return { m: +prefs.month, src: "chosen" };
    const own = badge.dataset.cardMonth;
    if (own) return { m: +own, src: "trip dates" };
    if (cityMonth.has(badge.dataset.city)) return { m: cityMonth.get(badge.dataset.city), src: "trip dates" };
    if (searchMonth != null) return { m: searchMonth, src: "search" };
    return { m: (new Date().getMonth() + 1) % 12, src: "default" };
  }

  function tone(hi) {
    if (hi < 5) return "et-cold";
    if (hi < 14) return "et-cool";
    if (hi < 22) return "et-mild";
    if (hi < 29) return "et-warm";
    return "et-hot";
  }

  function paint(badge) {
    const city = badge.dataset.city, pin = badge.dataset.kind === "pin";
    const d = cache.get(city);
    badge.className = "et-badge" + (pin ? " et-pin" : "");
    if (!d) { badge.textContent = "…"; badge.classList.add("et-loading"); return; }
    const { m, src } = monthFor(badge);
    const v = d.months && d.months[m];
    if (d.error || !v) {
      badge.textContent = "–"; badge.classList.add("et-none"); badge.title = d.error || "No data"; return;
    }
    badge.classList.add(tone(v.hi));
    badge.textContent = pin ? `${fmt(v.hi)}°`
      : `${prefs.month === "auto" ? MONTHS[m] + " " : ""}${fmt(v.hi)}° / ${fmt(v.lo)}°`;
    badge.title = `${d.name}${d.country ? ", " + d.country : ""}: avg high / low (°${prefs.unit}), 2021–2025\n` +
      `Showing ${MONTHS[m]} (${src})\n\n` +
      d.months.map((x, i) => `${MONTHS[i]}  ${x ? fmt(x.hi) + "° / " + fmt(x.lo) + "°" : "–"}`).join("\n");
  }

  function bigMacFor(d) {
    if (!bigMac || bigMac.error || !d || d.error) return null;
    const cc = (d.country_code || "").toUpperCase(), name = (d.country || "").trim().toLowerCase();
    let iso = ISO3[cc] || (EURO.includes(cc) ? "EUZ" : null);
    if (!iso && name) {
      iso = NAME_ALIASES[name] || (EURO_NAMES.test(name) ? "EUZ" : null) ||
        Object.keys(bigMac).find(k => bigMac[k].name.toLowerCase() === name);
    }
    return iso ? bigMac[iso] || null : null;
  }

  function paintBm(badge) {
    const pin = badge.dataset.kind === "pin";
    badge.className = "et-bm" + (pin ? " et-pin" : "");
    badge.hidden = !prefs.bigmac;
    if (!prefs.bigmac) return;
    const d = cache.get(badge.dataset.city);
    if (!d || !bigMac) { badge.hidden = true; return; }
    const b = bigMacFor(d);
    if (!b) { badge.hidden = true; return; }
    const pct = Math.round(b.vsUsd * 100);
    badge.classList.add(pct <= -25 ? "et-bm-cheap" : pct >= 10 ? "et-bm-dear" : "et-bm-mid");
    badge.textContent = `🍔 $${b.usd.toFixed(pin ? 1 : 2)}`;
    const [y, mo] = b.date.split("-");
    const local = b.currency === "USD" ? "" :
      ` (${b.local.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${b.currency})`;
    badge.title = `Big Mac index: ${b.name}, ${MONTHS[+mo - 1]} ${y} (The Economist)\n` +
      `Big Mac costs $${b.usd.toFixed(2)}${local}\n` +
      (b.currency === "USD" ? "US benchmark" :
        `${Math.abs(pct)}% ${pct < 0 ? "cheaper" : "dearer"} than in the US (currency ${pct < 0 ? "under" : "over"}valued)`);
  }

  const paintAny = b => (b.classList.contains("et-badge") ? paint : paintBm)(b);
  const repaintAll = () => document.querySelectorAll(".et-badge[data-city], .et-bm[data-city]").forEach(paintAny);
  const paintCity = city =>
    document.querySelectorAll(`.et-badge[data-city="${CSS.escape(city)}"], .et-bm[data-city="${CSS.escape(city)}"]`).forEach(paintAny);

  function requestBigMac() {
    if (bigMacAsked) return;
    bigMacAsked = true;
    chrome.runtime.sendMessage({ type: "bigmac" }, res => {
      bigMac = res || { error: "No response" };
      if (bigMac.error) setTimeout(() => { bigMacAsked = false; requestBigMac(); }, 60000);
      document.querySelectorAll(".et-bm[data-city]").forEach(paintBm);
    });
  }

  const attempts = new Map();
  function request(city) {
    if (cache.has(city) || pending.has(city)) return;
    pending.add(city);
    chrome.runtime.sendMessage({ type: "climate", city }, res => {
      pending.delete(city);
      res = res || { error: "No response" };
      cache.set(city, res);
      paintCity(city);
      const n = (attempts.get(city) || 0) + 1;
      attempts.set(city, n);
      if (res.error && res.error !== "Place not found" && n < 4) {
        setTimeout(() => { cache.delete(city); request(city); }, 15000 * n);
      }
    });
  }

  function makeBadge(city, kind) {
    const b = document.createElement("span");
    b.dataset.city = city;
    b.dataset.kind = kind;
    return b;
  }

  // Temperature chip, then the Big Mac chip right after it.
  function addBadges(city, kind, place, cardMonth) {
    const temp = makeBadge(city, kind), bm = makeBadge(city, kind);
    if (cardMonth !== undefined) temp.dataset.cardMonth = cardMonth;
    place(temp);
    temp.insertAdjacentElement("afterend", bm);
    paint(temp);
    paintBm(bm);
    request(city);
    requestBigMac();
  }

  // ---- List of destinations ----
  function scanList() {
    let changed = false;
    document.querySelectorAll('li, [role="listitem"]').forEach(el => {
      if (el.querySelector('li, [role="listitem"]') || el.closest("#et-panel") || el.closest(MAP_SEL)) return;
      if (!PRICE_RE.test(ownText(el))) return;
      const ls = lines(el).filter(l => !/^[\d–-]+°/.test(l));
      if (ls.length < 2 || ls.length > 12) return;
      const city = ls[0];
      if (!CITY_RE.test(city)) return;
      const cm = monthIndex(ls.slice(1).join(" "));
      const key = city + "|" + (cm ?? "");
      if (el.dataset.etKey === key && el.querySelector('.et-badge[data-kind="list"]')) return;

      el.dataset.etKey = key;
      if (cm != null && cityMonth.get(city) !== cm) { cityMonth.set(city, cm); changed = true; }
      el.querySelectorAll(OURS).forEach(b => b.remove());
      let label = null;
      el.querySelectorAll("*").forEach(n => {
        if (!label && n.children.length === 0 && n.textContent.trim() === city) label = n;
      });
      addBadges(city, "list",
        b => label ? label.insertAdjacentElement("afterend", b) : el.appendChild(b), cm ?? "");
    });
    return changed;
  }

  // ---- Map labels ----
  function pinCity(el) {
    const al = el.getAttribute("aria-label");
    if (al && PRICE_RE.test(al)) {
      const first = al.split(/[,·|\n]/)[0].trim();
      if (CITY_RE.test(first)) return first;
    }
    const tc = el.textContent;
    if (!tc || tc.length > 90 || !/\d/.test(tc)) return null;
    const ls = lines(el).filter(l => !/^[\d–-]+°$/.test(l));
    if (ls.length < 2 || ls.length > 3) return null;
    const city = ls.find(l => CITY_RE.test(l) && !PRICE_LINE.test(l));
    return city && ls.some(l => PRICE_LINE.test(l)) ? city : null;
  }

  function scanMap() {
    document.querySelectorAll(MAP_SEL).forEach(map => {
      const cands = [];
      map.querySelectorAll("div, span, button, a").forEach(el => {
        if (el.closest(OURS)) return;
        const city = pinCity(el);
        if (city) cands.push([el, city]);
      });
      cands.forEach(([el, city]) => {
        if (cands.some(([o]) => o !== el && el.contains(o))) return; // keep innermost
        if (el.dataset.etCity === city && el.querySelector('.et-badge[data-kind="pin"]')) return;
        el.dataset.etCity = city;
        el.querySelectorAll(OURS).forEach(b => b.remove());
        const priceLeaf = [...el.querySelectorAll("*")].find(n =>
          n.children.length === 0 && PRICE_LINE.test(n.textContent.trim()));
        addBadges(city, "pin",
          b => priceLeaf ? priceLeaf.insertAdjacentElement("afterend", b) : el.appendChild(b));
      });
    });
  }

  function setStatus() {
    const list = document.querySelectorAll('.et-badge[data-kind="list"]').length;
    const pins = document.querySelectorAll('.et-badge[data-kind="pin"]').length;
    let month;
    if (prefs.month !== "auto") month = `Showing ${MONTHS[prefs.month]} for every destination.`;
    else if (searchMonth != null) month = `Month from your search: ${MONTHS[searchMonth]}. Cards with their own dates use those.`;
    else if (cityMonth.size) month = "Months taken from each destination's trip dates.";
    else month = "No dates found in your search, so showing next month.";
    const count = list || pins
      ? `${list} in list, ${pins} on map.`
      : "No destinations detected yet.";
    const text = `${count} ${month}`;
    if (statusEl.textContent !== text) statusEl.textContent = text;
  }

  function scan() {
    if (!isExplore()) { if (panel) panel.hidden = true; return; }
    ensurePanel();
    panel.hidden = false;
    const sm = readSearchMonth();
    let repaint = sm !== searchMonth;
    searchMonth = sm;
    if (scanList()) repaint = true;
    scanMap();
    if (repaint) repaintAll();
    setStatus();
  }

  function ensurePanel() {
    if (panel) return;
    panel = document.createElement("div");
    panel.id = "et-panel";
    panel.innerHTML = `
      <label>Avg temp for
        <select id="et-month">
          <option value="auto">My search dates</option>
          ${MONTHS.map((m, i) => `<option value="${i}">${m}</option>`).join("")}
        </select>
      </label>
      <button id="et-unit" type="button" aria-label="Switch temperature unit"></button>
      <label><input type="checkbox" id="et-bigmac"> 🍔 Big Mac index</label>
      <div id="et-status"></div>`;
    document.body.appendChild(panel);
    statusEl = panel.querySelector("#et-status");
    const sel = panel.querySelector("#et-month"), unit = panel.querySelector("#et-unit");
    sel.value = String(prefs.month);
    unit.textContent = "°" + prefs.unit;
    sel.addEventListener("change", () => {
      prefs.month = sel.value === "auto" ? "auto" : +sel.value; save(); repaintAll(); setStatus();
    });
    const bmBox = panel.querySelector("#et-bigmac");
    bmBox.checked = prefs.bigmac;
    bmBox.addEventListener("change", () => {
      prefs.bigmac = bmBox.checked; save(); document.querySelectorAll(".et-bm[data-city]").forEach(paintBm);
    });
    unit.addEventListener("click", () => {
      prefs.unit = prefs.unit === "C" ? "F" : "C"; unit.textContent = "°" + prefs.unit; save(); repaintAll();
    });
  }

  const save = () => chrome.storage.sync.set({ etPrefs: prefs });

  let timer;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(scan, 400); };

  chrome.storage.sync.get("etPrefs", r => {
    if (r.etPrefs) Object.assign(prefs, r.etPrefs);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
    document.addEventListener("input", schedule, true);
    scan();
  });
})();

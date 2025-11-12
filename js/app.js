/***** WeatherOps — Step 4 (dummy data + localStorage) *****/

// ----- Storage helpers -----
const KEYS = {
  favorites: "wo_favorites",
  currentLoc: "wo_currentLocationId",
  thresholds: "wo_thresholds",
  notes: "wo_notes", // map: { [locationId]: [{dateISO, text}] }
};

const store = {
  get(k, fallback) {
    try { return JSON.parse(localStorage.getItem(k)) ?? fallback; }
    catch { return fallback; }
  },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};

// ----- Dummy data builders -----
function uid() { return Math.random().toString(36).slice(2, 10); }

function seedIfEmpty() {
  const favs = store.get(KEYS.favorites, []);
  if (favs.length === 0) {
    const berlin = { id: uid(), name: "Berlin, DE", lat: 52.52, lon: 13.41, tz: "Europe/Berlin" };
    store.set(KEYS.favorites, [berlin]);
    store.set(KEYS.currentLoc, berlin.id);
  }
}
// ----- Risk rules (tweak in Settings later) -----
function getThresholds() {
  return store.get(KEYS.thresholds, {
    windMax: 35, tempMin: -5, tempMax: 35, rainMm: 5.0
  });
}

function computeRisk(day, thr) {
  let score = 100;
  if (day.rainMm > thr.rainMm) score -= 40;
  if (day.windKmh > thr.windMax) score -= 30;
  if (day.hiC < thr.tempMin || day.hiC > thr.tempMax) score -= 20;
  // snow/ice flag omitted in mock
  score = Math.max(0, Math.min(100, score));
  if (score >= 70) return { score, label:"Low", cls:"badge-low" };
  if (score >= 40) return { score, label:"Medium", cls:"badge-med" };
  return { score, label:"High", cls:"badge-high" };
}

// ----- DOM helpers -----
const $ = (sel, root=document) => root.querySelector(sel);
const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));

function setYear() {
  const y = $("#year"); if (y) y.textContent = new Date().getFullYear();
}

// ----- Dashboard logic -----
async function renderFavorites() {
  const wrap = $("#location-list");
  if (!wrap) return;

  const favs = store.get(KEYS.favorites, []);
  if (favs.length === 0) { wrap.innerHTML = `<p class="muted">No saved locations yet.</p>`; return; }

  wrap.innerHTML = `<p class="muted">Loading forecasts…</p>`;

  const cards = await Promise.all(favs.map(async f => {
    const fc = await API.forecast({ lat: f.lat, lon: f.lon, tz: f.tz });
    // Map daily arrays into day objects
    const days = (fc.daily.time || []).map((iso, i) => ({
      key: iso,
      label: new Date(iso).toLocaleDateString(undefined, { weekday: "short" }),
      hiC: Math.round(fc.daily.temperature_2m_max[i]),
      windKmh: Math.round(fc.daily.wind_speed_10m_max[i]),
      rainMm: Number(fc.daily.precipitation_sum[i]?.toFixed?.(1) ?? 0),
      snowMm: Number(fc.daily.snowfall_sum?.[i] ?? 0),
      wcode: fc.daily.weathercode?.[i]
    }));
    // Compute worst risk
    const scored = days.map(d => ({ ...d, risk: Risk.compute(d) }));
    const worst = scored.reduce((a,b) => a.risk.score < b.risk.score ? a : b, scored[0]);

    return `
      <article class="card location-card" data-id="${f.id}">
        <header>
          <h3>${f.name}</h3>
          <p class="meta">TZ: ${f.tz}</p>
        </header>
        <p>Next 7 days — Worst risk:
          <span class="badge ${worst.risk.cls}" title="${worst.risk.score}/100">${worst.risk.label}</span>
        </p>
        <div style="display:flex; gap:.5rem; flex-wrap:wrap;">
          <a href="./location.html" class="button-ghost" data-action="open">View details</a>
          <button class="button-ghost" data-action="remove">Remove</button>
        </div>
      </article>`;
  }));

  wrap.innerHTML = cards.join("");
}

function handleDashboardClicks(e) {
  const card = e.target.closest(".location-card");
  if (!card) return;
  const id = card.dataset.id;

  if (e.target.matches("[data-action='open']")) {
    store.set(KEYS.currentLoc, id);
    // simple nav
  }

  if (e.target.matches("[data-action='remove']")) {
    const favs = store.get(KEYS.favorites, []);
    store.set(KEYS.favorites, favs.filter(f => f.id !== id));
    if (store.get(KEYS.currentLoc, null) === id) {
      const nf = store.get(KEYS.favorites, [])[0];
      store.set(KEYS.currentLoc, nf ? nf.id : null);
    }
    renderFavorites();
  }

  if (e.target.id === "print-plan") {
    window.print();
  }
}

function wireSearch() {
  const form = $("#search-form"); if (!form) return;
  const results = $("#search-results");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = ($("#q").value || "").trim();
    if (!q) return;
    $("#search-results").innerHTML = `<p class="muted">Searching…</p>`;
  
    const hits = await API.geocode(q, 6);
    if (!hits.length) {
      $("#search-results").innerHTML = `<p class="muted">No results.</p>`;
      return;
    }
    $("#search-results").innerHTML = hits.map(m => `
      <div class="card search-hit">
        <p><strong>${m.name}</strong> · lat ${m.lat.toFixed(2)}, lon ${m.lon.toFixed(2)} · ${m.tz}</p>
        <button class="button" data-add='${JSON.stringify(m)}'>Add to saved</button>
      </div>
    `).join("");
  });

  results.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-add]");
    if (!btn) return;
    const m = JSON.parse(btn.getAttribute("data-add"));
    const favs = store.get(KEYS.favorites, []);
    const exists = favs.some(f => f.name === m.name);
    if (!exists) {
      favs.push({ id: uid(), ...m });
      store.set(KEYS.favorites, favs);
      renderFavorites();
      $("#q").value = "";
      $("#search-results").innerHTML = `<p class="muted">Saved “${m.name}”.</p>`;
    } else {
      $("#search-results").innerHTML = `<p class="muted">Already saved.</p>`;
    }
  });
}

// ----- Location page logic -----
async function renderLocationPage() {
  const title = $("#loc-title");
  if (!title) return;

  const favs = store.get(KEYS.favorites, []);
  if (favs.length === 0) { title.textContent = "No saved locations"; return; }

  const currentId = store.get(KEYS.currentLoc, favs[0].id);
  const loc = favs.find(f => f.id === currentId) ?? favs[0];

  title.textContent = loc.name;
  const meta = $(".meta");
  if (meta) meta.textContent = `Lat ${loc.lat.toFixed(2)}, Lon ${loc.lon.toFixed(2)} · ${loc.tz}`;

  // Fetch forecast
  const fc = await API.forecast({ lat: loc.lat, lon: loc.lon, tz: loc.tz });

  // 7-day
  const days = fc.daily.time.map((iso, i) => {
    const d = {
      key: iso,
      label: new Date(iso).toLocaleDateString(undefined, { weekday: "short" }),
      hiC: Math.round(fc.daily.temperature_2m_max[i]),
      windKmh: Math.round(fc.daily.wind_speed_10m_max[i]),
      rainMm: Number(fc.daily.precipitation_sum[i]?.toFixed?.(1) ?? 0),
      snowMm: Number(fc.daily.snowfall_sum?.[i] ?? 0),
      wcode: fc.daily.weathercode?.[i]
    };
    d.risk = Risk.compute(d);
    return d;
  });

  const grid = $(".day-grid");
  if (grid) {
    grid.innerHTML = days.map(d => `
      <article class="card day-card">
        <h4>${d.label}</h4>
        <p>Risk: <span class="badge ${d.risk.cls}" title="${d.risk.score}/100">${d.risk.label}</span></p>
        <p>High ${d.hiC}°C · Wind ${d.windKmh} km/h · Rain ${d.rainMm} mm</p>
        <button class="button-ghost" type="button" data-note-date="${d.key}">Add note</button>
      </article>
    `).join("");
  }

  // Hourly (today only)
  const todayISO = fc.daily.time[0];
  const startIdx = fc.hourly.time.findIndex(t => t.startsWith(todayISO));
  const endIdx = startIdx + 24; // next 24 hours
  const tbody = $("#hourly-rows");
  if (tbody && startIdx >= 0) {
    const rows = [];
    for (let i = startIdx; i < Math.min(endIdx, fc.hourly.time.length); i += 2) { // every 2 hours
      const time = new Date(fc.hourly.time[i]).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const temp = Math.round(fc.hourly.temperature_2m[i]);
      const wind = Math.round(fc.hourly.wind_speed_10m[i]);
      const rain = Number((fc.hourly.precipitation[i] || 0).toFixed(1));
      const risk = Risk.compute({ hiC: temp, windKmh: wind, rainMm: rain });
      rows.push(`
        <tr>
          <td>${time}</td>
          <td>${temp}°C</td>
          <td>${wind} km/h</td>
          <td>${rain} mm</td>
          <td><span class="badge ${risk.cls}">${risk.label}</span></td>
        </tr>
      `);
    }
    tbody.innerHTML = rows.join("");
  }

  // Notes (unchanged)
  const form = $("#note-form");
  const list = $("#note-list");
  const notesMap = store.get(KEYS.notes, {});
  const locNotes = notesMap[loc.id] ?? [];
  renderNotes(list, locNotes);

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const ta = $("#note-text");
    const text = (ta.value || "").trim();
    if (!text) return;
    const newNote = { dateISO: new Date().toISOString().slice(0,10), text };
    const cur = store.get(KEYS.notes, {});
    cur[loc.id] = [...(cur[loc.id] ?? []), newNote];
    store.set(KEYS.notes, cur);
    ta.value = "";
    renderNotes(list, cur[loc.id]);
  });

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-note-date]");
    if (!btn) return;
    const dateISO = btn.getAttribute("data-note-date");
    const ta = $("#note-text");
    ta.value = `[${dateISO}] `; ta.focus();
  });
}

function renderNotes(listEl, items) {
  if (!listEl) return;
  if (!items || items.length === 0) {
    listEl.innerHTML = `<li class="muted">No notes yet.</li>`;
    return;
  }
  listEl.innerHTML = items.map(n => `<li><strong>${n.dateISO}:</strong> ${n.text}</li>`).join("");
}

// ----- Settings page logic -----
function renderSettingsPage() {
  const form = $("#threshold-form");
  if (!form) return;
  const thr = getThresholds();
  $("#wind-max").value = thr.windMax;
  $("#temp-min").value = thr.tempMin;
  $("#temp-max").value = thr.tempMax;
  $("#rain-mm").value = thr.rainMm;

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const newThr = {
      windMax: Number($("#wind-max").value || 35),
      tempMin: Number($("#temp-min").value || -5),
      tempMax: Number($("#temp-max").value || 35),
      rainMm:  Number($("#rain-mm").value || 5),
    };
    store.set(KEYS.thresholds, newThr);
    alert("Thresholds saved ✔");
    // Re-render dashboard/loc if user navigates back
  });
}

// ----- Global init -----
document.addEventListener("DOMContentLoaded", () => {
  setYear();

  // Print button on Dashboard
  document.addEventListener("click", (e) => {
    if (e.target && e.target.id === "print-plan") window.print();
  });

  // Seed favorites if empty (for first run)
seedIfEmpty();

  const path = location.pathname.toLowerCase();
  if (path.endsWith("index.html") || path.endsWith("/") ) {
    renderFavorites();
    wireSearch();
    document.addEventListener("click", handleDashboardClicks);
  } else if (path.endsWith("location.html")) {
    renderLocationPage();
  } else if (path.endsWith("settings.html")) {
    renderSettingsPage();
  }
});

// Accessibility focus ring (from Step 3)
(function setupFocusVisible(){
  let hadKeyboardEvent = false;
  const mod = () => hadKeyboardEvent = true;
  const clear = () => { hadKeyboardEvent = false; };
  window.addEventListener('keydown', mod, true);
  window.addEventListener('mousedown', clear, true);
  window.addEventListener('pointerdown', clear, true);
  document.addEventListener('focusin', (e) => { if (hadKeyboardEvent) e.target.classList.add('focus-ring'); });
  document.addEventListener('focusout', (e) => { e.target.classList.remove('focus-ring'); });
})();

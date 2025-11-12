// js/api.js
const API = (() => {
  const BASE_GEO = "https://geocoding-api.open-meteo.com/v1/search";
  const BASE_METEO = "https://api.open-meteo.com/v1/forecast";

  // Basic in-memory + localStorage cache
  const mem = new Map();
  const lcGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const lcSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  async function cachedFetch(key, url) {
    if (mem.has(key)) return mem.get(key);
    const fromLC = lcGet(key);
    if (fromLC && (Date.now() - fromLC._ts < 15 * 60 * 1000)) { // 15 min
      mem.set(key, fromLC.data);
      return fromLC.data;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const data = await res.json();
    mem.set(key, data);
    lcSet(key, { _ts: Date.now(), data });
    return data;
  }

  async function geocode(query, count = 5) {
    const url = `${BASE_GEO}?name=${encodeURIComponent(query)}&count=${count}&language=en&format=json`;
    const key = `geo:${query}:${count}`;
    const data = await cachedFetch(key, url);
    const results = (data.results || []).map(r => ({
      name: [r.name, r.admin1, r.country_code].filter(Boolean).join(", "),
      lat: r.latitude,
      lon: r.longitude,
      tz: r.timezone || data.generationtime_ms ? "UTC" : "UTC"
    }));
    return results;
  }

  async function forecast({ lat, lon, tz = "Europe/Berlin" }) {
    // daily + hourly we need for risk
    const params = new URLSearchParams({
      latitude: lat, longitude: lon,
      timezone: tz,
      daily: [
        "temperature_2m_max",
        "precipitation_sum",
        "wind_speed_10m_max",
        "snowfall_sum",
        "weathercode"
      ].join(","),
      hourly: [
        "temperature_2m",
        "precipitation",
        "wind_speed_10m"
      ].join(",")
    });
    const url = `${BASE_METEO}?${params.toString()}`;
    const key = `fc:${lat.toFixed(3)},${lon.toFixed(3)}:${tz}`;
    return cachedFetch(key, url);
  }

  return { geocode, forecast };
})();

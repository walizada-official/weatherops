// js/risk.js
const Risk = (() => {
  const KEYS = { thresholds: "wo_thresholds" };
  const getThresholds = () => {
    try { return JSON.parse(localStorage.getItem(KEYS.thresholds)) || {}; } catch { return {}; }
  };

  function compute(day, thrIn) {
    const thr = Object.assign({ windMax: 35, tempMin: -5, tempMax: 35, rainMm: 5.0 }, thrIn || getThresholds());
    let score = 100;

    // penalties
    if (day.rainMm > thr.rainMm) score -= 40;
    if (day.windKmh > thr.windMax) score -= 30;
    if (day.hiC < thr.tempMin || day.hiC > thr.tempMax) score -= 20;
    if (day.snowMm && day.snowMm > 0) score -= 20;

    score = Math.max(0, Math.min(100, score));
    let label, cls;
    if (score >= 70) { label = "Low"; cls = "badge-low"; }
    else if (score >= 40) { label = "Medium"; cls = "badge-med"; }
    else { label = "High"; cls = "badge-high"; }

    return { score, label, cls };
  }

  return { compute, getThresholds };
})();

exports.STEPS = [['preparing', 'Preparing'], ['shipped', 'Shipped'], ['out_for_delivery', 'Out for delivery'], ['delivered', 'Delivered']];
exports.stageLabel = k => (exports.STEPS.find(s => s[0] === k) || [])[1] || 'Preparing';

// Skips Saturday/Sunday. Returns 'YYYY-MM-DD'. (Public holidays are not excluded; admins can edit the date.)
exports.addBusinessDays = (from, n) => {
  const d = new Date(from);
  while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; }
  const p = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// Approximate location via OpenStreetMap Nominatim (free, ~1 request per order). Never blocks a payment.
exports.geocode = async (address, city, province) => {
  for (const q of [`${address}, ${city}, ${province}`, `${city}, ${province}`]) {
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=do&q=' + encodeURIComponent(q),
        { headers: { 'User-Agent': 'NorthlightShop/1.0' }, signal: AbortSignal.timeout(4000) });
      const [hit] = await r.json();
      if (hit) return { lat: +hit.lat, lng: +hit.lon };
    } catch { /* try next / give up */ }
  }
  return null;
};

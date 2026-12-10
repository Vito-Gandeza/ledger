// Cloudflare Worker: the static app is served straight from the assets; only /api/chart runs here.
// Same contract as api/chart.js (the Vercel function): GET /api/chart?s=VOO,VTI
// shortcut: duplicates api/chart.js's fetch logic; delete that file once Vercel is retired.
const SYM = /^[A-Z][A-Z0-9.\-]{0,9}$/;

async function one(sym){
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1y&interval=1d`,
    { headers: { "user-agent": "Mozilla/5.0" } });
  if(!r.ok) return { error: `no data (${r.status})` };
  const x = (await r.json())?.chart?.result?.[0];
  if(!x?.meta?.regularMarketPrice) return { error: "no data" };
  const m = x.meta, c = x.indicators?.quote?.[0]?.close || [], t = x.timestamp || [];
  // Holidays and half-days come back as null closes; drop them so averages stay honest.
  const keep = c.map((v,i) => v == null ? -1 : i).filter(i => i >= 0);
  return {
    name: m.longName || m.shortName || sym, price: m.regularMarketPrice,
    chg: m.regularMarketChangePercent ?? null,
    high52: m.fiftyTwoWeekHigh ?? null, low52: m.fiftyTwoWeekLow ?? null,
    t: keep.map(i => t[i]), c: keep.map(i => Math.round(c[i] * 100) / 100),
  };
}

async function chart(url){
  const syms = [...new Set((url.searchParams.get("s") || "").toUpperCase().split(",").map(s => s.trim()).filter(Boolean))];
  if(!syms.length || syms.length > 20 || !syms.every(s => SYM.test(s)))
    return Response.json({ error: "pass ?s=VOO,VTI (up to 20 tickers)" }, { status: 400 });
  const out = {};
  await Promise.all(syms.map(async s => { try { out[s] = await one(s); } catch(e){ out[s] = { error: "fetch failed" }; } }));
  // Delayed quotes anyway; a 10-minute edge cache keeps Yahoo from rate-limiting us.
  return Response.json(out, { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=3600" } });
}

export default {
  async fetch(req, env){
    const url = new URL(req.url);
    if(url.pathname === "/api/chart") return chart(url);
    return env.ASSETS.fetch(req);
  },
};

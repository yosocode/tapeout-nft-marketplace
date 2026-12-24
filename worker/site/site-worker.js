// Serves the TapeOut NFT marketplace static files and the on-site OKX buy API on the same origin.
import buy from "../okx-buy-worker.js";

const TYPES = {
  html: "text/html; charset=utf-8", js: "application/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  webp: "image/webp", ico: "image/x-icon", txt: "text/plain; charset=utf-8", webmanifest: "application/manifest+json",
};

// OKX collection stats from the public OKX collection page (server-rendered data). Cached for 60 s.
let statsCache = { at: 0, body: null };
async function okxCollectionStats() {
  if (statsCache.body && Date.now() - statsCache.at < 60000) return statsCache.body;
  const r = await fetch("https://web3.okx.com/nft/collection/xlayer/tapecode-test1", { headers: { "User-Agent": "Mozilla/5.0", "Accept": "text/html" } });
  if (!r.ok) throw new Error("OKX page HTTP " + r.status);
  const h = (await r.text()).replace(/\\"/g, '"');
  const i = h.indexOf('"collectionProjectStats":');
  if (i < 0) throw new Error("OKX collection stats not found");
  // Read one balanced JSON object.
  let depth = 0, end = -1, inStr = false;
  for (let k = i + '"collectionProjectStats":'.length; k < h.length; k++) {
    const c = h[k];
    if (inStr) { if (c === "\\") k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) { end = k + 1; break; } }
  }
  const st = JSON.parse(h.slice(i + '"collectionProjectStats":'.length, end));
  const faqM = h.match(/"faqs":(\{[^{}]*\})/);
  let faq = null;
  try { faq = faqM ? JSON.parse(faqM[1]) : null; } catch (e) { faq = null; }
  const floor = st.platformFloorPrice && st.platformFloorPrice.specifyFloorPrice && st.platformFloorPrice.specifyFloorPrice.floorPrice;
  const offer = st.bestProjectOffer;
  const body = {
    ok: true, source: "OKX collection page", fetchedAt: new Date().toISOString(),
    floorOkb: floor && floor.strPrice ? floor.strPrice : null,
    bestOfferOkb: offer && offer.strPrice && Number(offer.strPrice) > 0 ? offer.strPrice : null,
    bestOfferCurrency: offer ? offer.currency : null,
    listed: st.totalListed != null ? Number(st.totalListed) : null,
    owners: st.numOwners != null ? Number(st.numOwners) : null,
    totalVolumeOkb: st.totalVolume && st.totalVolume.strPrice ? st.totalVolume.strPrice : null,
    sales: faq && faq.transactions != null ? Number(faq.transactions) : null,
    salesVolumeOkb: faq && faq.volume != null ? faq.volume : null,
  };
  statsCache = { at: Date.now(), body };
  return body;
}

// OKB price in USDT from the public OKX spot ticker OKB-USDT. Cached for 30 s.
let priceCache = { at: 0, body: null };
async function okbUsdt() {
  if (priceCache.body && Date.now() - priceCache.at < 30000) return priceCache.body;
  const r = await fetch("https://www.okx.com/api/v5/market/ticker?instId=OKB-USDT", { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error("OKX ticker HTTP " + r.status);
  const j = await r.json();
  const t = j && j.data && j.data[0];
  if (!t || !(Number(t.last) > 0)) throw new Error("OKX ticker returned no price");
  const body = { ok: true, pair: "OKB-USDT", source: "OKX spot market", price: t.last, time: t.ts ? new Date(Number(t.ts)).toISOString() : new Date().toISOString() };
  priceCache = { at: Date.now(), body };
  return body;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/okx/collection-stats") {
      const cors = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json", "Cache-Control": "no-store" };
      try { return new Response(JSON.stringify(await okxCollectionStats()), { headers: cors }); }
      catch (e) { return new Response(JSON.stringify({ ok: false, error: String(e && e.message || e) }), { status: 502, headers: cors }); }
    }
    if (url.pathname === "/api/price/okb-usdt") {
      const cors = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json", "Cache-Control": "no-store" };
      try { return new Response(JSON.stringify(await okbUsdt()), { headers: cors }); }
      catch (e) { return new Response(JSON.stringify({ ok: false, error: String(e && e.message || e) }), { status: 502, headers: cors }); }
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return buy.fetch(request);
    const res = await env.ASSETS.fetch(request);
    if (res.headers.get("content-type")) return res;
    const ext = (url.pathname.split("/").pop().split(".")[1] || (url.pathname.endsWith("/") || !url.pathname.includes(".") ? "html" : "")).toLowerCase();
    const type = TYPES[ext];
    if (!type) return res;
    const out = new Response(res.body, res);
    out.headers.set("content-type", type);
    return out;
  },
};

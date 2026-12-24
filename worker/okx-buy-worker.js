// Cloudflare Worker: backend for buying OKX TapeCode-Test1 listings on the TapeOut NFT marketplace site.
//
// Why: OKX's public web endpoints do not allow browser calls from other websites (CORS), and GitHub Pages cannot run code.
// This Worker calls the same public, unauthenticated endpoints that the OKX website itself uses.
//
// Read-only: it holds no keys and never sends transactions. The buyer's own wallet signs and sends.
//
//   GET  /api/health
//   GET  /api/okx/quote?tokenId=1147[&orderId=...]
//   POST /api/okx/prepare   {"tokenId": 1147, "buyer": "0x...", "orderId": optional}

const CHAIN = 196;
const PROJECT = 20687112;
const NFT = "0x0e91460d6823c711643e650a9a4c0cc21de41614";
const OKX_MARKET = "0xa7fd99748ce527eadc0bdac60cba8a4ef4090f7c";
const SEAPORT = "0x0000000000000068f116a894984e2db1123eb395";
const ZONE = "0xdf2d4bffec010debd302674c9fb9cda99bb5e852";
const ZERO = "0x0000000000000000000000000000000000000000";
const OKX = "https://web3.okx.com/priapi/v1/nft/";
const RPCS = ["https://xlayer.drpc.org", "https://rpc.xlayer.tech", "https://xlayerrpc.okx.com"];
const UA = { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" };
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const SELECTOR = "0x99818378";
const TAIL_MARKER = "000000b400010100"; // bytes 1852..1860 of the 2048-byte body, identical on every listing checked
const E18 = 10n ** 18n;

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

async function httpJson(url, body, timeout = 30000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { method: body !== undefined ? "POST" : "GET", headers: UA, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { /* not json */ }
    if (!r.ok && !(j && j.error)) { const e = new Error("HTTP " + r.status); e.body = text.slice(0, 300); throw e; }
    if (j === null) throw new Error("non-JSON response");
    if (!r.ok) j.__httpStatus = r.status;
    return j;
  } finally { clearTimeout(t); }
}

async function rpc(method, params) {
  let last = null;
  for (const url of RPCS) {
    try {
      const j = await httpJson(url, { jsonrpc: "2.0", id: 1, method, params }, 40000);
      if ("result" in j) return j.result;
      last = j.error;
    } catch (e) { last = String(e && e.message || e); }
  }
  throw new Error("X Layer RPC failed: " + JSON.stringify(last));
}

// Returns [result, error]; keeps a revert error instead of hiding it.
async function rpcSoft(method, params) {
  let last = null;
  for (const url of RPCS) {
    try {
      const j = await httpJson(url, { jsonrpc: "2.0", id: 1, method, params }, 40000);
      if ("result" in j) return [j.result, null];
      last = j.error;
      if (j.error && /revert|out ?of ?funds|insufficient/i.test(JSON.stringify(j.error))) return [null, j.error];
    } catch (e) { last = String(e && e.message || e); }
  }
  return [null, last];
}

async function findNftId(tokenId) {
  const j = await httpJson(OKX + "secondary/market", { sources: [], stateIn: [], nameSearch: String(tokenId), sortBy: "makeOrderUsd",
    ownerAddressIn: [], contentTypes: [], projectIn: [PROJECT], pageNum: 1, pageSize: 48, cursor: "" });
  for (const it of ((j.data || {}).list) || []) {
    if (String(it.tokenId) === String(tokenId) && String(it.contractAddress || "").toLowerCase() === NFT) return it.id;
  }
  return null;
}

function decToWei(x) {
  const s = String(x).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("bad decimal " + s);
  const [w, f = ""] = s.split(".");
  if (f.length > 18 && /[1-9]/.test(f.slice(18))) throw new Error("too many decimals");
  return BigInt(w) * E18 + BigInt((f + "0".repeat(18)).slice(0, 18));
}
function weiToOkb(v) {
  const b = BigInt(v), w = b / E18, f = (b % E18).toString().padStart(18, "0").replace(/0+$/, "");
  return w.toString() + (f ? "." + f : "");
}

async function liveOrders(tokenId) {
  const nftId = await findNftId(tokenId);
  if (!nftId) return [null, []];
  const j = await httpJson(OKX + "order/pc/orders?nftId=" + encodeURIComponent(nftId) + "&showAllOrder=true");
  const out = [];
  const now = Date.now() / 1000;
  for (const o of ((j.data || {}).list) || []) {
    const p = ((o.okxSeaportOrderParam || {}).parameters) || null;
    if (o.source !== 4 || o.currency !== "OKB") continue;
    if (String(o.contractAddress || "").toLowerCase() !== NFT || String(o.tokenId) !== String(tokenId)) continue;
    if (String(o.payTokenAddress || ZERO).toLowerCase() !== ZERO) continue;
    if (!p || p.orderType !== 2 || String(p.zone || "").toLowerCase() !== ZONE) continue;
    if (String(o.protocolAddress || "").toLowerCase() !== SEAPORT) continue;
    const end = Number(p.endTime || 0);
    if (end && end <= now) continue;
    const cons = p.consideration || [];
    if (!cons.length || cons.some(c => c.itemType !== 0 || String(c.token || ZERO).toLowerCase() !== ZERO)) continue;
    const offer = p.offer || [];
    if (offer.length !== 1 || offer[0].itemType !== 2 || String(offer[0].token || "").toLowerCase() !== NFT || String(offer[0].identifierOrCriteria) !== String(tokenId)) continue;
    const total = cons.reduce((a, c) => a + BigInt(c.startAmount), 0n);
    const fee = cons.slice(1).reduce((a, c) => a + BigInt(c.startAmount), 0n);
    out.push({ orderId: String(o.id), nftId: String(nftId), tokenId: Number(tokenId), seller: String(p.offerer || "").toLowerCase(),
      priceWei: total.toString(), priceOkb: weiToOkb(total), orderHash: o.orderHash || null, expiresAt: end, feeWei: fee.toString() });
  }
  out.sort((a, b) => (BigInt(a.priceWei) < BigInt(b.priceWei) ? -1 : BigInt(a.priceWei) > BigInt(b.priceWei) ? 1 : 0));
  return [nftId, out];
}

async function ownerOf(tokenId) {
  const r = await rpc("eth_call", [{ to: NFT, data: "0x6352211e" + BigInt(tokenId).toString(16).padStart(64, "0") }, "latest"]);
  return "0x" + r.slice(-40).toLowerCase();
}
function pickOrder(orders, orderId) {
  if (orderId) return orders.find(o => o.orderId === String(orderId)) || null;
  return orders[0] || null;
}

function hexToBytes(h) {
  h = h.replace(/^0x/, "");
  const b = new Uint8Array(h.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16);
  return b;
}
function bytesHex(b) { return Array.from(b, x => x.toString(16).padStart(2, "0")).join(""); }
function beInt(b) { const h = bytesHex(b); return h ? BigInt("0x" + h) : 0n; }

function decodeTail(data) {
  if (typeof data !== "string" || !/^0x[0-9a-fA-F]*$/.test(data) || data.length !== 10 + 2048 * 2) return null;
  const b = hexToBytes(data.slice(10));
  return {
    buyer1: "0x" + bytesHex(b.slice(335, 355)),
    orderHash: "0x" + bytesHex(b.slice(191, 223)),
    buyer: "0x" + bytesHex(b.slice(1860, 1880)),
    seller: "0x" + bytesHex(b.slice(1880, 1900)),
    nft: "0x" + bytesHex(b.slice(1900, 1920)),
    tokenId: Number(beInt(b.slice(1920, 1952))),
    amount: Number(beInt(b.slice(1952, 1984))),
    priceWei: beInt(b.slice(1984, 2016)).toString(),
    tailMarker: bytesHex(b.slice(1852, 1860)),
  };
}

function collectLogs(node, acc) {
  for (const lg of node.logs || []) acc.push(lg);
  for (const c of node.calls || []) collectLogs(c, acc);
  return acc;
}

async function prepare(tokenId, buyer, orderId) {
  buyer = buyer.toLowerCase();
  const [nftId, orders] = await liveOrders(tokenId);
  if (!nftId) return [404, { ok: false, error: "This NFT was not found on OKX." }];
  const order = pickOrder(orders, orderId);
  if (!order) return [409, { ok: false, error: orderId ? "This OKX listing is no longer available." : "This NFT has no active OKX listing in OKB." }];
  const owner = await ownerOf(tokenId);
  if (owner !== order.seller) return [409, { ok: false, error: "The OKX seller no longer owns this NFT." }];
  if (buyer === order.seller) return [400, { ok: false, error: "You are the seller of this OKX listing." }];
  const j = await httpJson(OKX + "trading/buy", { chain: CHAIN, items: [{ orderId: Number(order.orderId), nftId: String(nftId), takeCount: 1 }], walletAddress: buyer });
  const d = j.data || {};
  const steps = d.steps || [];
  if (j.code !== 0 || (d.errors && d.errors.length) || steps.length !== 1 || ((steps[0] || {}).items || []).length !== 1) {
    return [502, { ok: false, error: "OKX did not return a single buy transaction.", okxCode: j.code }];
  }
  const it = steps[0].items[0];
  let value;
  try { value = BigInt(String(it.value ?? "0")).toString(); } catch (e) { value = "invalid"; }
  const tx = { chainId: CHAIN, from: buyer, to: String(it.contractAddress || "").toLowerCase(), data: String(it.input || "").toLowerCase(), value };
  const resp = { ok: true, order, tx, okx: { action: steps[0].action, totalPrice: it.totalPrice, orderIds: it.orderIds, kind: it.kind } };
  const checks = [];
  const chk = (name, cond) => checks.push({ check: name, ok: !!cond });

  chk("transaction goes to the OKX marketplace contract", tx.to === OKX_MARKET);
  chk("calldata uses the OKX buy function 0x99818378", tx.data.slice(0, 10) === SELECTOR);
  chk("OKX returned one TakeOrders step", steps[0].action === "TakeOrders" && it.kind === "transaction");
  chk("OKX order id matches the listing", JSON.stringify((it.orderIds || []).map(String)) === JSON.stringify([order.orderId]));
  let totalOk = false;
  try { totalOk = decToWei(it.totalPrice) === BigInt(order.priceWei); } catch (e) { totalOk = false; }
  chk("value equals the OKX listing price", tx.value === order.priceWei && totalOk);
  const t = decodeTail(tx.data);
  resp.decoded = t;
  if (!t) chk("calldata has the expected OKX layout", false);
  else {
    chk("calldata has the expected OKX layout", t.tailMarker === TAIL_MARKER);
    chk("buyer in calldata is your wallet", t.buyer === buyer && t.buyer1 === buyer);
    chk("seller in calldata is the OKX seller", t.seller === order.seller);
    chk("NFT contract in calldata is TapeCode-Test1", t.nft === NFT);
    chk("token id in calldata is #" + tokenId, t.tokenId === Number(tokenId));
    chk("amount is 1", t.amount === 1);
    chk("price in calldata equals the OKX listing price", t.priceWei === order.priceWei);
    chk("order hash in calldata matches the OKX order", !!order.orderHash && t.orderHash === String(order.orderHash).toLowerCase());
  }
  // Read-only simulation with trace: the NFT Transfer must go from the seller to the buyer.
  // The buyer's balance is overridden in the simulation only, so the check tests the purchase, not the buyer's funds.
  let sim = { ran: false };
  let recipientProof = "backend";
  if (checks.every(c => c.ok)) {
    const call = { from: buyer, to: tx.to, data: tx.data, value: "0x" + BigInt(tx.value).toString(16) };
    const overrides = {};
    overrides[buyer] = { balance: "0x" + (BigInt(tx.value) + E18).toString(16) };
    const [tr, err] = await rpcSoft("debug_traceCall", [call, "latest", { tracer: "callTracer", tracerConfig: { withLog: true }, stateOverrides: overrides }]);
    if (tr !== null && typeof tr === "object") {
      const logs = collectLogs(tr, []);
      const transfers = logs.filter(lg => String(lg.address).toLowerCase() === NFT && (lg.topics || []).length === 4 && String(lg.topics[0]).toLowerCase() === TRANSFER);
      const match = transfers.filter(lg => Number(BigInt(lg.topics[3])) === Number(tokenId));
      sim = { ran: true, reverted: !!tr.error, nftTransfers: transfers.length };
      chk("simulation does not revert", !tr.error);
      chk("simulation sends this NFT from the seller to your wallet",
        match.length === 1 && ("0x" + match[0].topics[1].slice(-40)).toLowerCase() === order.seller && ("0x" + match[0].topics[2].slice(-40)).toLowerCase() === buyer);
    } else {
      // The trace RPC can be unavailable from the Worker (drpc rate-limits Cloudflare). Check that the call
      // does not revert here; the site then proves the NFT recipient with its own trace before asking the wallet.
      const [res, cerr] = await rpcSoft("eth_call", [call, "latest", overrides]);
      sim = { ran: true, trace: false, reverted: res === null, error: res === null ? String(JSON.stringify(cerr)).slice(0, 200) : null, traceError: String(JSON.stringify(err)).slice(0, 200) };
      chk("simulation does not revert", res !== null);
      recipientProof = "client";
    }
  }
  // Buyer's real balance, so the site can warn before asking the wallet to sign.
  try {
    const bal = BigInt(await rpc("eth_getBalance", [buyer, "latest"]));
    resp.buyerBalanceWei = bal.toString();
    resp.buyerHasFunds = bal >= BigInt(tx.value);
  } catch (e) { resp.buyerBalanceWei = null; resp.buyerHasFunds = null; }
  resp.simulation = sim;
  resp.recipientProof = recipientProof;
  resp.checks = checks;
  resp.verified = checks.every(c => c.ok);
  return [200, resp];
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Max-Age": "86400",
};
function json(code, obj) {
  return new Response(JSON.stringify(obj), { status: code, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export default {
  async fetch(request) {
    const u = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try {
      if (request.method === "GET" && u.pathname === "/api/health") return json(200, { ok: true, service: "okx-buy-backend", runtime: "cloudflare-worker" });
      if (request.method === "GET" && u.pathname === "/api/okx/quote") {
        const tid = Number(u.searchParams.get("tokenId") || "0");
        if (!Number.isInteger(tid) || tid < 1 || tid > 10000) return json(400, { ok: false, error: "bad tokenId" });
        const [nftId, orders] = await liveOrders(tid);
        return json(200, { ok: true, tokenId: tid, nftId, orders, best: orders[0] || null, owner: await ownerOf(tid) });
      }
      if (request.method === "POST" && u.pathname === "/api/okx/prepare") {
        let body = {};
        try { body = await request.json(); } catch (e) { return json(400, { ok: false, error: "bad JSON" }); }
        const tid = Number(body.tokenId);
        const buyer = String(body.buyer || "").toLowerCase();
        if (!Number.isInteger(tid) || tid < 1 || tid > 10000 || !/^0x[0-9a-f]{40}$/.test(buyer)) return json(400, { ok: false, error: "bad tokenId or buyer" });
        const [code, resp] = await prepare(tid, buyer, body.orderId ? String(body.orderId) : null);
        return json(code, resp);
      }
      return json(404, { ok: false, error: "not found" });
    } catch (e) {
      return json(502, { ok: false, error: "backend error: " + String(e && e.message || e) });
    }
  },
};

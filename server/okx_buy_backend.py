#!/usr/bin/env python3
"""Small backend for buying OKX TapeCode-Test1 listings from the TapeOut NFT marketplace site.

Why a backend: OKX's public web endpoints do not send CORS headers for other websites,
so the browser on GitHub Pages cannot call them. This server calls the same public,
unauthenticated endpoints that the OKX website itself uses, and returns the data to our site.

Read-only: it never holds keys and never sends transactions. The buyer's own wallet signs.

Endpoints (JSON, CORS open for GET/POST):
  GET  /api/health
  GET  /api/okx/quote?tokenId=1147[&orderId=...]
  POST /api/okx/prepare   {"tokenId": 1147, "buyer": "0x...", "orderId": optional}
"""
import json, os, sys, time, urllib.request, urllib.error
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

CHAIN = 196
PROJECT = 20687112
NFT = "0x0e91460d6823c711643e650a9a4c0cc21de41614"
OKX_MARKET = "0xa7fd99748ce527eadc0bdac60cba8a4ef4090f7c"
SEAPORT = "0x0000000000000068f116a894984e2db1123eb395"
ZONE = "0xdf2d4bffec010debd302674c9fb9cda99bb5e852"
ZERO = "0x0000000000000000000000000000000000000000"
OKX = "https://web3.okx.com/priapi/v1/nft/"
RPCS = ["https://xlayer.drpc.org", "https://rpc.xlayer.tech", "https://xlayerrpc.okx.com"]
UA = {"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"}

TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
SELECTOR = "0x99818378"


def http_json(url, body=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=UA, method="POST" if data is not None else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def rpc(method, params):
    last = None
    for url in RPCS:
        try:
            j = http_json(url, {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, timeout=40)
            if "result" in j:
                return j["result"]
            last = j.get("error")
        except Exception as e:  # try next RPC
            last = str(e)
    raise RuntimeError("X Layer RPC failed: %s" % last)


def rpc_soft(method, params):
    """Like rpc, but returns (result, error) and prefers an RPC that supports the method."""
    last = None
    for url in RPCS:
        try:
            j = http_json(url, {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, timeout=40)
            if "result" in j:
                return j["result"], None
            last = j.get("error")
        except urllib.error.HTTPError as e:
            try:
                j = json.loads(e.read().decode())
                if "error" in j and isinstance(j["error"], dict) and "revert" in json.dumps(j["error"]).lower():
                    return None, j["error"]
            except Exception:
                pass
            last = str(e)
        except Exception as e:
            last = str(e)
    return None, last


def find_nft_id(token_id):
    j = http_json(OKX + "secondary/market", {"sources": [], "stateIn": [], "nameSearch": str(token_id), "sortBy": "makeOrderUsd",
                                             "ownerAddressIn": [], "contentTypes": [], "projectIn": [PROJECT], "pageNum": 1, "pageSize": 48, "cursor": ""})
    for it in (j.get("data") or {}).get("list") or []:
        if str(it.get("tokenId")) == str(token_id) and str(it.get("contractAddress", "")).lower() == NFT:
            return it["id"]
    return None


def okb_to_wei(x):
    return int(Decimal(str(x)) * Decimal(10) ** 18)


def live_orders(token_id):
    """Active OKX (source 4) sell orders for native OKB, cheapest first."""
    nft_id = find_nft_id(token_id)
    if not nft_id:
        return None, []
    j = http_json(OKX + "order/pc/orders?nftId=%s&showAllOrder=true" % nft_id)
    out = []
    now = time.time()
    for o in (j.get("data") or {}).get("list") or []:
        p = ((o.get("okxSeaportOrderParam") or {}).get("parameters")) or {}
        if o.get("source") != 4 or o.get("currency") != "OKB":
            continue
        if str(o.get("contractAddress", "")).lower() != NFT or str(o.get("tokenId")) != str(token_id):
            continue
        if str(o.get("payTokenAddress", ZERO)).lower() != ZERO:
            continue
        if not p or p.get("orderType") != 2 or str(p.get("zone", "")).lower() != ZONE:
            continue
        if str(o.get("protocolAddress", "")).lower() != SEAPORT:
            continue
        end = int(p.get("endTime") or 0)
        if end and end <= now:
            continue
        cons = p.get("consideration") or []
        if not cons or any(c.get("itemType") != 0 or str(c.get("token", ZERO)).lower() != ZERO for c in cons):
            continue
        offer = p.get("offer") or []
        if len(offer) != 1 or offer[0].get("itemType") != 2 or str(offer[0].get("token", "")).lower() != NFT or str(offer[0].get("identifierOrCriteria")) != str(token_id):
            continue
        total = sum(int(c["startAmount"]) for c in cons)
        seller = str(p.get("offerer", "")).lower()
        out.append({
            "orderId": str(o["id"]), "nftId": str(nft_id), "tokenId": int(token_id), "seller": seller,
            "priceWei": str(total), "priceOkb": format(Decimal(total) / Decimal(10) ** 18, "f"),
            "orderHash": o.get("orderHash"), "expiresAt": end,
            "feeWei": str(sum(int(c["startAmount"]) for c in cons[1:])),
        })
    out.sort(key=lambda x: int(x["priceWei"]))
    return nft_id, out


def owner_of(token_id):
    r = rpc("eth_call", [{"to": NFT, "data": "0x6352211e" + hex(int(token_id))[2:].rjust(64, "0")}, "latest"])
    return "0x" + r[-40:]


def pick_order(orders, order_id=None):
    if order_id:
        for o in orders:
            if o["orderId"] == str(order_id):
                return o
        return None
    return orders[0] if orders else None


def decode_tail(data):
    """Fixed-position fields of the OKX market buy calldata (selector 0x99818378), verified on several listings."""
    b = bytes.fromhex(data[10:])
    if len(b) != 2048:
        return None
    return {
        "buyer1": "0x" + b[335:355].hex(),
        "orderHash": "0x" + b[191:223].hex(),
        "buyer": "0x" + b[1860:1880].hex(),
        "seller": "0x" + b[1880:1900].hex(),
        "nft": "0x" + b[1900:1920].hex(),
        "tokenId": int.from_bytes(b[1920:1952], "big"),
        "amount": int.from_bytes(b[1952:1984], "big"),
        "priceWei": str(int.from_bytes(b[1984:2016], "big")),
        "tailMarker": b[1852:1860].hex(),
    }


def collect_logs(node, acc):
    for lg in node.get("logs") or []:
        acc.append(lg)
    for c in node.get("calls") or []:
        collect_logs(c, acc)


def prepare(token_id, buyer, order_id=None):
    buyer = buyer.lower()
    nft_id, orders = live_orders(token_id)
    if not nft_id:
        return 404, {"ok": False, "error": "This NFT was not found on OKX."}
    order = pick_order(orders, order_id)
    if not order:
        return 409, {"ok": False, "error": "This OKX listing is no longer available." if order_id else "This NFT has no active OKX listing in OKB."}
    owner = owner_of(token_id)
    if owner != order["seller"]:
        return 409, {"ok": False, "error": "The OKX seller no longer owns this NFT."}
    if buyer == order["seller"]:
        return 400, {"ok": False, "error": "You are the seller of this OKX listing."}
    j = http_json(OKX + "trading/buy", {"chain": CHAIN, "items": [{"orderId": int(order["orderId"]), "nftId": str(nft_id), "takeCount": 1}], "walletAddress": buyer})
    d = j.get("data") or {}
    steps = d.get("steps") or []
    if j.get("code") != 0 or d.get("errors") or len(steps) != 1 or len(steps[0].get("items") or []) != 1:
        return 502, {"ok": False, "error": "OKX did not return a single buy transaction.", "okxCode": j.get("code")}
    it = steps[0]["items"][0]
    tx = {"chainId": CHAIN, "from": buyer, "to": str(it.get("contractAddress", "")).lower(), "data": it.get("input", ""), "value": str(it.get("value", "0"))}
    resp = {"ok": True, "order": order, "tx": tx, "okx": {"action": steps[0].get("action"), "totalPrice": it.get("totalPrice"), "orderIds": it.get("orderIds"), "kind": it.get("kind")}}
    checks = []

    def chk(name, cond):
        checks.append({"check": name, "ok": bool(cond)})

    chk("transaction goes to the OKX marketplace contract", tx["to"] == OKX_MARKET)
    chk("calldata uses the OKX buy function 0x99818378", tx["data"][:10].lower() == SELECTOR)
    chk("OKX returned one TakeOrders step", steps[0].get("action") == "TakeOrders" and it.get("kind") == "transaction")
    chk("OKX order id matches the listing", [str(x) for x in (it.get("orderIds") or [])] == [order["orderId"]])
    chk("value equals the OKX listing price", tx["value"] == order["priceWei"] and okb_to_wei(it.get("totalPrice")) == int(order["priceWei"]))
    t = decode_tail(tx["data"])
    resp["decoded"] = t
    if t is None:
        chk("calldata has the expected OKX layout", False)
    else:
        chk("calldata has the expected OKX layout", t["tailMarker"] == "000000b400010100")
        chk("buyer in calldata is your wallet", t["buyer"] == buyer and t["buyer1"] == buyer)
        chk("seller in calldata is the OKX seller", t["seller"] == order["seller"])
        chk("NFT contract in calldata is TapeCode-Test1", t["nft"] == NFT)
        chk("token id in calldata is #%s" % token_id, t["tokenId"] == int(token_id))
        chk("amount is 1", t["amount"] == 1)
        chk("price in calldata equals the OKX listing price", t["priceWei"] == order["priceWei"])
        chk("order hash in calldata matches the OKX order", t["orderHash"] == str(order["orderHash"]).lower())
    # read-only simulation with trace: the NFT Transfer must go from the seller to the buyer
    sim = {"ran": False}
    if all(c["ok"] for c in checks):
        call = {"from": buyer, "to": tx["to"], "data": tx["data"], "value": hex(int(tx["value"]))}
        # Give the buyer a simulated balance so the check tests the purchase itself, not the buyer's funds.
        overrides = {buyer: {"balance": hex(int(tx["value"]) + 10 ** 18)}}
        tr, err = rpc_soft("debug_traceCall", [call, "latest", {"tracer": "callTracer", "tracerConfig": {"withLog": True}, "stateOverrides": overrides}])
        if tr is not None:
            logs = []
            collect_logs(tr, logs)
            transfers = [lg for lg in logs if lg["address"].lower() == NFT and lg["topics"][0].lower() == TRANSFER and len(lg["topics"]) == 4]
            match = [lg for lg in transfers if int(lg["topics"][3], 16) == int(token_id)]
            sim = {"ran": True, "reverted": bool(tr.get("error")), "nftTransfers": len(transfers)}
            chk("simulation does not revert", not tr.get("error"))
            chk("simulation sends this NFT from the seller to your wallet",
                len(match) == 1 and ("0x" + match[0]["topics"][1][-40:]).lower() == order["seller"] and ("0x" + match[0]["topics"][2][-40:]).lower() == buyer)
        else:
            res, cerr = rpc_soft("eth_call", [{"from": buyer, "to": tx["to"], "data": tx["data"], "value": hex(int(tx["value"]))}, "latest", overrides])
            sim = {"ran": True, "trace": False, "reverted": res is None, "error": str(cerr)[:200] if res is None else None}
            chk("simulation does not revert", res is not None)
    resp["simulation"] = sim
    resp["checks"] = checks
    resp["verified"] = all(c["ok"] for c in checks)
    return 200, resp


class H(BaseHTTPRequestHandler):
    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type")

    def send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        try:
            if u.path == "/api/health":
                return self.send(200, {"ok": True, "service": "okx-buy-backend"})
            if u.path == "/api/okx/quote":
                tid = int(q.get("tokenId", ["0"])[0])
                if not 1 <= tid <= 10000:
                    return self.send(400, {"ok": False, "error": "bad tokenId"})
                nft_id, orders = live_orders(tid)
                return self.send(200, {"ok": True, "tokenId": tid, "nftId": nft_id, "orders": orders, "best": orders[0] if orders else None, "owner": owner_of(tid)})
            return self.send(404, {"ok": False, "error": "not found"})
        except Exception as e:
            return self.send(502, {"ok": False, "error": "backend error: %s" % e})

    def do_POST(self):
        u = urlparse(self.path)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n) or b"{}")
            if u.path == "/api/okx/prepare":
                tid = int(body.get("tokenId"))
                buyer = str(body.get("buyer", "")).lower()
                if not 1 <= tid <= 10000 or len(buyer) != 42 or not buyer.startswith("0x"):
                    return self.send(400, {"ok": False, "error": "bad tokenId or buyer"})
                int(buyer, 16)
                code, resp = prepare(tid, buyer, body.get("orderId"))
                return self.send(code, resp)
            return self.send(404, {"ok": False, "error": "not found"})
        except Exception as e:
            return self.send(502, {"ok": False, "error": "backend error: %s" % e})

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), fmt % args))


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8787"))
    ThreadingHTTPServer(("0.0.0.0", port), H).serve_forever()

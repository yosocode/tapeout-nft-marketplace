import asyncio, os, sys, json, urllib.request
from playwright.async_api import async_playwright
ROOT = "/workspace/tapeout-nft-marketplace"
LIVE = sys.argv[1] if len(sys.argv) > 1 else None
BASE = LIVE or "http://localhost:8765/"
PRE = "live-" if LIVE else "local-"
passed = 0
def ok(name, cond, detail=""):
    global passed
    if not cond:
        print("FAIL -", name, detail); sys.exit(1)
    passed += 1; print("ok -", name)
def rpc(method, params):
    req = urllib.request.Request("https://rpc.xlayer.tech", data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=40))["result"]
async def overflow(p):
    sw, iw = await p.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    return sw <= iw + 1, (sw, iw)
async def main():
    errors = []
    metaB = "https://nft.taperelay.com/tct1/1ac12328e579f247b66594163f0fcd833d08c3d15304f4ea4c7237c5390ad1a8/"
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path="/usr/bin/google-chrome")
        p = await b.new_page(viewport={"width": 1280, "height": 900})
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        # OKX pictures
        await p.goto(BASE + "#/okx-listings")
        await p.wait_for_selector('[data-testid="okx-row"]', timeout=30000)
        await p.wait_for_timeout(6000)
        for y in range(0, 6000, 600):
            await p.evaluate("window.scrollTo(0, " + str(y) + ")"); await p.wait_for_timeout(700)
        await p.evaluate("window.scrollTo(0, 0)"); await p.wait_for_timeout(1500)
        rows = await p.evaluate("[...document.querySelectorAll('[data-testid=okx-row]')].map(r => [r.dataset.id, (r.querySelector('[data-testid=okx-thumb] img')||{}).src || null, (() => { const i = r.querySelector('[data-testid=okx-thumb] img'); return i ? i.complete && i.naturalWidth > 0 : false; })(), (r.querySelector('[data-testid=okx-buy-link]')||{}).href])")
        ok("every OKX listing row on page 1 has an NFT picture", len(rows) == 48 and all(r[1] for r in rows), [r for r in rows if not r[1]][:3])
        ok("OKX listing pictures load", sum(1 for r in rows if r[2]) == 48, sum(1 for r in rows if r[2]))
        bad = []
        for rid, src, _, _ in rows[:6]:
            m = json.load(urllib.request.urlopen(metaB + rid))
            if m["image"] != src: bad.append((rid, src, m["image"]))
        ok("OKX listing pictures are the real metadata images", not bad, bad)
        ok("Buy on OKX links still open OKX", all(r[3] == "https://web3.okx.com/nft/asset/xlayer/0x0e91460d6823c711643e650a9a4c0cc21de41614/" + r[0] for r in rows))
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "okx-pictures-desktop.png"))
        # Activity
        ok("nav has Activity link", await p.locator('nav a[href="#/activity"]').count() == 1)
        await p.click('nav a[href="#/activity"]')
        await p.wait_for_selector('[data-testid="act-row"]', timeout=60000)
        await p.wait_for_selector('[data-testid="act-live"]', timeout=120000)
        await p.wait_for_timeout(6000)
        title = await p.locator('[data-testid="act-title"]').inner_text()
        ok("Activity page is labeled Recent activity", "Recent activity" in title, title)
        src = await p.locator('[data-testid="act-source"]').inner_text()
        ok("source note says recent only and OKX activity not included (CORS)", "Recent activity only" in src and "CORS" in src)
        ok("old demo activity is not shown", "faucet" not in (await p.locator("#app").inner_text()).lower())
        blk = int((await p.locator('[data-testid="act-block"]').inner_text()).replace(",", ""))
        latest = int(rpc("eth_blockNumber", []), 16)
        ok("live read reached the latest X Layer blocks", latest - blk < 200, (blk, latest))
        arows = await p.evaluate("[...document.querySelectorAll('[data-testid=act-row]')].map(r => [r.dataset.kind, r.dataset.id, r.dataset.block, r.querySelector('[data-testid=act-tx]').href, (r.querySelector('[data-testid=act-thumb] img')||{}).src || null])")
        ok("activity rows shown with pictures", len(arows) == 50 and sum(1 for r in arows if r[4]) >= 40, (len(arows), sum(1 for r in arows if r[4])))
        blocks = [int(r[2]) for r in arows]
        ok("activity sorted newest first", blocks == sorted(blocks, reverse=True))
        bad = []
        for kind, tid, blk_, href, _ in arows[:5]:
            tx = href.split("/tx/")[1]
            rc = rpc("eth_getTransactionReceipt", [tx])
            hit = [lg for lg in rc["logs"] if lg["address"].lower() == "0x0e91460d6823c711643e650a9a4c0cc21de41614" and lg["topics"][0].startswith("0xddf252ad") and int(lg["topics"][3], 16) == int(tid)]
            if not hit or int(rc["blockNumber"], 16) != int(blk_): bad.append((tid, tx))
        ok("top activity rows match real X Layer transaction receipts", not bad, bad)
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "activity-desktop.png"))
        await p.click('[data-testid="act-filter"][data-filter="market"]')
        await p.wait_for_timeout(800)
        ok("Our marketplace filter shows honest empty state", "No listings, sales or offers" in await p.locator('[data-testid="act-empty"]').inner_text())
        await p.click('[data-testid="act-filter"][data-filter="all"]')
        await p.fill('[data-testid="act-search"]', "340"); await p.wait_for_timeout(3000)
        ids = await p.evaluate("[...document.querySelectorAll('[data-testid=act-row]')].map(r => r.dataset.id)")
        ok("token search filters activity", ids and all(i.startswith("340") for i in ids), ids[:5])
        # PFP unchanged
        await p.goto(BASE + "#/collection/tapecode-test1")
        await p.wait_for_selector('.col-ava img[data-testid="tc-pfp"]', timeout=60000)
        ok("collection PFP is still Ryan's X avatar", await p.locator('.col-ava img[data-testid="tc-pfp"]').get_attribute("src") == "assets/ryan-x-pfp.jpg")
        try:
            await p.wait_for_selector('[data-testid="tc-tier-bar"]', timeout=60000)
        except Exception:
            pass
        ok("tiers still shown", await p.locator('[data-testid="tc-tier-bar"]').count() == 1)
        ok("no floor price box added", "floor" not in (await p.locator(".col-info, [data-testid=tc-collection]").first.inner_text()).lower() if await p.locator("[data-testid=tc-collection]").count() else True)
        m = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        mp = await m.new_page()
        mp.on("pageerror", lambda e: errors.append(str(e)))
        for route, name, sel in [("#/okx-listings", "okx-pictures", '[data-testid="okx-row"]'), ("#/activity", "activity", '[data-testid="act-row"]')]:
            await mp.goto(BASE + route)
            await mp.wait_for_selector(sel, timeout=60000)
            await mp.wait_for_timeout(6000)
            good, d = await overflow(mp)
            ok("mobile " + name + " no horizontal overflow", good, d)
            await mp.screenshot(path=os.path.join(ROOT, "tests", PRE + name + "-mobile.png"))
        ok("no page errors", errors == [], errors[:4])
        await b.close()
    print("activity/picture tests passed:", passed)
asyncio.run(main())

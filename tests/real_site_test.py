import asyncio, os, sys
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
MOCK = """
  window.__calls = []; window.__sent = [];
  window.ethereum = { isMetaMask: true,
    request: async ({ method, params }) => {
      window.__calls.push(method);
      if (method === "eth_requestAccounts") { sessionStorage.__auth = "1"; return ["0x9fea8af01993ad80d1b1becc68c3eb51c58df9ba"]; }
      if (method === "eth_accounts") return sessionStorage.__auth ? ["0x9fea8af01993ad80d1b1becc68c3eb51c58df9ba"] : [];
      if (method === "eth_chainId") return "0xc4";
      if (method === "eth_sendTransaction") { window.__sent.push(params[0]); throw Object.assign(new Error("rejected"), {code: 4001}); }
      throw new Error("unexpected " + method);
    }, on: () => {} };
"""
async def overflow(p):
    sw, iw = await p.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    return sw <= iw + 1, (sw, iw)
async def main():
    errors = []
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path="/usr/bin/google-chrome")
        ctx = await b.new_context(viewport={"width": 1280, "height": 900})
        await ctx.add_init_script(MOCK)
        p = await ctx.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        await p.goto(BASE); await p.wait_for_selector('[data-testid="real-home"]')
        await p.wait_for_timeout(4000)
        nav = (await p.locator("nav").inner_text()).lower()
        body = (await p.locator("body").inner_text()).lower()
        ok("no faucet, mint or demo in navigation", "faucet" not in nav and "mint" not in nav and "demo" not in nav, nav)
        ok("no example collections on home", "circuit sigils" not in body and "tape reels" not in body and "faucet" not in body)
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "real-home-desktop.png"), full_page=True)
        for route in ["#/mint", "#/faucet", "#/explore", "#/collections"]:
            await p.goto(BASE + route); await p.wait_for_timeout(300)
            ok(route + " is turned off", await p.locator('[data-testid="turned-off"]').count() == 1)
        await p.goto(BASE + "#/activity")
        await p.wait_for_selector('[data-testid="act-title"]', timeout=60000)
        ok("#/activity shows real recent on-chain activity, not the turned-off page", await p.locator('[data-testid="turned-off"]').count() == 0 and "Recent activity" in await p.locator('[data-testid="act-title"]').inner_text())
        await p.goto(BASE + "#/collection/tapecode-test1")
        await p.wait_for_selector('[data-testid="tc-card"] img', timeout=60000)
        await p.wait_for_timeout(3000)
        st = await p.locator('[data-testid="tc-market-status"]').inner_text()
        ok("collection says OKB trading is live with contract address", "live" in st and "0xaaDfEE02d7dB14d8B38443eb0584d7867fa810DE" in st and "not deployed" not in st, st)
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "real-tapecode-collection-desktop.png"))
        await p.goto(BASE + "#/tapecode/1147")
        await p.wait_for_selector('[data-testid="tc-okx-item"]', timeout=60000)
        await p.wait_for_function("document.querySelector('[data-testid=tc-trade]') && !/Reading listings/.test(document.querySelector('[data-testid=tc-trade]').innerText)", timeout=60000)
        it = await p.locator('[data-testid="tc-trade"]').inner_text()
        ok("item #1147 shows its OKX listing price 0.7598 OKB labeled OKX, with Buy on OKX link", "OKX listing" in it and "0.7598 OKB" in it and "cannot be bought here" in it, it)
        href = await p.locator('[data-testid="tc-okx-link"]').get_attribute("href")
        ok("Buy on OKX links to the OKX item page", href == "https://web3.okx.com/nft/asset/xlayer/0x0e91460d6823c711643e650a9a4c0cc21de41614/1147", href)
        ok("item page says marketplace live, not not-live", "OKB trading on this site: live" in it and "Not live" not in it, it)
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "real-tapecode-item-desktop.png"))
        await p.goto(BASE + "#/okx-listings")
        await p.wait_for_selector('[data-testid="okx-row"]', timeout=30000)
        n = await p.locator('[data-testid="okx-row"]').count()
        cnt = await p.locator('[data-testid="okx-count"]').inner_text()
        prices = await p.evaluate("[...document.querySelectorAll('[data-testid=okx-price]')].slice(0,3).map(e => e.textContent)")
        ok("OKX listings page lists 575 OKX listings, 48 per page, lowest first", n == 48 and cnt.startswith("575") and prices[0].startswith("0.7598"), (n, cnt, prices))
        ok("OKX page says snapshot and cannot be bought through our contract", "Snapshot, not live" in await p.locator('[data-testid="okx-snapshot-note"]').inner_text() and "cannot be bought through our marketplace contract" in await p.locator("#app").inner_text())
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "okx-listings-desktop.png"))
        # connect
        await p.click('[data-testid="header-connect"]')
        await p.wait_for_selector('[data-testid="header-address"]')
        ok("header has no faucet balance", await p.locator('[data-testid="header-faucet"]').count() == 0)
        # owner flow on an owned token
        owned = await p.evaluate("(() => { return fetch('data/tapecode-owners.json').then(r => r.json()).then(j => j.owners.findIndex(o => o === '9fea8af01993ad80d1b1becc68c3eb51c58df9ba') + 1); })()")
        await p.goto(BASE + "#/tapecode/" + str(owned)); await p.reload()
        await p.wait_for_selector('[data-testid="tc-list-btn"]', timeout=60000)
        own = await p.locator('[data-testid="tc-owner"]').inner_text()
        ok("owner sees list controls on an owned token #" + str(owned), own == "You", own)
        approve_visible = await p.locator('[data-testid="tc-approve-btn"]').count()
        ok("owner sees approve step before listing", approve_visible == 1)
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "real-owner-item-desktop.png"))
        if approve_visible:
            await p.click('[data-testid="tc-approve-btn"]')
            await p.wait_for_timeout(1500)
            sent = await p.evaluate("window.__sent")
            ok("approve asks the wallet for approve(marketplace, tokenId) on the NFT contract", len(sent) == 1 and sent[0]["to"].lower() == "0x0e91460d6823c711643e650a9a4c0cc21de41614" and sent[0]["data"].startswith("0x095ea7b3") and "aadfee02d7db14d8b38443eb0584d7867fa810de" in sent[0]["data"].lower(), sent)
            ok("rejected approval is reported, nothing sent", "rejected" in await p.locator('[data-testid="tc-msg"]').inner_text())
        # buyer offer on #1147
        await p.goto(BASE + "#/tapecode/1147"); await p.reload()
        await p.wait_for_selector('[data-testid="tc-offer-btn"]', timeout=60000)
        await p.fill('[data-testid="tc-offer-amt"]', "0.5")
        await p.click('[data-testid="tc-offer-btn"]')
        await p.wait_for_timeout(1500)
        sent = await p.evaluate("window.__sent")
        last = sent[-1]
        ok("offer sends makeOffer to marketplace with 0.5 OKB value", last["to"].lower() == "0xaadfee02d7db14d8b38443eb0584d7867fa810de" and last["data"].startswith("0xf9252fec") and int(last["value"], 16) == 5 * 10**17, last)
        # create collection
        await p.goto(BASE + "#/create"); await p.reload()
        await p.wait_for_selector('[data-testid="cc-deploy"]')
        ok("create page explains new collections cannot use our marketplace yet", "cannot be listed or sold on this marketplace yet" in await p.locator("#app").inner_text())
        await p.fill('[data-testid="cc-name"]', "My TapeOut Collection")
        await p.fill('[data-testid="cc-symbol"]', "MTOC")
        await p.fill('[data-testid="cc-base"]', "https://example.com/metadata/")
        await p.fill('[data-testid="cc-max"]', "100")
        await p.click('[data-testid="cc-deploy"]')
        await p.wait_for_timeout(2000)
        sent = await p.evaluate("window.__sent")
        last = sent[-1]
        ok("deploy is a contract-creation tx from the connected wallet (no 'to')", not last.get("to") and last["from"].lower() == "0x9fea8af01993ad80d1b1becc68c3eb51c58df9ba" and last["data"].startswith("0x6080"), {k: (v[:20] if isinstance(v, str) else v) for k, v in last.items()})
        ok("rejected deployment is reported", "rejected" in await p.locator('[data-testid="cc-msg"]').inner_text())
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "create-desktop.png"), full_page=True)
        calls = await p.evaluate("window.__calls")
        ok("no signatures requested", "personal_sign" not in calls and "eth_signTypedData_v4" not in calls, calls)
        m = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        mp = await m.new_page()
        mp.on("pageerror", lambda e: errors.append(str(e)))
        for route, name in [("", "real-home"), ("#/collection/tapecode-test1", "real-tapecode-collection"), ("#/tapecode/1147", "real-tapecode-item"), ("#/okx-listings", "okx-listings"), ("#/create", "create")]:
            await mp.goto(BASE + route); await mp.wait_for_timeout(6000)
            good, d = await overflow(mp)
            ok("mobile " + name + " has no horizontal overflow", good, d)
            await mp.screenshot(path=os.path.join(ROOT, "tests", PRE + name + "-mobile.png"))
        ok("no page errors", errors == [], errors)
        await b.close()
    print("real-site tests passed:", passed)
asyncio.run(main())

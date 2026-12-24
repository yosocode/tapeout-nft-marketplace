import asyncio, threading, http.server, functools, os, sys
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = 0
def ok(name, cond, detail=""):
    global passed
    if not cond:
        print("FAIL -", name, detail); sys.exit(1)
    passed += 1; print("ok -", name)

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

MOCK = """
  window.__calls = [];
  window.ethereum = { isMetaMask: true,
    request: async ({ method }) => {
      window.__calls.push(method);
      if (method === "eth_requestAccounts") { sessionStorage.__auth = "1"; return ["0x1111111111111111111111111111111111111111"]; }
      if (method === "eth_accounts") return sessionStorage.__auth ? ["0x1111111111111111111111111111111111111111"] : [];
      if (method === "eth_chainId") return "0x38";
      if (method === "eth_call") return "0x" + (12345678900n).toString(16);
      throw new Error("unexpected " + method);
    }, on: () => {} };
"""

async def no_overflow(p):
    sw, iw = await p.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    return sw <= iw + 1, (sw, iw)

async def main():
    h = functools.partial(Q, directory=ROOT)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d/" % srv.server_address[1]
    errors = []
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path="/usr/bin/google-chrome")
        ctx = await b.new_context(viewport={"width": 1280, "height": 900})
        await ctx.add_init_script(MOCK)
        p = await ctx.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        await p.goto(base)
        body = await p.locator("body").inner_text()
        ok("no Demo account anywhere on the home page", "demo" not in body.lower(), body[:300])
        ok("home is labeled unofficial concept, Main account only", "Unofficial concept" in body and "Main account only" in body)
        n = await p.locator('[data-testid="nft-card"]').count()
        imgs = await p.evaluate("[...document.querySelectorAll('[data-testid=nft-card] img')].every(i => i.complete && i.naturalWidth > 0)")
        ok("home lists recently listed NFTs with loaded artwork", n > 0 and imgs, (n, imgs))
        await p.goto(base + "#/explore")
        n = await p.locator('[data-testid="nft-card"]').count()
        ok("explore shows 40 example NFTs", n == 40, n)
        await p.click('[data-action="fcol"][data-col="reels"]')
        n = await p.locator('[data-testid="nft-card"]').count()
        ok("collection filter works", n == 8, n)
        await p.click('[data-action="fcol"][data-col="all"]')

        # buy before connecting is blocked
        target = await p.evaluate("TNM && null")  # placeholder
        await p.goto(base + "#/faucet")
        ok("faucet asks to connect first", await p.locator('[data-testid="connect-prompt"]').is_visible() and await p.locator('[data-testid="claim-btn"]').is_disabled())

        await p.click('[data-testid="header-connect"]')
        await p.wait_for_selector('[data-testid="header-address"]')
        await p.wait_for_function("/123\\.4567/.test(document.querySelector('[data-testid=header-real]').innerText)")
        ok("wallet connected and real $BEM balance read", "123.4567" in await p.locator('[data-testid="header-real"]').inner_text())
        ok("faucet balance starts at 0", (await p.locator('[data-testid="header-faucet"]').inner_text()).startswith("0 "))
        await p.click('[data-testid="claim-btn"]')
        fb = await p.locator('[data-testid="faucet-balance"]').inner_text()
        cd = await p.locator('[data-testid="cooldown"]').inner_text()
        ok("faucet claim gives 500 faucet $BEM (test) and starts cooldown", fb == "500" and "Next claim in" in cd and await p.locator('[data-testid="claim-btn"]').is_disabled(), (fb, cd))
        await p.reload()
        ok("faucet balance persists after reload", (await p.locator('[data-testid="faucet-balance"]').inner_text()) == "500")
        await p.screenshot(path=os.path.join(ROOT, "tests", "shot-faucet-desktop.png"), full_page=True)

        # mint
        await p.goto(base + "#/mint")
        await p.click('[data-action="mint-pick"][data-col="agents"]')
        await p.click('[data-testid="mint-btn"]')
        await p.wait_for_selector('[data-testid="mint-result"]')
        minted = await p.locator('[data-testid="mint-result"]').inner_text()
        hb = await p.locator('[data-testid="header-faucet"]').inner_text()
        ok("mint costs 25 faucet $BEM and creates an owned NFT", "TapeTape Agents" in minted and hb.startswith("475"), (minted[:80], hb))
        await p.screenshot(path=os.path.join(ROOT, "tests", "shot-mint-desktop.png"), full_page=True)
        href = await p.locator('[data-testid="mint-result"] a.btn-primary').get_attribute("href")
        await p.goto(base + href)
        await p.fill("#listPrice", "120")
        await p.click('[data-testid="list-btn"]')
        ok("owner can list a minted NFT", "120" in await p.locator('[data-testid="nft-price"]').inner_text())
        await p.click('[data-testid="unlist-btn"]')
        ok("owner can unlist", await p.locator('[data-testid="unlist-btn"]').count() == 0 and "List NFT" in await p.locator('[data-testid="list-btn"]').inner_text())

        # buy
        await p.goto(base + "#/explore")
        await p.click('.status-tabs [data-status="listed"]')
        buy_id = await p.evaluate("(() => { const s = JSON.parse(localStorage.getItem('tnm.market.v1')); const n = s.nfts.find(x => x.listed && x.price <= 400 && x.owner.startsWith('bot:')); return [n.id, n.price]; })()")
        await p.goto(base + "#/nft/" + buy_id[0])
        await p.click('[data-testid="buy-btn"]')
        owner = await p.locator('[data-testid="nft-owner"]').inner_text()
        hb = float((await p.locator('[data-testid="header-faucet"]').inner_text()).split()[0].replace(",", ""))
        ok("buy transfers NFT to the wallet and deducts faucet $BEM", owner == "You" and abs(hb - (475 - buy_id[1])) < 1e-6, (owner, hb, buy_id))
        await p.screenshot(path=os.path.join(ROOT, "tests", "shot-nft-owned-desktop.png"), full_page=True)

        # offer on another NFT
        off_id = await p.evaluate("(() => { const s = JSON.parse(localStorage.getItem('tnm.market.v1')); const n = s.nfts.find(x => !x.listed && x.owner.startsWith('bot:') && !x.offers.some(o => o.from.startsWith('user:'))); return n.id; })()")
        await p.goto(base + "#/nft/" + off_id)
        await p.fill("#offerAmt", "50")
        await p.click('[data-testid="offer-btn"]')
        hb2 = float((await p.locator('[data-testid="header-faucet"]').inner_text()).split()[0].replace(",", ""))
        ok("offer escrows 50 faucet $BEM", abs(hb2 - (hb - 50)) < 1e-6 and await p.locator('[data-testid="cancel-offer"]').count() == 1, (hb, hb2))
        await p.click('[data-testid="cancel-offer"]')
        hb3 = float((await p.locator('[data-testid="header-faucet"]').inner_text()).split()[0].replace(",", ""))
        ok("cancelling an offer refunds escrow", abs(hb3 - hb) < 1e-6, (hb, hb3))

        # accept a bot offer on an owned NFT (sell)
        await p.evaluate("""(() => { const s = JSON.parse(localStorage.getItem('tnm.market.v1')); const n = s.nfts.find(x => x.id === '%s'); n.offers = [{id:'t-offer', from:'bot:b2', amount: 33, at: null}]; localStorage.setItem('tnm.market.v1', JSON.stringify(s)); })()""" % buy_id[0])
        await p.goto(base + "#/nft/" + buy_id[0]); await p.reload()
        await p.click('[data-testid="accept-offer"]')
        owner = await p.locator('[data-testid="nft-owner"]').inner_text()
        hb4 = float((await p.locator('[data-testid="header-faucet"]').inner_text()).split()[0].replace(",", ""))
        ok("accepting an offer sells the NFT and pays faucet $BEM", owner != "You" and abs(hb4 - (hb3 + 33)) < 1e-6, (owner, hb4, hb3))

        # profile
        await p.goto(base + "#/profile")
        ptxt = await p.locator("#app").inner_text()
        ok("profile shows wallet, faucet test balance, real $BEM, no withdraw", "0x1111" in ptxt and "faucet $BEM (test)" in ptxt and "123.4567" in ptxt and "withdraw" not in ptxt.lower().replace("no deposit or withdraw", ""), ptxt[:400])
        await p.screenshot(path=os.path.join(ROOT, "tests", "shot-profile-desktop.png"), full_page=True)
        await p.goto(base + "#/activity")
        atxt = await p.locator("#app").inner_text()
        labels = await p.evaluate("[...document.querySelectorAll('[data-testid=feed-item] .feed-who')].map(e => e.textContent)")
        import re
        ok("activity feed masks collector names", len(labels) > 5 and all(("*" in x) or ("…" in x) or x == "You" for x in labels), labels)
        ok("activity says local and not on-chain", "local to this browser" in atxt and "not on-chain" in atxt)

        calls = await p.evaluate("window.__calls")
        ok("wallet only received connect/read requests, never a transaction or signature", all(c in ("eth_requestAccounts", "eth_accounts", "eth_chainId", "eth_call") for c in calls), calls)

        # mobile
        await p.set_viewport_size({"width": 390, "height": 844})
        for route, name in [("#/", "home"), ("#/explore", "explore"), ("#/nft/" + off_id, "nft"), ("#/mint", "mint"), ("#/faucet", "faucet"), ("#/profile", "profile"), ("#/activity", "activity"), ("#/collections", "collections")]:
            await p.goto(base + route); await p.wait_for_timeout(200)
            good, d = await no_overflow(p)
            ok("mobile " + name + " has no horizontal overflow", good, d)
            if name in ("home", "explore", "profile"):
                await p.screenshot(path=os.path.join(ROOT, "tests", "shot-" + name + "-mobile.png"), full_page=True)
        await p.set_viewport_size({"width": 1280, "height": 900})
        await p.goto(base + "#/explore")
        await p.screenshot(path=os.path.join(ROOT, "tests", "shot-explore-desktop.png"), full_page=True)
        await p.goto(base + "#/")
        await p.screenshot(path=os.path.join(ROOT, "tests", "shot-home-desktop.png"), full_page=True)
        all_text = ""
        for route in ["#/", "#/explore", "#/mint", "#/faucet", "#/profile", "#/how", "#/activity"]:
            await p.goto(base + route); all_text += (await p.locator("body").inner_text()).lower()
        ok("no Demo account on any page", "demo" not in all_text)
        ok("no page errors", errors == [], errors)
        await b.close()
    srv.shutdown()
    print("browser tests passed:", passed)

asyncio.run(main())

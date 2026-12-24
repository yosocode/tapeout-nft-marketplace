import asyncio, os, sys
from playwright.async_api import async_playwright
LIVE = "https://yosocode.github.io/tapeout-nft-marketplace/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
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
passed = 0
def ok(name, cond, detail=""):
    global passed
    if not cond:
        print("FAIL -", name, detail); sys.exit(1)
    passed += 1; print("ok -", name)

async def main():
    errors = []
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path="/usr/bin/google-chrome")
        ctx = await b.new_context(viewport={"width": 1280, "height": 900})
        await ctx.add_init_script(MOCK)
        p = await ctx.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        resp = await p.goto(LIVE)
        ok("live site loads", resp.status == 200, resp.status)
        await p.screenshot(path=os.path.join(ROOT, "tests", "live-home-desktop.png"), full_page=True)
        body = (await p.locator("body").inner_text()).lower()
        ok("live home: concept, main account only, no demo", "unofficial concept" in body and "main account only" in body and "demo" not in body)
        await p.click('[data-testid="hero-connect"]')
        await p.wait_for_selector('[data-testid="header-address"]')
        await p.goto(LIVE + "#/faucet")
        await p.click('[data-testid="claim-btn"]')
        ok("live faucet claim", (await p.locator('[data-testid="faucet-balance"]').inner_text()) == "500")
        await p.screenshot(path=os.path.join(ROOT, "tests", "live-faucet-desktop.png"), full_page=True)
        await p.goto(LIVE + "#/mint")
        await p.click('[data-testid="mint-btn"]')
        await p.wait_for_selector('[data-testid="mint-result"]')
        ok("live mint", (await p.locator('[data-testid="header-faucet"]').inner_text()).startswith("475"))
        nid = await p.evaluate("JSON.parse(localStorage.getItem('tnm.market.v1')).nfts.find(x => x.listed && x.price < 300).id")
        await p.goto(LIVE + "#/nft/" + nid)
        await p.click('[data-testid="buy-btn"]')
        ok("live buy", (await p.locator('[data-testid="nft-owner"]').inner_text()) == "You")
        await p.screenshot(path=os.path.join(ROOT, "tests", "live-nft-desktop.png"), full_page=True)
        await p.fill("#listPrice", "150")
        await p.click('[data-testid="list-btn"]')
        ok("live list for sale", "150" in await p.locator('[data-testid="nft-price"]').inner_text())
        await p.goto(LIVE + "#/profile")
        await p.screenshot(path=os.path.join(ROOT, "tests", "live-profile-desktop.png"), full_page=True)
        calls = await p.evaluate("window.__calls")
        ok("live wallet calls read-only", all(c in ("eth_requestAccounts", "eth_accounts", "eth_chainId", "eth_call") for c in calls), calls)

        # real read-only balance path for a wallet on another network is not needed; check mobile
        m = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        await m.add_init_script(MOCK)
        mp = await m.new_page()
        mp.on("pageerror", lambda e: errors.append(str(e)))
        for route, name in [("", "home"), ("#/explore", "explore"), ("#/nft/" + nid, "nft"), ("#/faucet", "faucet"), ("#/mint", "mint"), ("#/profile", "profile"), ("#/activity", "activity"), ("#/collections", "collections")]:
            await mp.goto(LIVE + route); await mp.wait_for_timeout(400)
            sw, iw = await mp.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
            ok("live mobile " + name + " no horizontal overflow", sw <= iw + 1, (sw, iw))
            if name in ("home", "explore", "faucet"):
                await mp.screenshot(path=os.path.join(ROOT, "tests", "live-" + name + "-mobile.png"), full_page=True)
        ok("no page errors on live site", errors == [], errors)
        await b.close()
    print("live tests passed:", passed)
asyncio.run(main())

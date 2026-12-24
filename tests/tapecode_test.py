import asyncio, threading, http.server, functools, os, sys
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIVE = sys.argv[1] if len(sys.argv) > 1 else None
PREFIX = "live-" if LIVE else "shot-"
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
      if (method === "eth_requestAccounts") { sessionStorage.__auth = "1"; return ["0x9fea8af01993ad80d1b1becc68c3eb51c58df9ba"]; }
      if (method === "eth_accounts") return sessionStorage.__auth ? ["0x9fea8af01993ad80d1b1becc68c3eb51c58df9ba"] : [];
      if (method === "eth_chainId") return "0x38";
      if (method === "eth_call") return "0x" + (12345678900n).toString(16);
      throw new Error("unexpected " + method);
    }, on: () => {} };
"""
async def overflow(p):
    sw, iw = await p.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    return sw <= iw + 1, (sw, iw)
async def main():
    srv = None
    if LIVE: base = LIVE
    else:
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=ROOT))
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
        await p.wait_for_selector('[data-testid="tc-feature"] img', timeout=60000)
        ok("home features the real TapeCode-Test1 collection", await p.locator('[data-testid="tc-feature"]').is_visible())
        await p.wait_for_timeout(2500)
        await p.screenshot(path=os.path.join(ROOT, "tests", PREFIX + "redesign-home-desktop.png"), full_page=True)
        await p.goto(base + "#/collections")
        ok("collections page lists TapeCode-Test1", await p.locator('[data-testid="tc-col-card"]').count() == 1)
        await p.goto(base + "#/collection/tapecode-test1")
        await p.wait_for_selector('[data-testid="tc-card"] img', timeout=60000)
        await p.wait_for_function("[...document.querySelectorAll('[data-testid=tc-card] [data-testid=tc-card-owner]')].every(e => e.textContent !== '…')", timeout=60000)
        await p.wait_for_timeout(3000)
        n = await p.locator('[data-testid="tc-card"]').count()
        owners = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-card-owner]')].map(e => e.textContent)")
        imgs = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-card] img')].filter(i => i.complete && i.naturalWidth > 0).length")
        ok("TapeCode-Test1 collection shows 24 real tokens per page", n == 24, n)
        ok("cards show real owners read from X Layer", all(o.startswith("0x") or o.startswith("Burned") for o in owners), owners[:5])
        ok("cards show real metadata images", imgs >= 20, imgs)
        txt = await p.locator("#app").inner_text()
        ok("collection says OKB trading not live and OKX listings cannot be bought through our contract", "not live yet" in txt and "cannot be bought through our contract" in txt)
        ok("burned tokens hidden by default (7,000 items)", "7,000 items" in txt, txt[:100])
        await p.screenshot(path=os.path.join(ROOT, "tests", PREFIX + "tapecode-collection-desktop.png"), full_page=False)
        await p.fill('[data-testid="tc-search"]', "1147")
        await p.wait_for_timeout(300)
        first = await p.locator('[data-testid="tc-card"]').first.get_attribute("data-id")
        ok("search by token number works", first == "1147", first)
        await p.fill('[data-testid="tc-search"]', "")
        await p.click('[data-action="tc-page"][data-dir="1"]')
        await p.wait_for_timeout(300)
        ok("pagination works", "Page 2 of" in await p.locator('[data-testid="tc-page"]').inner_text())
        await p.click('[data-testid="header-connect"]')
        await p.wait_for_selector('[data-testid="header-address"]')
        await p.click('[data-testid="tc-mine"]')
        await p.wait_for_timeout(5000)
        mine = await p.locator('[data-testid="tc-card"]').count()
        labels = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-card-owner]')].map(e => e.textContent)")
        ok("'Owned by me' lists this wallet's real TapeCode-Test1 NFTs", mine > 0 and all(x == "You" for x in labels), (mine, labels[:5]))
        okb = await p.locator('[data-testid="tc-okb"]').inner_text()
        ok("wallet's real OKB balance on X Layer is read", okb not in ("…", "unavailable"), okb)
        await p.screenshot(path=os.path.join(ROOT, "tests", PREFIX + "tapecode-mine-desktop.png"))
        await p.goto(base + "#/tapecode/1147")
        await p.wait_for_function("/live from X Layer/.test(document.querySelector('[data-testid=tc-owner]')?.parentElement?.innerText || '')", timeout=60000)
        await p.wait_for_selector('[data-testid="tc-traits"] .trait', timeout=60000)
        await p.wait_for_timeout(1500)
        it = await p.locator("#app").inner_text()
        ok("item page shows real name, live owner and traits", "TapeCode-Test1 #1147" in it and await p.locator('[data-testid="tc-traits"] .trait').count() >= 10)
        dis = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-buy-btn],[data-testid=tc-offer-btn]')].map(b => b.disabled)")
        ok("OKB Buy and Offer buttons are disabled (contract not deployed)", dis == [True, True], dis)
        await p.screenshot(path=os.path.join(ROOT, "tests", PREFIX + "tapecode-item-desktop.png"))
        calls = await p.evaluate("window.__calls")
        ok("wallet never received a transaction or signature request", all(c in ("eth_requestAccounts", "eth_accounts", "eth_chainId", "eth_call") for c in calls), calls)
        m = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        mp = await m.new_page()
        mp.on("pageerror", lambda e: errors.append(str(e)))
        for route, name in [("", "redesign-home"), ("#/collection/tapecode-test1", "tapecode-collection"), ("#/tapecode/1147", "tapecode-item"), ("#/collections", "collections")]:
            await mp.goto(base + route)
            await mp.wait_for_timeout(7000 if "tapecode" in route else 3000)
            good, d = await overflow(mp)
            ok("mobile " + name + " has no horizontal overflow", good, d)
            await mp.screenshot(path=os.path.join(ROOT, "tests", PREFIX + name + "-mobile.png"))
        ok("no page errors", errors == [], errors)
        await b.close()
    if srv: srv.shutdown()
    print("tapecode tests passed:", passed)
asyncio.run(main())

import asyncio, os, sys, json, hashlib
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
async def overflow(p):
    sw, iw = await p.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    return sw <= iw + 1, (sw, iw)
async def main():
    errors = []
    tiers = json.load(open(os.path.join(ROOT, "data", "tapecode-tiers.json")))
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path="/usr/bin/google-chrome")
        ctx = await b.new_context(viewport={"width": 1280, "height": 900})
        p = await ctx.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        await p.goto(BASE + "#/collection/tapecode-test1")
        await p.wait_for_selector('[data-testid="tc-tier-bar"]', timeout=60000)
        await p.wait_for_selector('[data-testid="tc-card"]', timeout=60000)
        await p.wait_for_timeout(5000)
        labels = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-tier-filter]')].map(e => e.textContent.trim())")
        ok("tier filter shows the 5 real tier names from metadata", [l.split()[0] for l in labels] == [x["name"] for x in tiers["tiers"]], labels)
        pfp = await p.evaluate("(() => { const i = document.querySelector('.col-ava img[data-testid=tc-pfp]'); return i ? [i.getAttribute('src'), i.complete && i.naturalWidth > 0] : null; })()")
        ok("collection PFP is Ryan's X avatar", pfp and pfp[0] == "assets/ryan-x-pfp.jpg" and pfp[1], pfp)
        # card tiers match data
        cards = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-card]')].map(c => [Number(c.dataset.id), (c.querySelector('[data-testid=tc-tier]')||{}).textContent || null])")
        mism = [c for c in cards if c[1] != ([x["name"] for x in tiers["tiers"] if x["code"] == tiers["codes"][c[0]-1]] or [None])[0]]
        ok("card tier badges match tier data", len(cards) == 24 and not mism, mism[:3])
        okxbuy = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-card-okx-buy]')].map(a => [a.closest('[data-testid=tc-card]').dataset.id, a.href, a.target])")
        ok("cards listed on OKX show a Buy on OKX link to the OKX item page", all(h == "https://web3.okx.com/nft/asset/xlayer/0x0e91460d6823c711643e650a9a4c0cc21de41614/" + i and tg == "_blank" for i, h, tg in okxbuy), okxbuy[:3])
        print("   cards with OKX buy link on page 1:", len(okxbuy))
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "tiers-collection-desktop.png"))
        await p.fill('[data-testid="tc-search"]', "46"); await p.wait_for_timeout(4000)
        b46 = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-card-okx-buy]')].map(a => [a.closest('[data-testid=tc-card]').dataset.id, a.href, a.target])")
        ok("card of OKX-listed #46 shows Buy on OKX linking to its OKX item page", any(i == "46" and h == "https://web3.okx.com/nft/asset/xlayer/0x0e91460d6823c711643e650a9a4c0cc21de41614/46" and tg == "_blank" for i, h, tg in b46), b46)
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "tiers-card-okx-buy-desktop.png"))
        await p.fill('[data-testid="tc-search"]', ""); await p.wait_for_timeout(3000)
        await p.click('[data-testid="tc-tier-filter"][data-tier="4"]')
        await p.wait_for_timeout(4000)
        cnt = await p.locator('[data-testid="tc-count"]').inner_text()
        tl = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-card] [data-testid=tc-tier]')].map(e => e.textContent)")
        ok("tier filter 传奇 shows only that tier (288)", cnt.startswith("288") and tl and all(x == "传奇" for x in tl), (cnt, tl[:5]))
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "tiers-filter-desktop.png"))
        await p.click('[data-testid="tc-tier-filter"][data-tier="4"]')
        await p.goto(BASE + "#/tapecode/1"); await p.reload()
        await p.wait_for_selector('[data-testid="tc-item"] img', timeout=60000)
        await p.wait_for_timeout(5000)
        it1 = await p.evaluate("[...document.querySelectorAll('[data-testid=tc-item] .detail-art img')].map(i => i.getAttribute('src'))")
        ok("item #1 still shows its own NFT image, not the collection PFP", it1 and all("ryan-x-pfp" not in (x or "") for x in it1), it1)

        await p.wait_for_selector('[data-testid="tc-name"] [data-testid="tc-tier"]', timeout=60000)
        ok("item #1 shows its tier 普通", (await p.locator('[data-testid="tc-name"] [data-testid="tc-tier"]').inner_text()) == "普通")
        await p.goto(BASE + "#/tapecode/2"); await p.reload()
        await p.wait_for_selector('[data-testid="tc-name"] [data-testid="tc-tier"]', timeout=60000)
        ok("item #2 shows its tier 史诗", (await p.locator('[data-testid="tc-name"] [data-testid="tc-tier"]').inner_text()) == "史诗")
        await p.goto(BASE + "#/tapecode/1147"); await p.reload()
        await p.wait_for_selector('[data-testid="tc-okx-link"]', timeout=60000)
        href = await p.locator('[data-testid="tc-okx-link"]').get_attribute("href")
        ok("item page OKX listing Buy goes to OKX", href == "https://web3.okx.com/nft/asset/xlayer/0x0e91460d6823c711643e650a9a4c0cc21de41614/1147", href)
        try:
            await p.wait_for_function("(() => { const e = document.querySelector('[data-testid=tc-trade]'); return e && !/Reading listings/.test(e.innerText); })()", timeout=60000)
        except Exception:
            pass
        ok("our own marketplace trade panel stays on our site for item #1147", await p.locator('[data-testid="tc-trade"]').count() == 1 and "Connect wallet to trade" in await p.locator('[data-testid="tc-trade"]').inner_text())
        await p.goto(BASE + "#/okx-listings")
        await p.wait_for_selector('[data-testid="okx-row"]', timeout=30000)
        await p.wait_for_selector('[data-testid="okx-tier"]', timeout=30000)
        links = await p.evaluate("[...document.querySelectorAll('[data-testid=okx-buy-link]')].map(a => [a.closest('tr').dataset.id, a.href, a.textContent])")
        ok("OKX listings page: every Buy on OKX opens the OKX item page", len(links) == 48 and all(h == "https://web3.okx.com/nft/asset/xlayer/0x0e91460d6823c711643e650a9a4c0cc21de41614/" + i for i, h, _ in links), links[:2])
        ok("OKX listings rows show tiers", await p.locator('[data-testid="okx-tier"]').count() > 0)
        await p.screenshot(path=os.path.join(ROOT, "tests", PRE + "tiers-okx-desktop.png"))
        # clicking Buy on OKX opens OKX in new tab
        async with ctx.expect_page(timeout=30000) as np:
            await p.locator('[data-testid="okx-buy-link"]').first.click()
        newp = await np.value
        await newp.wait_for_load_state("domcontentloaded", timeout=30000)
        ok("clicking Buy on OKX opens OKX", "okx.com/nft/asset/xlayer/" in newp.url, newp.url)
        await newp.close()
        await p.goto(BASE)
        await p.wait_for_selector('[data-testid="tc-feature"]', timeout=30000)
        home_pfp = await p.evaluate("(() => { const i = document.querySelector('[data-testid=tc-feature] img[data-testid=tc-pfp]'); return i ? i.getAttribute('src') : null; })()")
        ok("home featured TapeCode-Test1 shows Ryan's X avatar", home_pfp == "assets/ryan-x-pfp.jpg", home_pfp)
        m = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        mp = await m.new_page()
        mp.on("pageerror", lambda e: errors.append(str(e)))
        for route, name in [("#/collection/tapecode-test1", "tiers-collection"), ("#/tapecode/1", "tiers-item1"), ("#/okx-listings", "tiers-okx")]:
            await mp.goto(BASE + route); await mp.wait_for_timeout(7000)
            good, d = await overflow(mp)
            ok("mobile " + name + " no horizontal overflow", good, d)
            await mp.screenshot(path=os.path.join(ROOT, "tests", PRE + name + "-mobile.png"))
        ok("no page errors", errors == [], errors)
        await b.close()
    print("tier/pfp tests passed:", passed)
asyncio.run(main())

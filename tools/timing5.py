#!/usr/bin/env python3
"""Round-5 quick check: load-to-2nd-frame time (software WebGL), external requests, leaf-card stats, draw calls at a few views."""
import asyncio, json, os, sys, time
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS=["--allow-file-access-from-files","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--enable-webgl","--disable-gpu-sandbox"]
async def main():
    from playwright.async_api import async_playwright
    url = "file://" + os.path.join(ROOT, sys.argv[1] if len(sys.argv) > 1 else "onyang-drive-3d.html")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        times = []
        for _ in range(3):
            ctx = await b.new_context(viewport={"width":1280,"height":720})
            pg = await ctx.new_page()
            t0 = time.time()
            await pg.goto(url, wait_until="commit")
            try:
                await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=20000)
                times.append(round(time.time() - t0, 2))
            except Exception:
                times.append(99.0)
            await ctx.close()
        ctx = await b.new_context(viewport={"width":1280,"height":720})
        pg = await ctx.new_page()
        reqs, errs = [], []
        pg.on("request", lambda r: reqs.append(r.url))
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        pg.on("console", lambda m: errs.append(m.text[:200]) if m.type == "error" else None)
        await pg.goto(url); await pg.wait_for_timeout(3500)
        info = await pg.evaluate("JSON.stringify({trees:OD.W3.stats.trees, leafCards:OD.W3.stats.leafCards, leafPairs:OD.W3.stats.leafPairs, calls:OD.stats()})")
        await pg.evaluate("OD.startGame('free'); OD.setView(2); OD.placeCar(641.7,-314.4,1.84); (function(){for(var kk=0;kk<8;kk++)OD.step(1/60);})();")
        await pg.wait_for_timeout(1200)
        c2 = await pg.evaluate("JSON.stringify(OD.stats())")
        await pg.evaluate("OD.setView(1); OD.placeCar(668,-352,-2.35); (function(){for(var kk=0;kk<8;kk++)OD.step(1/60);})();")
        await pg.wait_for_timeout(1200)
        g2 = await pg.evaluate("JSON.stringify(OD.stats())")
        print("load s (3 runs):", times)
        print("requests:", len(reqs), [r for r in reqs if not r.startswith("file://")][:5])
        print("info:", info); print("cockpit:", c2); print("station chase:", g2)
        print("errors:", len(errs), errs[:3])
        await b.close()
asyncio.run(main())

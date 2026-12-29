#!/usr/bin/env python3
"""Quick Round 10 probe: load, errors, r10Info, counts, stats, first screenshots."""
import asyncio, json, os, sys, time

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


async def main():
    from playwright.async_api import async_playwright
    fname = sys.argv[1] if len(sys.argv) > 1 else "onyang-drive-3d.html"
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:500]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.text[:300]) if m.type == "error" else None)
        t0 = time.time()
        await pg.goto("file://" + os.path.join(ROOT, fname))
        try:
            await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        except Exception as ex:
            print('WAIT FAILED', str(ex)[:200], 'errs:', errs[:10])
            await b.close(); return
        print('load %.2fs' % (time.time() - t0), 'errs', errs[:10])
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        out = await pg.evaluate("JSON.stringify({r10: OD.r10Info(), stats: OD.stats(), counts: OD.counts()})")
        d = json.loads(out)
        print('r10Info', json.dumps(d['r10'], ensure_ascii=False))
        print('stats', d['stats'])
        print('counts', json.dumps(d['counts'], ensure_ascii=False))
        # errors after some time
        await pg.wait_for_timeout(1500)
        print('late errs', errs[:10])
        await pg.screenshot(path=os.path.join(ROOT, 'shots', 'r10_probe_start.png'))
        await b.close()

asyncio.run(main())

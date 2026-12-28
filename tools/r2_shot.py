#!/usr/bin/env python3
"""Quick real-browser screenshot at a chosen car position (daytime free drive by default).
usage: r2_shot.py OUT.png [WxH] [JS] [touch] [night]"""
import asyncio, os, sys, json
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

async def main():
    from playwright.async_api import async_playwright
    out = sys.argv[1]
    if not out.startswith("/"): out = os.path.join(ROOT, out)
    w, h = [int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else "1280x720").split("x")]
    js = sys.argv[3] if len(sys.argv) > 3 else ""
    touch = len(sys.argv) > 4 and sys.argv[4] == "touch"
    night = len(sys.argv) > 5 and sys.argv[5] == "night"
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=["--allow-file-access-from-files"])
        ctx = await b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, device_scale_factor=1)
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + os.path.join(ROOT, "onyang-drive.html")); await pg.wait_for_timeout(600)
        await pg.evaluate("OD.startGame('free')")
        if night: await pg.evaluate("OD.S.night = true")
        if js:
            r = await pg.evaluate("(()=>{ %s })()" % js)
            if r is not None: print("eval:", json.dumps(r, ensure_ascii=False)[:300])
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=out)
        print("saved", out, "errs:", errs, "ops:", await pg.evaluate("OD.G.ops.length"))
        await b.close()
asyncio.run(main())

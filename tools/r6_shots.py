#!/usr/bin/env python3
"""Round-6 before/after screenshot pairs at six fixed viewpoints (1280x720) and phone 390x844 error check.

Usage: python3 tools/r6_shots.py --file onyang-drive-v5.html --tag before
       python3 tools/r6_shots.py --file onyang-drive.html    --tag after
"""
import asyncio, os, json, sys, argparse

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SH = os.path.join(ROOT, "shots") + "/"

# (x, y, heading, view, night, name)
# a start hood day, b 온천대로 shops cockpit day, c residential chase day, d night cockpit,
# e junction approach hood day (road-name signs / signals / crosswalk), f station forecourt toward station chase day
POINTS = [
    ("a", 641.7, -314.4, 1.84, 0, False),
    ("b", 682.3, -322.9, 1.84, 2, False),
    ("c", 741.0, 7.0, 1.48, 1, False),
    ("d", 641.7, -314.4, 1.84, 2, True),
    ("e", 627.7, -310.5, 1.84, 0, False),
    ("f", 668.0, -352.0, -2.35, 1, False),
]

async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive.html")
    ap.add_argument("--tag", default="after")
    ap.add_argument("--phone", action="store_true")
    a = ap.parse_args()
    url = "file://" + os.path.join(ROOT, a.file)
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=["--allow-file-access-from-files"])
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)[:160]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pg.goto(url); await pg.wait_for_timeout(800)
        await pg.evaluate("localStorage.clear()"); await pg.reload(); await pg.wait_for_timeout(800)
        out = {}
        for (tag, x, y, hd, view, night) in POINTS:
            await pg.evaluate("OD.startGame('free'); OD.resetPedestrians && OD.resetPedestrians(); OD.S.night=%s; OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0; for(var i=0;i<20;i++) OD.step(1/60); OD.render();" % ("true" if night else "false", view, x, y, hd))
            await pg.wait_for_timeout(320)
            path = SH + "r6_%s_%s.png" % (a.tag, tag)
            await pg.screenshot(path=path)
            out[tag] = await pg.evaluate("OD.G.ops.length")
            print("  %s %s ops=%d -> %s" % (a.tag, tag, out[tag], path))
        print("desktop errors:", errs[:3], "count", len(errs))
        await ctx.close()
        if a.phone:
            ctxp = await b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
            pgp = await ctxp.new_page(); perrs = []
            pgp.on("pageerror", lambda e: perrs.append("PAGEERR " + str(e)[:160]))
            pgp.on("console", lambda m: perrs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
            await pgp.goto(url); await pgp.wait_for_timeout(800)
            await pgp.evaluate("localStorage.clear()"); await pgp.reload(); await pgp.wait_for_timeout(800)
            await pgp.tap("#btn-free"); await pgp.wait_for_timeout(300)
            await pgp.evaluate("OD.S.night=false; OD.setView(0); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.render();")
            await pgp.wait_for_timeout(350)
            await pgp.screenshot(path=SH + "r6_%s_phone.png" % a.tag)
            pop = await pgp.evaluate("OD.G.ops.length")
            print("  phone ops=%d errors=%d" % (pop, len(perrs)), perrs[:2])
            await ctxp.close()
        await b.close()
    sys.exit(1 if errs else 0)

asyncio.run(main())

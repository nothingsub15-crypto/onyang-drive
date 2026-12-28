#!/usr/bin/env python3
"""Headless Chrome screenshot set for the 3D build (software WebGL via SwiftShader).
Usage: python3 tools/shots3d.py --file ../onyang-drive-3d.html --tag v1 [--only a,b] [--phone]
"""
import argparse, asyncio, json, os, sys

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SH = os.path.join(ROOT, "shots") + "/"

# name, x, y, heading, view, phase (0 day, 1 dusk, 2 night), extra pre JS
GAME_ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]

POINTS = [
    ("a", 641.7, -314.4, 1.84, 1, 0),                                # start chase day
    ("b", 641.7, -314.4, 1.84, 0, 0),                                # start hood day
    ("c", 641.7, -314.4, 1.84, 2, 0),                                # start cockpit day
    ("d", 627.7, -310.5, 1.84, 0, 0),                                # junction approach hood day
    ("e", 741.0, 7.0, 1.48, 1, 0),                                   # residential alley chase day
    ("f", 641.7, -314.4, 1.84, 2, 2),                                # night cockpit
    ("g", 668.0, -352.0, -2.35, 1, 0),                               # station forecourt chase
    ("h", 641.7, -314.4, -1.955, 1, 0),                              # sun / light shafts chase toward sun
    ("i", 641.7, -314.4, 1.84, 1, 2),                                # night chase (headlight cones)
    ("j", 682.3, -322.9, 1.84, 2, 0),                                # 온천대로 shops cockpit
    ("k", 641.7, -314.4, 1.84, 2, 2),                                # night cockpit (same as f)
    ("l", 641.7, -314.4, 1.84, 2, 1),                                # dusk cockpit
    ("m", 641.7, -314.4, 1.84, 1, 1),                                # dusk chase
    ("n", 641.7, -314.4, -1.955, 1, 1),                              # dusk toward the low sun
    ("o", 682.3, -322.9, 1.84, 0, 0),                                # 온천대로 shops hood day
    ("p", 640.0, -300.0, -1.955, 2, 2),                              # night cockpit looking toward signs
]


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--tag", default="v1")
    ap.add_argument("--only", default="")
    ap.add_argument("--phone", action="store_true")
    ap.add_argument("--settle", type=int, default=1100)
    a = ap.parse_args()
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=GAME_ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)[:220]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.type + ": " + m.text[:220]) if m.type == "error" else None)
        await pg.goto(url)
        await pg.wait_for_timeout(3500)
        await pg.evaluate("localStorage.clear()")
        only = set(x for x in a.only.split(",") if x)
        for (tag, x, y, hd, view, phase) in POINTS:
            if only and tag not in only:
                continue
            await pg.evaluate(
                "OD.startGame('free'); OD.resetPedestrians && OD.resetPedestrians(); OD.shoveTraffic(%r,%r,26); OD.setTimePhase(%d); OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0; for(var _k=0;_k<10;_k++) OD.step(1/60);" % (x, y, phase, view, x, y, hd))
            await pg.wait_for_timeout(a.settle)
            path = SH + "%s_%s.png" % (a.tag, tag)
            await pg.screenshot(path=path)
            st = await pg.evaluate("JSON.stringify(OD.stats())")
            print("  %s_%s -> %s %s" % (a.tag, tag, path, st))
        print("desktop errors:", len(errs), errs[:4])
        await ctx.close()
        if a.phone:
            for (tag, x, y, hd, view, phase, w, h) in [("portrait_hood", 641.7, -314.4, 1.84, 0, 0, 390, 844), ("portrait_cockpit", 641.7, -314.4, 1.84, 2, 0, 390, 844), ("land_cockpit", 641.7, -314.4, 1.84, 2, 0, 844, 390), ("land_hood", 641.7, -314.4, 1.84, 0, 0, 844, 390)]:
                ctxp = await b.new_context(viewport={"width": w, "height": h}, has_touch=True, is_mobile=True, device_scale_factor=1)
                pgp = await ctxp.new_page()
                perrs = []
                pgp.on("pageerror", lambda e: perrs.append("PAGEERR " + str(e)[:200]))
                pgp.on("console", lambda m: perrs.append("CONSOLE " + m.text[:200]) if m.type == "error" else None)
                await pgp.goto(url)
                await pgp.wait_for_timeout(3500)
                await pgp.evaluate("OD.startGame('free'); OD.setTimePhase(%d); OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % (phase, view, x, y, hd))
                await pgp.wait_for_timeout(a.settle)
                path = SH + "%s_%s.png" % (a.tag, tag)
                await pgp.screenshot(path=path)
                info = await pgp.evaluate("JSON.stringify({narrow:OD.DOM3.narrow, touchBtns:OD.S.touchBtns.length, stats:OD.stats()})")
                print("  %s -> %s %s errors=%d" % (tag, path, info, len(perrs)), perrs[:2])
                await ctxp.close()
        await b.close()
    sys.exit(1 if errs else 0)

asyncio.run(main())

#!/usr/bin/env python3
"""Extra real-browser screenshots at chosen Onyang spots (single-file build)."""
import argparse, asyncio, os, sys

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'shots')

SCENES = [
    # name, x, y, heading, key ms, extra js before, size
    ('real_extra_residential.png', 397, -612, 1.82, 1100, "", (1280, 720)),
    ('real_extra_bridge.png', 344, 272.5, 1.63, 600, "", (1280, 720)),
    ('real_extra_main.png', 500, -274, 1.84, 1400, "", (1280, 720)),
    ('real_extra_night_chase.png', 500, -274, 1.84, 1200, "OD.setView(1); OD.toggleNight();", (1280, 720)),
    ('real_extra_filloff.png', 397, -612, 1.82, 1100, "OD.toggleFill();", (1280, 720)),
    ('real_extra_mission_hud.png', 641.7, -314.4, 1.84, 1500, "", (1280, 720)),
]


async def main(file_path):
    from playwright.async_api import async_playwright
    url = "file://" + os.path.abspath(file_path)
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=["--allow-file-access-from-files"])
        for (name, x, y, a, ms, extra, size) in SCENES:
            ctx = await b.new_context(viewport={"width": size[0], "height": size[1]}, device_scale_factor=1)
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e, n=name: errs.append(n + ": " + str(e)))
            pg.on("console", lambda m, n=name: errs.append(n + " console: " + m.text) if m.type == "error" else None)
            await pg.goto(url)
            await pg.wait_for_timeout(500)
            if 'mission' in name:
                await pg.click("#btn-mission")
                await pg.wait_for_timeout(150)
            else:
                await pg.evaluate("OD.startGame('free');")
            await pg.evaluate(extra if extra else "0")
            await pg.evaluate("OD.placeCar(%r, %r, %r);" % (x, y, a))
            await pg.keyboard.down("ArrowUp")
            await pg.wait_for_timeout(ms)
            await pg.screenshot(path=os.path.join(OUT, name))
            await pg.keyboard.up("ArrowUp")
            st = await pg.evaluate("[OD.S.car.x.toFixed(1), OD.S.car.y.toFixed(1), (Math.abs(OD.S.car.v)*3.6).toFixed(0), OD.S.car.road]")
            print('%-32s car=%s' % (name, st))
            await ctx.close()
        await b.close()
    print('errors:', errs)
    return 1 if errs else 0


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=os.path.join(ROOT, "onyang-drive.html"))
    a = ap.parse_args()
    sys.exit(asyncio.run(main(a.file)))

#!/usr/bin/env python3
"""Round-4 detail shots: load the single HTML, place the car (or free camera) and screenshot.
Usage: python3 tools/shot4.py --spec "name,x,y,heading,view,phase,extra;[...]" [--file onyang-drive-3d.html] [--size 1280x720] [--tag r4]"""
import argparse, asyncio, json, os, sys
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS=["--allow-file-access-from-files","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--enable-webgl","--disable-gpu-sandbox"]
async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--spec", required=True)
    ap.add_argument("--tag", default="r4")
    ap.add_argument("--size", default="1280x720")
    ap.add_argument("--settle", type=int, default=1100)
    a = ap.parse_args()
    w, h = [int(x) for x in a.size.split("x")]
    from playwright.async_api import async_playwright
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": w, "height": h})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)[:300]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.text[:200]) if m.type == "error" else None)
        await pg.goto(url)
        await pg.wait_for_timeout(3500)
        await pg.evaluate("localStorage.clear()")
        for part in [x for x in a.spec.split("|") if x.strip()]:
            sub = part.split("~")
            f = sub[0].split(",")
            name, x, y, hd, view, phase = f[0], float(f[1]), float(f[2]), float(f[3]), int(f[4]), int(f[5])
            extra = sub[1] if len(sub) > 1 else ""
            js = ("OD.R3 && OD.RND; OD.RND.freeCam=null; OD.startGame('free'); OD.setTimePhase(%d); OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0; %s for(var _k=0;_k<8;_k++) OD.step(1/60);" % (phase, view, x, y, hd, extra))
            await pg.evaluate(js)
            await pg.wait_for_timeout(a.settle)
            path = os.path.join(ROOT, "shots", "%s_%s.png" % (a.tag, name))
            await pg.screenshot(path=path)
            st = await pg.evaluate("JSON.stringify(OD.stats())")
            print("  %s -> %s %s" % (name, path, st))
        print("errors:", len(errs), errs[:4])
        await b.close()
    sys.exit(1 if errs else 0)
asyncio.run(main())

#!/usr/bin/env python3
"""Round 8 SUV preview shots (iteration helper). Usage: python3 tools/r8_preview.py [--file onyang-drive-3d.html]"""
import argparse, asyncio, json, os, sys
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]

CAMS = [
    ("front34", 1, 0, [(-3.9, 1.35, -4.3), (0, 0.82, -0.1), 34]),
    ("rear34", 1, 0, [(3.6, 1.55, 4.4), (0, 0.80, 0.1), 34]),
    ("rear", 1, 0, [(0.0, 1.25, 5.4), (0, 0.82, 0.0), 40]),
    ("side", 1, 0, [(-5.6, 1.05, 0.0), (0, 0.80, 0.0), 32]),
    ("hood", 0, 0, None),
    ("chase", 1, 0, None),
]

async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--out", default="_r8prev")
    ap.add_argument("--only", default="")
    ap.add_argument("--dusk", action="store_true")
    a = ap.parse_args()
    from playwright.async_api import async_playwright
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)[:400]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.text[:300]) if m.type == "error" else None)
        await pg.goto(url)
        await pg.wait_for_timeout(4000)
        await pg.evaluate("localStorage.clear()")
        for name, view, phase, cam in CAMS:
            if a.only and name not in a.only.split(","):
                continue
            ph = 1 if a.dusk else phase
            js = "(function(){ OD.startGame('free'); OD.setTimePhase(%d); OD.setView(%d); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.car.steer=0; OD.S.camYaw=1.84; " % (ph, view)
            if cam:
                rel = cam[0]
                js += "var a=OD.S.car.a, cs=Math.cos(a), sn=Math.sin(a), cx=OD.S.car.x, cy=OD.S.car.y;"
                js += "function W(lx,ly,lz){return [cx+lx*cs-lz*sn, ly, -cy+lx*sn+lz*cs];}"
                js += "OD.RND.freeCam={p:W(%r,%r,%r), t:W(%r,%r,%r), fov:%r};" % (rel[0], rel[1], rel[2], cam[1][0], cam[1][1], cam[1][2], cam[2])
            else:
                js += "OD.RND.freeCam=null;"
            js += " for(var _k=0;_k<30;_k++) OD.step(1/60); })()"
            await pg.evaluate(js)
            await pg.wait_for_timeout(1200)
            path = os.path.join(ROOT, "shots", "%s_%s.png" % (a.out, name))
            await pg.screenshot(path=path)
            st = await pg.evaluate("JSON.stringify(OD.stats())")
            print("  %-8s -> %s %s" % (name, path, st))
        print("errors:", len(errs), errs[:5])
        await b.close()
    sys.exit(1 if errs else 0)

asyncio.run(main())

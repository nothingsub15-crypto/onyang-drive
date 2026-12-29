#!/usr/bin/env python3
"""Round 10 iteration helper: sedan/suv previews, street sign views, hill view.
Usage: python3 tools/r10_preview.py [--only name1,name2] [--car sedan|suv]"""
import argparse, asyncio, json, os, sys
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]


def carcam(lx, ly, lz, tx, ty, tz, fov):
    return ("(function(){ var a=OD.S.car.a, cs=Math.cos(a), sn=Math.sin(a), cx=OD.S.car.x, cy=OD.S.car.y;"
            " function W(x,y,z){return [cx+x*cs-z*sn, (OD.S.car.carY||0)+y, -cy+x*sn+z*cs];}"
            " OD.RND.freeCam={p:W(%r,%r,%r), t:W(%r,%r,%r), fov:%r}; })()" % (lx, ly, lz, tx, ty, tz, fov))


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--only", default="")
    ap.add_argument("--out", default="_r10prev")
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
        await pg.goto(url, timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize')); localStorage.clear();")

        async def shot(name, js, settle=900, view=1, phase=0, car='suv'):
            if a.only and name not in a.only.split(','):
                return
            await pg.evaluate("OD.RND.freeCam=null;")
            await pg.evaluate("(function(){ OD.setCar('%s', false); OD.startGame('free'); OD.setTimePhase(%d); OD.setView(%d); OD.RND.freeCam=null; })()" % (car, phase, view))
            await pg.evaluate("(function(){" + js + "})()")
            await pg.wait_for_timeout(settle)
            path = os.path.join(ROOT, "shots", "%s_%s.png" % (a.out, name))
            await pg.screenshot(path=path)
            st = await pg.evaluate("JSON.stringify(OD.stats())")
            print("  %-16s %s %s" % (name, st, path))

        # sedan previews at the start (flat ground)
        base = "OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.car.steer=0; OD.S.camYaw=1.84; for(var k=0;k<4;k++) OD.step(1/60);"
        await shot("sedan_front34", base + carcam(-3.9, 1.15, -4.2, 0, 0.70, -0.1, 34), car='sedan')
        await shot("sedan_rear34", base + carcam(3.6, 1.30, 4.4, 0, 0.68, 0.1, 34), car='sedan')
        await shot("sedan_side", base + carcam(-5.4, 0.95, 0.0, 0, 0.68, 0.0, 32), car='sedan')
        await shot("sedan_chase", base + "OD.setKey('ArrowUp', true); for(var i=0;i<70;i++) OD.step(1/60); OD.setKey('ArrowUp', false);", view=1, car='sedan')
        await shot("suv_chase", base + "OD.setKey('ArrowUp', true); for(var i=0;i<70;i++) OD.step(1/60); OD.setKey('ArrowUp', false);", view=1, car='suv')
        # candidate street views
        await shot("sig_onjung", "OD.placeCar(-8,-1410,0.169); OD.S.camYaw=0.169; OD.setKey('ArrowUp', true); for(var i=0;i<45;i++) OD.step(1/60); OD.setKey('ArrowUp', false);", view=1)
        await shot("sig_onjung_free", "OD.placeCar(-8,-1410,0.169); for(var k=0;k<3;k++) OD.step(1/60); OD.RND.freeCam={p:[-6, 4.2, 1385], t:[0, 3.0, 1290], fov:62};", view=1)
        await shot("sig_chungmu", "OD.placeCar(704.7,-320.5,0.275); OD.S.camYaw=0.275; OD.setKey('ArrowUp', true); for(var i=0;i<45;i++) OD.step(1/60); OD.setKey('ArrowUp', false);", view=1)
        await shot("sig_chungmu_free", "OD.placeCar(704.7,-320.5,0.275); for(var k=0;k<3;k++) OD.step(1/60); OD.RND.freeCam={p:[709, 5.0, 300], t:[726, 3.2, 205], fov:64};", view=1)
        await shot("sig_start", "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.setKey('ArrowUp', true); for(var i=0;i<60;i++) OD.step(1/60); OD.setKey('ArrowUp', false);", view=1)
        await shot("sig_start_free", "OD.placeCar(641.7,-314.4,1.84); for(var k=0;k<3;k++) OD.step(1/60); OD.RND.freeCam={p:[655, 4.6, 300], t:[590, 4.5, 385], fov:64};", view=1)
        # hill: 온주길43번길 climbing north
        await shot("hill_ongju", "OD.placeCar(2215,-2297,0.197); OD.S.camYaw=0.197; OD.setKey('ArrowUp', true); for(var i=0;i<80;i++) OD.step(1/60); OD.setKey('ArrowUp', false);", view=1)
        await shot("hill_ongju_side", "OD.placeCar(2215,-2297,0.197); OD.setKey('ArrowUp', true); for(var i=0;i<80;i++) OD.step(1/60); OD.setKey('ArrowUp', false);" + carcam(-6.5, 2.2, -3.5, 0, 0.9, 0.0, 42), view=1)
        # urban steep street 방축로54번길 climbing south, and 설화산길 near 금곡초
        hb = "OD.placeCar(-303.5,-247,3.105); OD.S.camYaw=3.105; OD.setKey('ArrowUp', true); for(var i=0;i<75;i++) OD.step(1/60); OD.setKey('ArrowUp', false);"
        await shot("hill_bangchuk", hb, view=1)
        await shot("hill_bangchuk_side", hb + "(function(){var c=OD.S.car; OD.RND.freeCam={p:[c.x+2.0, c.carY+2.0, -c.y+7.5], t:[c.x-0.1, c.carY+0.9, -c.y], fov:40};})()", view=1)
        hs_ = "OD.placeCar(2669,-3843,-0.04); OD.S.camYaw=-0.04; OD.setKey('ArrowUp', true); for(var i=0;i<75;i++) OD.step(1/60); OD.setKey('ArrowUp', false);"
        await shot("hill_seolhwa", hs_, view=1)
        print("errors:", len(errs), errs[:5])
        await b.close()


asyncio.run(main())

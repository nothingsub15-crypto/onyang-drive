#!/usr/bin/env python3
"""Round 14 quick preview — render one cockpit scenario to /workspace/tmp_r14/preview_<tag>.png.

Usage: python3 tools/r14_preview.py --tag day [--w 1280 --h 720] [--frames 4] [--js "extra js after setup"]
Scenario tags: day, dusk, night, rain, steer_l, steer_r, idle, nightidle, functions
"""
import argparse, asyncio, json, os, sys

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
OUT = "/workspace/tmp_r14"

BASE = "(function(){ OD.setCar('suv',false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41; OD.S.noticeT=0; OD.S.notice=''; "
SETUP = {
    "day": "OD.setTimePhase(0); OD.setRain(false); OD.setKey('ArrowUp',true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.setKey('KeyU',true); OD.setKey('KeyU',false);",
    "dusk": "OD.setTimePhase(1); OD.setRain(false); OD.setKey('ArrowUp',true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.setKey('KeyU',true); OD.setKey('KeyU',false);",
    "night": "OD.setTimePhase(2); OD.setRain(false); OD.setKey('ArrowUp',true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.setKey('KeyU',true); OD.setKey('KeyU',false);",
    "rain": "OD.setTimePhase(0); OD.setRain(true); OD.setKey('ArrowUp',true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.setKey('KeyU',true); OD.setKey('KeyU',false); OD.setKey('KeyQ',true); OD.setKey('KeyQ',false); OD.S.blinkT=-0.6; OD.S.wiperPhase=0.12;",
    "steer_l": "OD.setTimePhase(0); OD.setRain(false); OD.S.car.v=8; OD.setKey('ArrowUp',true); OD.setKey('ArrowLeft',true); for (var i=0;i<26;i++) OD.step(1/60);",
    "steer_r": "OD.setTimePhase(0); OD.setRain(false); OD.S.car.v=8; OD.setKey('ArrowUp',true); OD.setKey('ArrowRight',true); for (var i=0;i<26;i++) OD.step(1/60);",
    "idle": "OD.setTimePhase(0); OD.setRain(false);",
    "nightidle": "OD.setTimePhase(2); OD.setRain(false);",
    "functions": "OD.setTimePhase(2); OD.setRain(true); OD.setKey('ArrowUp',true); for (var i=0;i<200;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.setKey('KeyF',true); OD.setKey('KeyF',false); OD.setKey('KeyQ',true); OD.setKey('KeyQ',false); OD.setKey('KeyL',true); OD.setKey('KeyL',false);",
}


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="day")
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--w", type=int, default=1280)
    ap.add_argument("--h", type=int, default=720)
    ap.add_argument("--frames", type=int, default=3)
    ap.add_argument("--js", default="")
    ap.add_argument("--out", default="")
    a = ap.parse_args()
    setup = SETUP.get(a.tag, SETUP["day"])
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    os.makedirs(OUT, exist_ok=True)
    out = a.out or os.path.join(OUT, "preview_%s.png" % a.tag)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": a.w, "height": a.h})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:400]))
        def _c(m):
            if m.type == "error":
                errs.append("CONSOLE " + m.text[:400])
            elif m.type == "warning":
                print("warn:", m.text[:200])
        pg.on("console", _c)
        await pg.goto(url, timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg.evaluate("['onyang3d_odo','onyang3d_trip','onyang3d_fuel','onyang3d_rain','onyang3d_car','onyang_view','onyang_night','onyang3d_dusk'].forEach(function(k){ localStorage.removeItem(k); });")
        await pg.evaluate(BASE + setup + " })()")
        if a.js:
            await pg.evaluate(a.js)
        f0 = await pg.evaluate("OD.RND.frameNo")
        for _ in range(120):
            await pg.wait_for_timeout(200)
            if await pg.evaluate("OD.RND.frameNo") >= f0 + a.frames:
                break
        await pg.evaluate("OD.S.noticeT = 0; OD.S.notice = '';")
        await pg.screenshot(path=out)
        info = await pg.evaluate("JSON.stringify({st: OD.state(), stats: OD.stats(), cp: (OD.r14Info ? OD.r14Info() : null)})")
        print("shot:", out)
        print("info:", info[:3500])
        if errs:
            print("ERRORS:")
            for e in errs[:8]:
                print("  ", e)
        else:
            print("errors: 0")
        await b.close()

asyncio.run(main())

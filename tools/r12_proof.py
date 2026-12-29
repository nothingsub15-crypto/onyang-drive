#!/usr/bin/env python3
"""Round 12 proof shots 4-6 — each on a brand-new page (fresh WebGL context), with a non-blank frame check + retry.

  4. shots/r12_station_dusk.png         — elevated 온양온천역 (3 signs + viaduct) at dusk (N)
  5. shots/r12_tunnel_or_roundabout.png — 회전교차로 mid-lap chase view (5.5 s into a pure-pursuit lap)
  6. shots/r12_geumgok_sedan.png        — 금곡초등학교 gate arch + 어린이보호구역 decal with the sedan (V)

The headless SwiftShader drop of the WebGL context on long sessions darkens / blanks frames in a long-running page, so the
proof images are taken on fresh pages and every saved frame is verified (mean luminance inside the expected range).

Usage: python3 tools/r12_proof.py [--file onyang-drive-3d.html]
"""
import argparse, asyncio, json, os, sys

from PIL import Image
import numpy as np

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
SHOTS = os.path.join(ROOT, "shots")

results = []
def check(cond, msg):
    results.append((bool(cond), msg))
    print(("  ok   " if cond else "  FAIL ") + msg)

# pure-pursuit ring lapper (same code the QA tour uses)
HELPERS = r"""(function(){
  window.__rq = {
    reset: function(car, view, rain, phase){
      OD.setCar(car || 'suv', false); OD.setTimePhase(phase || 0); OD.setRain(!!rain);
      OD.cancelSignals(); OD.cancelCruise(); OD.startGame('free'); OD.setView(view === undefined ? 1 : view); OD.RND.freeCam = null;
      OD.S.car.v = 0; OD.S.noticeT = 0; OD.S.notice = ''; OD.S.noticeQ = [];
    },
    ring: function(frames){
      var rb = OD.M.roundabouts[0];
      OD.placeCar(rb.x + rb.rc, rb.y, 0); OD.S.car.v = 0; OD.S.camYaw = 0;
      var off = 0, n = 0, minR = 1e9, maxR = -1e9, prevAng = Math.atan2(OD.S.car.y - rb.y, OD.S.car.x - rb.x), turnAcc = 0, maxV = 0;
      var L = 0.30, rT = rb.rc - 0.3;
      for (var i = 0; i < frames; i++) {
        var c = OD.S.car, ang = Math.atan2(c.y - rb.y, c.x - rb.x);
        var dAng = ang - prevAng; while (dAng > Math.PI) dAng -= 6.2831853; while (dAng < -Math.PI) dAng += 6.2831853;
        if (i > 0) turnAcc += dAng; prevAng = ang;
        var tx = rb.x + rT * Math.cos(ang + L), ty = rb.y + rT * Math.sin(ang + L);
        var err = Math.atan2(tx - c.x, ty - c.y) - c.a; while (err > Math.PI) err -= 6.2831853; while (err < -Math.PI) err += 6.2831853;
        OD.setKey('ArrowRight', err > 0.02); OD.setKey('ArrowLeft', err < -0.02);
        OD.setKey('ArrowUp', Math.abs(c.v) < 5.0);
        OD.step(1 / 60); n++;
        var r = Math.hypot(c.x - rb.x, c.y - rb.y); if (r < minR) minR = r; if (r > maxR) maxR = r;
        if (!c.onRoad) off++;
        if (Math.abs(c.v) > maxV) maxV = Math.abs(c.v);
      }
      OD.setKey('ArrowUp', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);
      return { frames: n, offRoad: off, laps: Math.round(turnAcc / 6.2831853 * 100) / 100, minR: Math.round(minR * 100) / 100, maxR: Math.round(maxR * 100) / 100,
        maxKmh: Math.round(maxV * 3.6), x: Math.round(OD.S.car.x * 10) / 10, y: Math.round(OD.S.car.y * 10) / 10, onRoad: !!OD.S.car.onRoad };
    }
  };
  return true;
})()"""

SHOTS_DEF = [
    # name, setup JS, valid luminance range, state JS (checked after the capture)
    ("r12_station_dusk.png",
     "(function(){ OD.setCar('suv', false); OD.setTimePhase(1); OD.setRain(false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam = null; "
     "OD.RND.freeCam = { p: [590, 14, 330], t: [616, 9.0, 404], fov: 55 }; })()",
     (60, 170),
     "JSON.stringify({phase: OD.S.night ? 2 : (OD.S.dusk ? 1 : 0), dusk: !!OD.S.dusk, cam: OD.RND.freeCam})",
     lambda st, m: ('"dusk":true' in st and '"phase":1' in st, "r12_station_dusk.png: dusk (N) sky + elevated 온양온천역 signs (frame mean %.0f)" % m)),
    ("r12_tunnel_or_roundabout.png",
     "(function(){ __rq.reset('suv', 1, false, 0); window.__rb = __rq.ring(330); })()",
     (40, 200),
     "JSON.stringify(window.__rb)",
     lambda st, m: (('"onRoad":true' in st) and ('"offRoad":0' in st), "r12_tunnel_or_roundabout.png: 회전교차로 mid-lap chase frame (5.5 s, %s, mean %.0f)" % (st, m))),
    ("r12_geumgok_sedan.png",
     "(function(){ __rq.reset('suv', 1, false, 0); OD.setKey('KeyV', true); OD.setKey('KeyV', false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam = null; "
     "OD.placeCar(4072.2, -3791.3, -0.895); OD.S.camYaw = -0.895; OD.S.noticeT = 0; OD.S.notice = ''; "
     "OD.setKey('ArrowUp', true); for (var i = 0; i < 290; i++) OD.step(1 / 60); OD.setKey('ArrowUp', false); })()",
     (40, 200),
     "JSON.stringify({carType: OD.S.carType, road: OD.S.car.road, x: Math.round(OD.S.car.x), y: Math.round(OD.S.car.y), kmh: Math.round(OD.S.car.v * 3.6)})",
     lambda st, m: ('"carType":"sedan"' in st and '고불로' in st, "r12_geumgok_sedan.png: 금곡초 gate arch + school-zone decal with sedan (%s, mean %.0f)" % (st, m))),
]


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    a = ap.parse_args()
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        for name, js, valid, state_js, judge in SHOTS_DEF:
            ok = False; m = -1.0; st = "{}"; errs = []
            for attempt in range(4):
                pg = await ctx.new_page()
                perrs = []
                pg.on("pageerror", lambda e: perrs.append("PAGE " + str(e)[:200]))
                pg.on("console", lambda mm: perrs.append("CONSOLE " + mm.text[:200]) if mm.type == "error" else None)
                await pg.goto(url, timeout=120000)
                await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
                await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
                await pg.evaluate(HELPERS)
                await pg.evaluate(js)
                f0 = await pg.evaluate("OD.RND.frameNo")
                for _ in range(40):
                    await pg.wait_for_timeout(300)
                    if await pg.evaluate("OD.RND.frameNo") >= f0 + 3:
                        break
                path = os.path.join(SHOTS, name)
                await pg.screenshot(path=path)
                m = float(np.asarray(Image.open(path).convert("L")).astype(float).mean())
                st = await pg.evaluate(state_js)
                errs.extend(perrs)
                await pg.close()
                if valid[0] <= m <= valid[1]:
                    ok = True
                    break
                print("   retry %s (attempt %d): frame mean %.1f outside %s" % (name, attempt + 1, m, valid))
            cond, msg = judge(st, m)
            check(ok and cond and len(errs) == 0, msg + (" errs %s" % errs[:2] if errs else ""))
        fails = [mm for ok, mm in results if not ok]
        print("\nROUND 12 PROOF SHOTS 4-6 %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for mm in fails:
            print("  - " + mm)
        await b.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

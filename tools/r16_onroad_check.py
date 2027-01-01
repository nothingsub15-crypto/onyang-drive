#!/usr/bin/env python3
"""Round 16 — real-browser check of the '도로 밖 · 서행' (off-road) false-positive fix.

  A. 16 points that used to fail (outer lane of a wide road: 온천대로 20.6 m / 온양순환로 20 m, next to a narrow
     service/track/link): place the car there, step, wait for the HUD to draw -> onRoad true, badge hidden,
     road name / limit from the wide road itself.
  B. Outer-lane sweep of every road segment with w >= 8 m (13,976 points, 306 of which failed before): onRoad true.
  C. Off-road control points (>= 25 m from any road): onRoad false and the '도로 밖 · 서행' badge shown.
  D. 0 page/console errors, 0 external requests.

Usage: python3 tools/r16_onroad_check.py [--file onyang-drive-3d.html]
"""
import argparse, asyncio, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from r13_qa import EXE, ARGS, ROOT

CASES = os.path.join(HERE, "r16_cases.json")
SWEEP = os.path.join(HERE, "r16_sweep.json")


async def frames(pg, n=2, tries=100):
    f0 = await pg.evaluate("OD.RND.frameNo")
    for _ in range(tries):
        await pg.wait_for_timeout(100)
        if await pg.evaluate("OD.RND.frameNo") >= f0 + n:
            return True
    return False


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--cases", default=CASES)
    ap.add_argument("--sweep", default=SWEEP)
    a = ap.parse_args()
    cc = json.load(open(a.cases, encoding="utf-8"))
    cases, offs = cc["cases"], cc["off"]
    sweep = json.load(open(a.sweep))
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    results = []

    def check(cond, msg):
        results.append((bool(cond), msg))
        print(("  ok   " if cond else "  FAIL ") + msg)

    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs, reqs = [], []
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:300]))
        def _con(m):
            if m.type == "error":
                errs.append("CONSOLE " + m.text[:300])
        pg.on("console", _con)
        pg.on("request", lambda r: reqs.append(r.url))
        await pg.goto(url, timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg.evaluate("['onyang3d_odo','onyang3d_trip','onyang3d_fuel','onyang3d_rain','onyang3d_car','onyang_view','onyang_night','onyang3d_dusk'].forEach(function(k){ localStorage.removeItem(k); });")
        await pg.evaluate("OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free');")

        print("== A. old failure points on wide-road outer lanes (16 points, one per road) ==")
        bad = 0
        for c in cases:
            await pg.evaluate("OD.moveCar(%r,%r,%r); OD.S.car.v=0; OD.S.camYaw=%r;" % (c["x"], c["y"], c["a"], c["a"]))
            r = json.loads(await pg.evaluate(
                "(function(){ for (var i=0;i<6;i++) OD.step(1/60); OD.S.car.v=0; return JSON.stringify({onRoad:!!OD.S.car.onRoad, road:OD.S.car.road, limit:OD.S.car.limit, name:OD.nearestRoadName(%r,%r)}); })()" % (c["x"], c["y"])))
            await frames(pg, 2)
            badge_hidden = await pg.evaluate("!!document.querySelector('.offroad') && document.querySelector('.offroad').classList.contains('hidden')")
            ok = r["onRoad"] and badge_hidden is True
            if c["road"]:
                ok = ok and (r["name"] == c["road"])
            if not ok:
                bad += 1
            print("  %s %-8s %-10s w=%-4s (old nearest %s %.1f) -> onRoad=%s road='%s' limit=%s badgeHidden=%s" % (
                "ok  " if ok else "FAIL", c["road"] or "(무명)", c["cls"], c["w"], c["oldNear"], c["oldNearW"], r["onRoad"], r["road"], r["limit"], badge_hidden))
        check(bad == 0, "A: 16/16 wide-road outer-lane points onRoad with badge hidden and road name from the wide road (%d failed)" % bad)

        print("== B. outer-lane sweep of all w>=8 m road segments ==")
        flat = [v for row in sweep for v in (row[0], row[1], row[3], row[4], row[5])]
        js = ("(function(){ var P=%s; var n=0, fail=0, ex=[]; for (var i=0;i<P.length;i+=5){ OD.moveCar(P[i],P[i+1],0); OD.step(1/60); n++;"
              " if(!OD.S.car.onRoad){ fail++; if(ex.length<8) ex.push([Math.round(P[i]),Math.round(P[i+1]),P[i+2],P[i+3],P[i+4],OD.S.car.road]); } }"
              " return JSON.stringify({n:n, fail:fail, ex:ex}); })()") % json.dumps(flat)
        r = json.loads(await pg.evaluate(js))
        check(r["fail"] == 0, "B: %d wide-road (w>=8 m) outer-lane points: onRoad failures %d (was 306 before the fix) %s" % (r["n"], r["fail"], r["ex"]))

        print("== C. off-road control points ==")
        cbad = 0
        for o in offs:
            await pg.evaluate("OD.moveCar(%r,%r,0); OD.S.car.v=0;" % (o[0], o[1]))
            r = json.loads(await pg.evaluate("(function(){ for (var i=0;i<6;i++) OD.step(1/60); OD.S.car.v=0; return JSON.stringify({onRoad:!!OD.S.car.onRoad, road:OD.S.car.road}); })()"))
            await frames(pg, 2)
            badge_shown = await pg.evaluate("!!document.querySelector('.offroad') && !document.querySelector('.offroad').classList.contains('hidden')")
            ok = (not r["onRoad"]) and badge_shown is True
            if not ok:
                cbad += 1
            print("  %s (%s, %s) nearest road %.1f m -> onRoad=%s badgeShown=%s" % ("ok  " if ok else "FAIL", o[0], o[1], o[2], r["onRoad"], badge_shown))
        check(cbad == 0, "C: %d off-road control points still off-road with the 서행 badge shown" % len(offs))

        print("== D. real drive: 3 s at ~76 km/h along the outer lane of 온양순환로 (20 m, beside a 3.6 m service road) ==")
        dr = cc.get("drive")
        if dr:
            await pg.evaluate("OD.placeCar(%r,%r,%r); OD.moveCar(%r,%r,%r); OD.S.car.v=12; OD.setKey('ArrowUp', true);" % (dr["x"], dr["y"], dr["a"], dr["x"], dr["y"], dr["a"]))
            r = json.loads(await pg.evaluate(
                "(function(){ var f=0, roads={}; for (var i=0;i<180;i++){ OD.step(1/60); if(!OD.S.car.onRoad) f++; var nm=OD.S.car.road||'(none)'; roads[nm]=(roads[nm]||0)+1; } OD.setKey('ArrowUp', false); return JSON.stringify({offFrames:f, roads:roads, kmh:Math.round(Math.abs(OD.S.car.v)*36)/10, onRoad:!!OD.S.car.onRoad}); })()"))
            await frames(pg, 2)
            badge_hidden = await pg.evaluate("!!document.querySelector('.offroad') && document.querySelector('.offroad').classList.contains('hidden')")
            check(r["offFrames"] == 0 and r["onRoad"] and badge_hidden is True and r["roads"].get("온양순환로", 0) == 180,
                  "D: drive from the old failure point (%.1f, %.1f): %d/180 off-road frames, %.1f km/h, road %s, badgeHidden=%s" % (dr["x"], dr["y"], r["offFrames"], r["kmh"], r["roads"], badge_hidden))

        ext = [u for u in reqs if not u.startswith("file://")]
        check(len(errs) == 0, "E: 0 page/console errors (%s)" % errs[:3])
        check(len(ext) == 0, "E: 0 external requests (%d total, all file://)" % len(reqs))
        await b.close()
    nf = sum(1 for ok, _ in results if not ok)
    print("\n%s (%d checks, %d failed)" % ("R16 ON-ROAD CHECK PASSED" if nf == 0 else "R16 ON-ROAD CHECK FAILED", len(results), nf))
    sys.exit(0 if nf == 0 else 1)


if __name__ == "__main__":
    asyncio.run(main())

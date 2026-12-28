#!/usr/bin/env python3
"""Round-2 real-browser regression: every defect from the independent review (Part 1),
measured in headless Chrome at 1280x720 and 390x844 (touch). Writes shots/real_r2_*.png."""
import asyncio, os, json, sys

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "file://" + os.path.join(ROOT, "onyang-drive.html")
SH = os.path.join(ROOT, "shots") + "/"

FAIL = []
def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond:
        FAIL.append(msg)

SNAP = "({state:OD.S.state, x:+OD.S.car.x.toFixed(1), y:+OD.S.car.y.toFixed(1), kmh:+(Math.abs(OD.S.car.v)*3.6).toFixed(1), road:OD.S.car.road, notice:OD.S.notice, noticeQ:(OD.S.noticeQ||[]).length, score:OD.S.score, best:OD.S.best, idx:OD.S.mission?OD.S.mission.idx:null, tl:OD.S.mission?+OD.S.mission.timeLeft.toFixed(2):null, keys:OD.S.keys, mode:OD.S.mode})"


async def main():
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=["--allow-file-access-from-files"])

        # ================= desktop 1280x720 =================
        print("== desktop 1280x720 ==")
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)[:160]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pg.goto(URL); await pg.wait_for_timeout(700)
        await pg.screenshot(path=SH + "real_r2_start.png")
        check(len(errs) == 0, "start screen loads with zero errors (%s)" % errs[:2])

        # defect 1: finish mission -> result renders, loop alive, again works
        await pg.click("#btn-mission"); await pg.wait_for_timeout(250)
        for i in range(5):
            t = await pg.evaluate("(()=>{const m=OD.S.mission; if(!m||OD.S.state!=='drive') return null; const t=m.targets[m.idx]; return [t.x,t.y];})()")
            if not t: break
            await pg.evaluate("OD.moveCar(%f,%f)" % (t[0], t[1])); await pg.wait_for_timeout(250)
        s = await pg.evaluate(SNAP)
        check(s["state"] == "result", "mission finishes in result state (%s)" % s["state"])
        check(len(errs) == 0, "no page error on mission finish (%s)" % errs[:2])
        alive = await pg.evaluate("() => new Promise(res => { let n=0; const raf=window.requestAnimationFrame; window.requestAnimationFrame=function(cb){ n++; return raf.call(window,cb); }; setTimeout(()=>res(n), 500); })")
        check(alive > 5, "render loop still alive after finish (rAF %d)" % alive)
        await pg.screenshot(path=SH + "real_r2_result.png")
        await pg.click("#btn-again"); await pg.wait_for_timeout(200)
        p0 = await pg.evaluate("[OD.S.car.x, OD.S.car.y]")
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(1600); await pg.keyboard.up("ArrowUp")
        p1 = await pg.evaluate("[OD.S.car.x, OD.S.car.y]")
        moved = ((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2) ** 0.5
        check(moved > 3, "한 번 더 -> car drives again (moved %.1f m)" % moved)
        await pg.keyboard.press("KeyP"); await pg.wait_for_timeout(150); await pg.click("#btn-quit"); await pg.wait_for_timeout(200)

        # defect 6: road name HUD while driving 온천대로, and changes on another road
        await pg.click("#btn-free"); await pg.wait_for_timeout(150)
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(2500)
        s = await pg.evaluate(SNAP)
        check(s["road"] == "온천대로", "current road panel field shows 온천대로 (%r)" % s["road"])
        await pg.screenshot(path=SH + "real_r2_driving.png")
        await pg.keyboard.up("ArrowUp")
        rn_ops = await pg.evaluate("OD.S.car.road")
        await pg.evaluate("OD.placeCar(500, -274, 1.84)")
        await pg.wait_for_timeout(150)
        await pg.evaluate("OD.step(1/60)")
        r500 = await pg.evaluate("[OD.S.car.road, OD.nearestRoadName(500,-274)]")
        check(r500[0] == r500[1] and r500[0] != "", "road name updates on another road (%s)" % r500)
        # find a road with a different name to confirm change
        other = await pg.evaluate("""(()=>{ const M=OD.M; for (const r of M.roads) { if (r.n && r.n !== '온천대로' && r.c !== 'service' && r.w >= 6) { const x=(r.p[0]+r.p[2])/2, y=(r.p[1]+r.p[3])/2; if (OD.groundAt(x,y)==='road') return [r.n,x,y]; } } return null; })()""")
        if other:
            await pg.evaluate("OD.placeCar(%r,%r,0); OD.step(1/60);" % (other[1], other[2]))
            rn2 = await pg.evaluate("OD.S.car.road")
            check(rn2 == other[0], "road name changes to another road (%s -> %s)" % (rn2, other[0]))

        # defect 5: junction with signals at the kerb (screenshot)
        pole_bad = await pg.evaluate("OD.signalPoles().filter(function(p){ return OD.groundAt(p.x,p.y)==='road' || OD.insideBuilding(p.x,p.y) || OD.inWaterAt(p.x,p.y); }).length")
        check(pole_bad == 0, "no signal pole on road/building/water (%d bad)" % pole_bad)
        await pg.evaluate("OD.placeCar(638.8, -311.7, 1.84)"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + "real_r2_junction.png")
        # residential street with block walls (시장길25번길)
        await pg.evaluate("OD.placeCar(741, 7, 1.48)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r2_residential.png")
        lay = await pg.evaluate("OD.layerCounts()")
        check(lay["walls"] > 500 and lay["fences"] > 0, "realism layers present (%s)" % lay)
        hz = await pg.evaluate("OD.cam.horizon / OD.G.H")
        check(0.40 < hz < 0.46, "horizon near 44%% of height (%.3f)" % hz)
        bad_ops = await pg.evaluate("OD.G.ops.filter(function(o){ if(o.p){ for(var i=0;i<o.p.length;i++){ if(!isFinite(o.p[i])) return true; } } return false; }).length")
        check(bad_ops == 0, "no NaN/Infinity draw ops (%d)" % bad_ops)

        # defect 4: bridge crossing both ways
        await pg.evaluate("OD.placeCar(330, 273.4, 1.63)")
        await pg.keyboard.down("ArrowUp")
        wet_e = False
        for _ in range(9):
            await pg.wait_for_timeout(500)
            if "빠졌" in (await pg.evaluate("OD.S.notice")): wet_e = True
        await pg.keyboard.up("ArrowUp")
        s = await pg.evaluate(SNAP)
        check(s["x"] > 372 and not wet_e, "bridge east crossing: x=%.1f wetreset=%s" % (s["x"], wet_e))
        await pg.evaluate("OD.placeCar(380, 271.5, -1.51)")
        await pg.keyboard.down("ArrowUp")
        wet_w = False
        for _ in range(9):
            await pg.wait_for_timeout(500)
            if "빠졌" in (await pg.evaluate("OD.S.notice")): wet_w = True
        await pg.keyboard.up("ArrowUp")
        s = await pg.evaluate(SNAP)
        check(s["x"] < 344 and not wet_w, "bridge west crossing: x=%.1f wetreset=%s" % (s["x"], wet_w))
        await pg.evaluate("OD.placeCar(357.8, 272.3, 1.63)"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + "real_r2_bridge.png")

        # defect 7: blur pauses, timer stops
        await pg.reload(); await pg.wait_for_timeout(400)
        await pg.evaluate("localStorage.clear()")
        await pg.click("#btn-mission"); await pg.wait_for_timeout(200)
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(500); await pg.keyboard.up("ArrowUp")
        await pg.evaluate("window.dispatchEvent(new Event('blur'))"); await pg.wait_for_timeout(150)
        sA = await pg.evaluate(SNAP)
        await pg.wait_for_timeout(1200)
        sB = await pg.evaluate(SNAP)
        check(sA["state"] == "paused", "blur pauses the game (%s)" % sA["state"])
        check(abs(sA["tl"] - sB["tl"]) < 0.05, "mission timer stopped while blurred (%.2f -> %.2f)" % (sA["tl"], sB["tl"]))
        pv = await pg.evaluate("!document.getElementById('pause').classList.contains('hidden')")
        check(pv, "pause menu visible after blur")
        await pg.click("#btn-resume"); await pg.wait_for_timeout(150)

        # defect 8: arrival notice first, next-target notice queued
        await pg.wait_for_timeout(3000)  # let the start notice expire
        t0 = await pg.evaluate("(()=>{const m=OD.S.mission; const t=m.targets[m.idx]; return [t.x,t.y];})()")
        await pg.evaluate("OD.moveCar(%f,%f)" % (t0[0], t0[1]))
        await pg.wait_for_timeout(200)
        s = await pg.evaluate(SNAP)
        check(s["notice"].startswith("도착!"), "arrival notice visible (%r)" % s["notice"])
        check(s["noticeQ"] >= 1, "next target notice queued (%d)" % s["noticeQ"])
        await pg.wait_for_timeout(2800)
        s = await pg.evaluate(SNAP)
        check(s["notice"].startswith("목적지:"), "queued next-target notice follows (%r)" % s["notice"])
        await pg.screenshot(path=SH + "real_r2_mission.png")
        await pg.reload(); await pg.wait_for_timeout(400)

        # defect 9: rail
        await pg.click("#btn-free"); await pg.wait_for_timeout(150)
        await pg.evaluate("OD.placeCar(590, -420, 1.57)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r2_station_rail.png")
        await pg.evaluate("OD.placeCar(292, -322, 1.95)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r2_rail.png")
        rail_lines = await pg.evaluate("OD.G.ops.filter(function(o){ return o.k===1 && o.c && o.c.length===7; }).length")
        check(rail_lines > 0, "rail lines drawn (%d line ops)" % rail_lines)

        # defect 10a: best subtitle is not "갱신" on a tie / lower score, and is shown on a real new best
        await pg.reload(); await pg.wait_for_timeout(400)
        await pg.evaluate("OD.S.best = 999999; OD.startGame('mission');"); await pg.wait_for_timeout(100)
        for i in range(5):
            t = await pg.evaluate("(()=>{const m=OD.S.mission; if(!m||OD.S.state!=='drive') return null; const t=m.targets[m.idx]; return [t.x,t.y];})()")
            if not t: break
            await pg.evaluate("OD.moveCar(%f,%f)" % (t[0], t[1])); await pg.wait_for_timeout(150)
        sub1 = await pg.evaluate("document.getElementById('res-sub').textContent")
        check(sub1.startswith("최고 기록") and "갱신" not in sub1, "lower score shows 최고 기록, not 갱신 (%r)" % sub1)
        await pg.evaluate("OD.S.best = 0; OD.startGame('mission');"); await pg.wait_for_timeout(100)
        for i in range(5):
            t = await pg.evaluate("(()=>{const m=OD.S.mission; if(!m||OD.S.state!=='drive') return null; const t=m.targets[m.idx]; return [t.x,t.y];})()")
            if not t: break
            await pg.evaluate("OD.moveCar(%f,%f)" % (t[0], t[1])); await pg.wait_for_timeout(150)
        sub2 = await pg.evaluate("document.getElementById('res-sub').textContent")
        check(sub2 == "최고 기록 갱신!", "new best shows 최고 기록 갱신! (%r)" % sub2)
        has_res_best = await pg.evaluate("!!document.getElementById('res-best')")
        check(not has_res_best, "no dangling res-best element reference in UI code")

        # defect 10b: Enter on focused mission button starts mission only
        await pg.reload(); await pg.wait_for_timeout(400)
        await pg.evaluate("document.getElementById('btn-mission').focus()")
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(250)
        s = await pg.evaluate(SNAP)
        check(s["state"] == "drive" and s["mode"] == "mission", "Enter on focused start button starts its own mode (%s/%s)" % (s["state"], s["mode"]))

        # defect 10c: key held before clicking 자유 주행 carries over
        await pg.reload(); await pg.wait_for_timeout(400)
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(120)
        await pg.click("#btn-free"); await pg.wait_for_timeout(1300)
        s = await pg.evaluate(SNAP)
        check(s["kmh"] > 5, "key held before pressing 자유 주행 carries over (%.1f km/h)" % s["kmh"])
        await pg.keyboard.up("ArrowUp"); await pg.wait_for_timeout(100)
        await pg.evaluate("OD.startGame('free')"); await pg.wait_for_timeout(100)

        # night + chase screenshots
        await pg.keyboard.press("KeyN"); await pg.wait_for_timeout(200)
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(200)
        await pg.evaluate("OD.placeCar(500, -274, 1.84)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r2_night_chase.png")
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(150)
        await pg.evaluate("OD.placeCar(641.7, -314.4, 1.84)"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + "real_r2_night.png")
        await pg.keyboard.press("KeyN"); await pg.wait_for_timeout(200)
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + "real_r2_chase.png")

        ops = await pg.evaluate("OD.G.ops.length")
        print("   desktop frame ops:", ops)
        check(ops < 6000, "desktop draw ops under 6000 (%d)" % ops)
        check(len(errs) == 0, "desktop: zero page/console errors (%s)" % errs[:3])
        await ctx.close()

        # ================= phone 390x844 touch =================
        print("== phone 390x844 touch ==")
        ctxp = await b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pgp = await ctxp.new_page()
        perrs = []
        pgp.on("pageerror", lambda e: perrs.append("PAGEERR " + str(e)[:160]))
        pgp.on("console", lambda m: perrs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pgp.goto(URL); await pgp.wait_for_timeout(700)
        lay = await pgp.evaluate("""(()=>{ const o=document.getElementById('start'); const cells=[...document.querySelectorAll('.controls > div')];
            const sp = cells.find(c=>c.textContent.indexOf('핸드브레이크')>=0);
            return {sw:o.scrollWidth, sh:o.scrollHeight, vw:innerWidth, vh:innerHeight, cols:getComputedStyle(document.querySelector('.controls')).gridTemplateColumns,
              spText: sp ? sp.textContent : null, spH: sp ? Math.round(sp.getBoundingClientRect().height) : 0, spW: sp ? Math.round(sp.getBoundingClientRect().width) : 0}; })()""")
        check(lay["sw"] <= lay["vw"] and lay["sh"] <= lay["vh"], "phone start screen no overflow (%s)" % lay)
        check(lay["spH"] <= 26, "Space 핸드브레이크 cell is a single line (h=%d, cols=%s)" % (lay["spH"], lay["cols"]))
        await pgp.screenshot(path=SH + "real_r2_phone_start.png")
        await pgp.tap("#btn-free"); await pgp.wait_for_timeout(300)
        btns = await pgp.evaluate("OD.S.touchBtns")
        codes = {x["code"]: x for x in btns}
        check("Pause" in codes and "Space" in codes, "touch layout has pause + handbrake buttons (%s)" % list(codes.keys()))
        check(codes.get("Pause", {}).get("r", 0) * 2 >= 44 and codes.get("Space", {}).get("r", 0) * 2 >= 44, "pause/handbrake hit target >= 44px")
        check(codes["Pause"]["y"] < 844 * 0.45, "pause button is off the road area (y=%d)" % codes["Pause"]["y"])

        async def pointer(kind, pid, code):
            x, y = codes[code]["x"], codes[code]["y"]
            await pgp.evaluate("""([kind,pid,x,y]) => { const cv=document.getElementById('cv'); const ev=new PointerEvent(kind, {pointerId:pid, pointerType:'touch', clientX:x, clientY:y, buttons: kind==='pointerup'||kind==='pointercancel'?0:1, bubbles:true, cancelable:true}); cv.dispatchEvent(ev); }""", [kind, pid, x, y])

        # defect 2: multi-touch gas + steer + brake
        await pointer("pointerdown", 11, "ArrowUp"); await pgp.wait_for_timeout(900)
        await pointer("pointerdown", 22, "ArrowLeft"); await pgp.wait_for_timeout(1200)
        s = await pgp.evaluate(SNAP)
        check(s["kmh"] > 8 and s["keys"].get("ArrowUp") and s["keys"].get("ArrowLeft"), "gas + steer held together: %.1f km/h keys=%s" % (s["kmh"], {k: v for k, v in s["keys"].items() if v}))
        await pointer("pointerdown", 33, "Space"); await pgp.wait_for_timeout(200)
        s2 = await pgp.evaluate(SNAP)
        check(s2["keys"].get("Space") and s2["keys"].get("ArrowUp") and s2["keys"].get("ArrowLeft"), "third finger (handbrake) does not release others")
        await pgp.screenshot(path=SH + "real_r2_phone_drive.png")
        await pointer("pointerup", 33, "Space"); await pointer("pointerup", 22, "ArrowLeft"); await pgp.wait_for_timeout(150)
        s3 = await pgp.evaluate(SNAP)
        check(s3["keys"].get("ArrowUp") and not s3["keys"].get("ArrowLeft") and not s3["keys"].get("Space"), "lifting fingers releases only those buttons")
        await pointer("pointerup", 11, "ArrowUp"); await pgp.wait_for_timeout(150)
        s4 = await pgp.evaluate(SNAP)
        check(not any(s4["keys"].get(k) for k in ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]), "all fingers up -> all keys released")
        # acceleration via gas only, then steering while gas held (brake too)
        await pointer("pointerdown", 41, "ArrowUp"); await pgp.wait_for_timeout(1600)
        s5 = await pgp.evaluate(SNAP)
        check(s5["kmh"] > 20, "phone gas button accelerates (%.1f km/h)" % s5["kmh"])
        await pointer("pointerdown", 42, "ArrowDown"); await pgp.wait_for_timeout(250)
        s6 = await pgp.evaluate(SNAP)
        check(s6["keys"].get("ArrowDown") and s6["keys"].get("ArrowUp"), "gas + brake simultaneously tracked")
        await pointer("pointerup", 42, "ArrowDown"); await pointer("pointerup", 41, "ArrowUp"); await pgp.wait_for_timeout(100)

        # defect 3: pause button opens pause menu, resume works
        await pointer("pointerdown", 51, "Pause"); await pgp.wait_for_timeout(250)
        s7 = await pgp.evaluate(SNAP)
        check(s7["state"] == "paused", "touch pause button pauses (%s)" % s7["state"])
        pv = await pgp.evaluate("!document.getElementById('pause').classList.contains('hidden')")
        check(pv, "pause overlay shown on phone")
        await pgp.screenshot(path=SH + "real_r2_phone_pause.png")
        await pointer("pointerup", 51, "Pause")
        await pgp.tap("#btn-resume"); await pgp.wait_for_timeout(200)
        s8 = await pgp.evaluate(SNAP)
        check(s8["state"] == "drive", "resume returns to drive (%s)" % s8["state"])
        # phone driving screenshot: straight acceleration on 온천대로, then steering while gas is held
        await pgp.evaluate("OD.placeCar(641.7, -314.4, 1.84)"); await pgp.wait_for_timeout(150)
        await pointer("pointerdown", 61, "ArrowUp"); await pgp.wait_for_timeout(1300)
        await pgp.screenshot(path=SH + "real_r2_phone_drive.png")
        await pointer("pointerdown", 62, "ArrowRight"); await pgp.wait_for_timeout(500)
        s9 = await pgp.evaluate(SNAP)
        check(s9["kmh"] > 15 and s9["keys"].get("ArrowUp") and s9["keys"].get("ArrowRight"), "phone can drive with gas + steer (%s km/h)" % s9["kmh"])
        ops_ph = await pgp.evaluate("OD.G.ops.length")
        check(ops_ph < 6000, "phone draw ops bounded (%d)" % ops_ph)
        await pointer("pointerup", 62, "ArrowRight"); await pointer("pointerup", 61, "ArrowUp")
        check(len(perrs) == 0, "phone: zero page/console errors (%s)" % perrs[:3])
        await ctxp.close()

        # ================= phone landscape =================
        ctxl = await b.new_context(viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True)
        pgl = await ctxl.new_page(); lerrs = []
        pgl.on("pageerror", lambda e: lerrs.append(str(e)[:160]))
        await pgl.goto(URL); await pgl.wait_for_timeout(500)
        await pgl.tap("#btn-free"); await pgl.wait_for_timeout(300)
        lb = await pgl.evaluate("OD.S.touchBtns.map(function(b){return [b.code,b.x,b.y,b.r];})")
        codesL = {x[0]: x for x in lb}
        check("Pause" in codesL and "Space" in codesL, "landscape touch buttons present")
        if "Pause" in codesL:
            px, py = codesL["Pause"][1], codesL["Pause"][2]
            await pgl.evaluate("([x,y]) => { const cv=document.getElementById('cv'); cv.dispatchEvent(new PointerEvent('pointerdown', {pointerId:7, pointerType:'touch', clientX:x, clientY:y, buttons:1, bubbles:true, cancelable:true})); }", [px, py])
            await pgl.wait_for_timeout(200)
            stl = await pgl.evaluate("OD.S.state")
            check(stl == "paused", "landscape pause button pauses (%s)" % stl)
        await pgl.screenshot(path=SH + "real_r2_phone_landscape_pause.png")
        check(len(lerrs) == 0, "landscape: zero errors (%s)" % lerrs[:2])
        await ctxl.close()

        await b.close()
    print()
    if FAIL:
        print("FAILED: %d" % len(FAIL))
        for f in FAIL:
            print("  -", f)
        sys.exit(1)
    print("REAL R2 REGRESSION PASSED")

asyncio.run(main())

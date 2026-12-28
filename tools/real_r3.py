#!/usr/bin/env python3
"""Round-3 real-browser verification (headless Chrome, 1280x720 + 390x844 touch).
Drives keyboard/touch, captures shots/real_r3_*.png, and checks: view cycle + saved value, cockpit overlay,
plaza marks, station name, traffic, zero page/console errors, op budget."""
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

# find a road point at 45..110 m from (tx,ty) with a clear look toward it
FIND_VIEW = """([tx, ty]) => {
  const M = OD.M; let best = null, bd = 1e9;
  for (const r of M.roads) {
    if (r.w < 6 || r.c === 'service' || r.c === 'track') continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const mx = (r.p[i] + r.p[i + 2]) / 2, my = (r.p[i + 1] + r.p[i + 3]) / 2;
      const d = Math.hypot(mx - tx, my - ty);
      if (d > 38 && d < 95 && d < bd && OD.groundAt(mx, my) === 'road' && !OD.inWaterAt(mx, my)) { bd = d; best = [mx, my, Math.atan2(tx - mx, ty - my), r.n]; }
    }
  }
  return best;
}"""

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
        await pg.goto(URL); await pg.wait_for_timeout(600)
        await pg.evaluate("localStorage.clear()")
        await pg.reload(); await pg.wait_for_timeout(600)
        await pg.screenshot(path=SH + "real_r3_start.png")
        start_txt = await pg.evaluate("document.querySelector('.view-note') ? document.querySelector('.view-note').textContent : ''")
        check("콕핏" in start_txt and "후드" in start_txt and "추격" in start_txt, "start screen names all three views (%r)" % start_txt)

        # view cycle with the real keyboard C key, saved value written only on change
        await pg.click("#btn-free"); await pg.wait_for_timeout(200)
        seq = []
        for _ in range(4):
            await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(120)
            seq.append([await pg.evaluate("OD.S.view"), await pg.evaluate("localStorage.getItem('onyang_view')")])
        check([s[0] for s in seq] == [2, 1, 0, 2], "C key cycles hood->cockpit->chase->hood %s" % seq)
        check(seq[0][1] == "2" and seq[1][1] == "1" and seq[2][1] == "0", "onyang_view saved on each change %s" % seq)
        check(await pg.evaluate("OD.S.view") == 2, "fourth C press is back on cockpit (2)")

        # reload: saved '2' restores cockpit
        await pg.reload(); await pg.wait_for_timeout(500)
        check(await pg.evaluate("OD.S.view") == 2, "saved onyang_view=2 restores cockpit after reload")
        # old saved value '1' still means chase
        await pg.evaluate("localStorage.setItem('onyang_view','1')"); await pg.reload(); await pg.wait_for_timeout(500)
        check(await pg.evaluate("OD.S.view") == 1, "old saved onyang_view=1 still restores chase")
        await pg.evaluate("localStorage.setItem('onyang_view','0')"); await pg.reload(); await pg.wait_for_timeout(500)
        check(await pg.evaluate("OD.S.view") == 0, "old saved onyang_view=0 still restores hood")
        await pg.click("#btn-free"); await pg.wait_for_timeout(150)

        # cockpit day: drive with the real keyboard, then steer (view is already cockpit from the saved value)
        await pg.keyboard.press("KeyC"); await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(120)   # hood -> cockpit -> chase
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(150)                                   # chase -> hood
        check(await pg.evaluate("OD.S.view") == 0, "C from chase returns to hood (0)")
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(150)                                   # hood -> cockpit
        check(await pg.evaluate("OD.S.view") == 2, "C from hood gives cockpit (2)")
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(1600)
        await pg.screenshot(path=SH + "real_r3_cockpit_day.png")
        await pg.keyboard.down("ArrowLeft"); await pg.wait_for_timeout(500)
        st = await pg.evaluate("({steer:OD.S.car.steer, kmh:Math.abs(OD.S.car.v)*3.6, view:OD.S.view, ops:OD.G.ops.length, hz:OD.cam.horizon/OD.G.H})")
        await pg.screenshot(path=SH + "real_r3_cockpit_turn.png")
        check(st["view"] == 2 and abs(st["steer"]) > 0.05 and st["kmh"] > 15, "cockpit: steering turns the wheel while driving (%s)" % {k: (round(v, 2) if isinstance(v, float) else v) for k, v in st.items()})
        check(0.42 <= st["hz"] <= 0.46, "cockpit horizon near 44%% of height (%.3f)" % st["hz"])
        check(st["ops"] < 6000, "cockpit frame ops under 6000 (%d)" % st["ops"])
        await pg.keyboard.up("ArrowLeft"); await pg.keyboard.up("ArrowUp"); await pg.wait_for_timeout(400)
        st2 = await pg.evaluate("OD.S.car.steer")
        check(abs(st2) < 0.03, "wheel returns to centre after releasing steer (%.3f)" % st2)

        # junction from the cockpit
        await pg.evaluate("OD.setView(2); OD.placeCar(638.8, -311.7, 1.84)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r3_junction_cockpit.png")
        # residential wall spot (same viewpoint as round 2), hood view
        await pg.evaluate("OD.setView(0); OD.placeCar(741, 7, 1.48)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r3_residential.png")
        sub = await pg.evaluate("OD.subdivStats()")
        check(sub["maxChunk"] <= 6.0001, "max vertical chunk drawn <= 6 m (%.3f)" % sub["maxChunk"])
        # station wall along 온양역길 (long 215 m wall)
        await pg.evaluate("OD.placeCar(690, -459, -1.57)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r3_station_wall.png")
        # station from the plaza + plaza paving
        await pg.evaluate("OD.placeCar(690, -331, -2.5)"); await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH + "real_r3_station_plaza.png")
        txt = await pg.evaluate("OD.G.ops.filter(function(o){ return o.k===4 && o.s==='온양온천역' && o.size>=24; }).length")
        check(txt >= 1, "station name 온양온천역 drawn large on the building from the plaza (%d ops)" % txt)
        pinf = await pg.evaluate("OD.plazaInfo()[0].marks.map(function(m){return m.label;})")
        check(pinf == ["버스", "택시"], "bus bay / taxi stand painted words %s" % pinf)
        # close view of the bus bay and taxi stand
        await pg.evaluate("OD.placeCar(704, -330, -2.2)"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r3_plaza_marks.png")

        # traffic on 온천대로 after 10 s of simulation: camera placed 20 m behind a moving traffic car
        await pg.evaluate("OD.startGame('free'); for (var i=0;i<600;i++) OD.step(1/60); (function(){ var tr=OD.trafficList().filter(function(t){return t.r.n==='온천대로' && t.r.w<12;}); var t=tr[0] || OD.trafficList()[0]; OD.placeCar(t.x - Math.sin(t.a)*20, t.y - Math.cos(t.a)*20, t.a); window._trCar=[t.x,t.y,t.v,t.r.n]; })()")
        await pg.wait_for_timeout(500)
        near_tr = await pg.evaluate("OD.trafficList().filter(function(t){return Math.hypot(t.x-OD.cam.x,t.y-OD.cam.y)<60;}).length")
        await pg.screenshot(path=SH + "real_r3_traffic.png")
        check(near_tr >= 1, "traffic car near the camera on 온천대로 (%d within 60 m, target %s)" % (near_tr, await pg.evaluate("window._trCar.map(function(v){return typeof v==='number'?Math.round(v*10)/10:v;})")))
        ops_tr = await pg.evaluate("OD.G.ops.length")
        check(ops_tr < 6000, "traffic frame ops under 6000 (%d)" % ops_tr)
        # traffic at night (tail lights)
        await pg.evaluate("OD.S.night = true;"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r3_traffic_night.png")
        await pg.evaluate("OD.S.night = false;")

        # cockpit at night
        await pg.evaluate("OD.startGame('free'); OD.setView(2); OD.placeCar(641.7, -314.4, 1.84); OD.S.night = true; OD.setKey('ArrowUp', true); for (var i=0;i<70;i++) OD.step(1/60);")
        await pg.wait_for_timeout(400)
        glow = await pg.evaluate("OD.G.ops.filter(function(o){ return o.k===3 && o.c==='#ffb347'; }).length")
        await pg.screenshot(path=SH + "real_r3_cockpit_night.png")
        check(glow >= 2 and await pg.evaluate("OD.S.view") == 2, "cockpit cluster glows at night (%d glow ops)" % glow)
        await pg.evaluate("OD.S.night = false;")

        # pause menu names the views
        await pg.keyboard.press("KeyP"); await pg.wait_for_timeout(250)
        ptxt = await pg.evaluate("document.getElementById('pause').textContent")
        check("콕핏" in ptxt and "후드" in ptxt and "추격" in ptxt, "pause menu names all three views")
        await pg.screenshot(path=SH + "real_r3_pause.png")
        await pg.click("#btn-resume"); await pg.wait_for_timeout(150)

        # landmark squares: 어의정 pavilion & 온양온천장 square from nearby roads
        await pg.evaluate("OD.setView(0); OD.startGame('free');")
        await pg.evaluate("OD.placeCar(266, -876, 2.94)"); await pg.wait_for_timeout(500)   # 어의정로17번길, facing the pavilion
        await pg.screenshot(path=SH + "real_r3_eouijeong.png")
        v2 = await pg.evaluate(FIND_VIEW, [802.0, -366.2])
        await pg.evaluate("OD.placeCar(%f, %f, %f)" % (v2[0], v2[1], v2[2])); await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH + "real_r3_oncheonjang.png")
        v3 = await pg.evaluate(FIND_VIEW, [210.0, 864.0])
        await pg.evaluate("OD.placeCar(%f, %f, %f)" % (v3[0], v3[1], v3[2])); await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH + "real_r3_apartment.png")
        n_apt = await pg.evaluate("OD.M.fill.filter(function(f){return f.t===2}).length")
        check(8 <= n_apt <= 14, "mid-rise apartment blocks in the fill list (%d; round 6 slabs are larger 15-25 floors so fewer fit)" % n_apt)

        ops = await pg.evaluate("OD.G.ops.length")
        check(ops < 6000, "desktop last frame ops under 6000 (%d)" % ops)
        check(len(errs) == 0, "desktop: zero page/console errors (%s)" % errs[:3])
        await ctx.close()

        # ================= phone 390x844 touch =================
        print("== phone 390x844 touch ==")
        ctxp = await b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pgp = await ctxp.new_page()
        perrs = []
        pgp.on("pageerror", lambda e: perrs.append("PAGEERR " + str(e)[:160]))
        pgp.on("console", lambda m: perrs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pgp.goto(URL); await pgp.wait_for_timeout(600)
        await pgp.evaluate("localStorage.clear()"); await pgp.reload(); await pgp.wait_for_timeout(600)
        lay = await pgp.evaluate("(()=>{ const o=document.getElementById('start'); return {sw:o.scrollWidth, sh:o.scrollHeight, vw:innerWidth, vh:innerHeight}; })()")
        check(lay["sw"] <= lay["vw"] and lay["sh"] <= lay["vh"], "phone start screen no overflow (%s)" % lay)
        await pgp.screenshot(path=SH + "real_r3_phone_start.png")
        await pgp.tap("#btn-free"); await pgp.wait_for_timeout(250)
        await pgp.evaluate("OD.setView(2); OD.placeCar(641.7, -314.4, 1.84);"); await pgp.wait_for_timeout(400)
        codes = {x["code"]: x for x in await pgp.evaluate("OD.S.touchBtns")}
        async def pointer(kind, pid, code):
            x, y = codes[code]["x"], codes[code]["y"]
            await pgp.evaluate("""([kind,pid,x,y]) => { const cv=document.getElementById('cv'); const ev=new PointerEvent(kind, {pointerId:pid, pointerType:'touch', clientX:x, clientY:y, buttons: kind==='pointerup'?0:1, bubbles:true, cancelable:true}); cv.dispatchEvent(ev); }""", [kind, pid, x, y])
        await pointer("pointerdown", 11, "ArrowUp"); await pgp.wait_for_timeout(1400)
        await pgp.screenshot(path=SH + "real_r3_phone_cockpit.png")
        s = await pgp.evaluate("({view:OD.S.view, kmh:Math.abs(OD.S.car.v)*3.6, ops:OD.G.ops.length, steer:OD.S.car.steer})")
        check(s["view"] == 2 and s["kmh"] > 10, "phone cockpit drives with the touch gas button (%s)" % {k: (round(v, 1) if isinstance(v, float) else v) for k, v in s.items()})
        await pointer("pointerdown", 12, "ArrowLeft"); await pgp.wait_for_timeout(500)
        await pgp.screenshot(path=SH + "real_r3_phone_cockpit_turn.png")
        s2 = await pgp.evaluate("OD.S.car.steer")
        check(abs(s2) > 0.05, "phone cockpit steering wheel turns with touch steer (%.2f)" % s2)
        ops_p = await pgp.evaluate("OD.G.ops.length")
        check(ops_p < 6000, "phone cockpit ops bounded (%d)" % ops_p)
        await pointer("pointerup", 12, "ArrowLeft"); await pointer("pointerup", 11, "ArrowUp"); await pgp.wait_for_timeout(120)
        check(len(perrs) == 0, "phone: zero page/console errors (%s)" % perrs[:3])
        await ctxp.close()

        await b.close()
    print()
    if FAIL:
        print("FAILED: %d" % len(FAIL))
        for f in FAIL:
            print("  -", f)
        sys.exit(1)
    print("REAL R3 VERIFICATION PASSED")

asyncio.run(main())

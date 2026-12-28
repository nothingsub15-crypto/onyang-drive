#!/usr/bin/env python3
"""Round-4 real-browser verification (headless Chrome): 1280x720, 390x844 touch, 844x390 touch.
Checks the six review-#2 fixes, the player-aware traffic and the polish items; writes shots/real_r4_*.png."""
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

FIND_JUNC = """([c1, c2, near, skip]) => {
  // intersection of a road of class c1 and one of class c2 nearest to (near[0], near[1]); returns [x, y, viewX, viewY, viewA]
  const R = OD.M.roads; const A = R.filter(r => c1.indexOf(r.c) >= 0), B = R.filter(r => c2.indexOf(r.c) >= 0);
  let best = null, bd = 1e9;
  for (const ra of A) for (const rb of B) {
    if (ra === rb) continue;
    const pa = ra.p, pb = rb.p;
    for (let i = 0; i + 3 < pa.length; i += 2) for (let j = 0; j + 3 < pb.length; j += 2) {
      const x1 = pa[i], y1 = pa[i+1], x2 = pa[i+2], y2 = pa[i+3], x3 = pb[j], y3 = pb[j+1], x4 = pb[j+2], y4 = pb[j+3];
      const dx = x2-x1, dy = y2-y1, ex = x4-x3, ey = y4-y3, den = dx*ey - dy*ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((x3-x1)*ey - (y3-y1)*ex) / den, u = ((x3-x1)*dy - (y3-y1)*dx) / den;
      if (t < -0.01 || t > 1.01 || u < -0.01 || u > 1.01) continue;
      const x = x1 + dx*t, y = y1 + dy*t, d = Math.hypot(x - near[0], y - near[1]);
      if (d < 520 && d < bd && !OD.inWaterAt(x, y)) { bd = d; best = [x, y, Math.atan2(dx, dy), ra, rb, Math.hypot(dx, dy)]; }
    }
  }
  if (!best) return null;
  // stand back along the first road's segment, about 22 m before the junction
  const len = best[5], back = Math.min(22, len * 0.45);
  return [best[0], best[1], best[0] - Math.sin(best[2]) * back, best[1] - Math.cos(best[2]) * back, best[2], best[3].n, best[4].n];
}"""

YELLOW_NEAR = """([jx, jy]) => {
  const c = OD.cam; const vx = jx - c.x, vy = jy - c.y, vz = 0.02 - c.z;
  const z = vx*c.fx + vy*c.fy + vz*c.fz; if (z < 0.5) return {visible: false};
  const px = OD.G.W * 0.5 + (vx*c.rx + vy*c.ry) * c.f / z, py = OD.G.H * 0.5 - (vx*c.ux + vy*c.uy + vz*c.uz) * c.f / z;
  const yellow = [OD.S.night ? '#8a7320' : '#e3b62f', OD.S.night ? '#777a82' : '#d9d7cf'];
  const near = [];
  for (const o of OD.G.ops) {
    if (o.k !== 1 || yellow.indexOf(o.c) < 0) continue;
    const p = o.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], ay = p[i+1], bx = p[i+2], by = p[i+3], dx = bx-ax, dy = by-ay, l2 = dx*dx + dy*dy;
      const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px-ax)*dx + (py-ay)*dy) / l2)) : 0;
      const d = Math.hypot(px - (ax + dx*t), py - (ay + dy*t));
      if (d < 5) { near.push([o.c, Math.round(ax), Math.round(ay), Math.round(bx), Math.round(by), +d.toFixed(1)]); break; }
    }
  }
  return {visible: true, px: Math.round(px), py: Math.round(py), near: near};
}"""

POINTS = [(641.7, -314.4, 1.84, 'start'), (690, -331, -2.5, 'station'), (741, 7, 1.48, 'residential'),
          (638.8, -311.7, 1.84, 'oncheon'), (357.8, 272.3, 1.63, 'bridge'), (690, -331, -2.5, 'plaza'),
          (562, -177, 1.0, 'market'), (802, -366, 0.5, 'oncheonjang'), (266, -876, 2.94, 'eouijeong')]
OPS_SCAN = """([x, y, a]) => {
  const out = {};
  for (let n = 0; n < 2; n++) for (let v = 0; v < 3; v++) {
    OD.S.night = !!n; OD.setView([0, 2, 1][v]); OD.placeCar(x, y, a); for (let i = 0; i < 30; i++) OD.step(1/60); OD.render();
    out[(n ? 'night' : 'day') + '_v' + [0, 2, 1][v]] = OD.G.ops.length;
  }
  OD.S.night = false; OD.setView(0);
  return out;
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
        await pg.evaluate("localStorage.clear()"); await pg.reload(); await pg.wait_for_timeout(600)
        await pg.screenshot(path=SH + "real_r4_start.png")
        check(len(errs) == 0, "start loads with zero page/console errors (%s)" % errs[:2])

        # op peak across 9 points x 3 views x day/night
        peak = 0; where = None
        for (x, y, a, nm) in POINTS:
            res = await pg.evaluate(OPS_SCAN, [x, y, a])
            for k, v in res.items():
                if v > peak: peak = v; where = nm + " " + k
        check(peak < 5400, "1280x720 op peak over 9 points x 3 views x day/night under 5400 (max %d at %s)" % (peak, where))
        await pg.evaluate("OD.startGame('free');")

        # 1.2 station sign at the two reported angles
        for nm, (x, y, a) in [("a", (789.9, -473.7, -1.44)), ("b", (700, -380, -1.8))]:
            await pg.evaluate("OD.startGame('free'); OD.setView(0); OD.placeCar(%f,%f,%f)" % (x, y, a)); await pg.wait_for_timeout(350)
            await pg.screenshot(path=SH + ("real_r4_station_sign_%s.png" % nm))
            r = await pg.evaluate("""(()=>{ const ops=OD.G.ops; let li=-1, hi=-1; ops.forEach((o,i)=>{ if(o.k===4 && o.s==='온양온천역') li=i; }); for(let i=0;i<ops.length;i++){ const o=ops[i]; if(o.k===0 && o.p && o.p.length===8 && (o.c==='#15171b'||o.c==='#0f1116')) { hi=i; break; } } return {li, hi, n:ops.length}; })()""")
            check(r["li"] > 0 and r["hi"] > r["li"] and r["hi"] - r["li"] <= 14, "station sign is the last world op at angle %s (label %d, hood %d)" % (nm, r["li"], r["hi"]))

        # 1.3 residential sliver spot + two similar tight spots
        for nm, (x, y, a) in [("", (741, 7, 1.48)), ("_b", (1155.9, -13.3, 1.88)), ("_c", (378.3, -18.1, 0.35))]:
            await pg.evaluate("OD.startGame('free'); OD.setView(0); OD.placeCar(%f,%f,%f)" % (x, y, a)); await pg.wait_for_timeout(350)
            await pg.screenshot(path=SH + ("real_r4_residential%s.png" % nm))
            st = await pg.evaluate("OD.subdivStats()")
            check(st["wallEdgeSkip"] >= 2, "edge-on wall pieces skipped at (%s,%s): %d skipped of %d chunks" % (x, y, st["wallEdgeSkip"], st["wallChunks"]))

        # 1.4 result screen: notice cleared and not drawn
        await pg.evaluate("OD.startGame('mission')")
        for i in range(5):
            t = await pg.evaluate("(()=>{const m=OD.S.mission; if(!m||OD.S.state!=='drive') return null; const t=m.targets[m.idx]; return [t.x,t.y];})()")
            if not t: break
            await pg.evaluate("OD.moveCar(%f,%f)" % (t[0], t[1])); await pg.wait_for_timeout(120)
        await pg.wait_for_timeout(200)
        await pg.screenshot(path=SH + "real_r4_result.png")
        rs = await pg.evaluate("({state:OD.S.state, notice:OD.S.notice, t:OD.S.noticeT, q:OD.S.noticeQ.length, ops:OD.G.ops.filter(function(o){return o.k===4 && String(o.s).indexOf('도착')>=0;}).length})")
        check(rs["state"] == "result" and rs["notice"] == "" and rs["t"] == 0 and rs["q"] == 0 and rs["ops"] == 0, "result screen has no leftover notice (%s)" % rs)
        # pause screen: no notice drawn
        await pg.evaluate("OD.startGame('mission'); OD.S.notice='테스트'; OD.S.noticeT=2; OD.setKey('KeyP', true); OD.setKey('KeyP', false);")
        await pg.wait_for_timeout(200)
        pn = await pg.evaluate("OD.S.state + '|' + OD.G.ops.filter(function(o){return o.k===4 && o.s==='테스트';}).length")
        check(pn == "paused|0", "pause screen draws no notice (%s)" % pn)
        await pg.screenshot(path=SH + "real_r4_pause.png")
        await pg.click("#btn-resume"); await pg.wait_for_timeout(150)

        # 1.5 junctions: reported (living x residential), major-major, major-minor; day and night
        j_minor = await pg.evaluate(FIND_JUNC, [["living_street"], ["residential"], [986, 335], 0])
        j_mm = await pg.evaluate(FIND_JUNC, [["primary"], ["primary", "secondary"], [640, -300], 0])
        j_mn = await pg.evaluate(FIND_JUNC, [["primary"], ["residential"], [640, -300], 0])
        print("   junctions:", j_minor, j_mm, j_mn)
        check(j_minor is not None and j_mm is not None and j_mn is not None, "found the reported and two further junctions")
        for nm, j in [("minor", j_minor), ("major_major", j_mm), ("major_minor", j_mn)]:
            if not j: continue
            for night in (0, 1):
                await pg.evaluate("OD.startGame('free'); OD.S.night=%s; OD.setView(0); OD.placeCar(%f,%f,%f)" % ("true" if night else "false", j[2], j[3], j[4]))
                await pg.wait_for_timeout(350)
                await pg.screenshot(path=SH + ("real_r4_junction_%s_%s.png" % (nm, "night" if night else "day")))
                yn = await pg.evaluate(YELLOW_NEAR, [j[0], j[1]])
                # at night the centre line colour differs; daytime checks both yellow centre and white lane lines near the junction point
                check(yn.get("visible") and len(yn.get("near", [])) == 0, "junction %s %s: junction visible and no centre/lane line drawn across it (%s)" % (nm, "night" if night else "day", {k: yn.get(k) for k in ("visible", "px", "py")} if not yn.get("near") else yn.get("near")[:2]))
            # gap data at this crossing
            g = await pg.evaluate("""(function(){ const R = OD.M.roads; let hit = 0; for (let i = 0; i < R.length; i++) { const g = OD.roadGaps(i); for (const seg of g) if (seg.length) hit++; } return hit; })()""")
        await pg.evaluate("OD.S.night = false;")

        # 1.6 + 3a cockpit view: lower-left speed box hidden on desktop
        await pg.evaluate("OD.startGame('free'); OD.setView(2); OD.placeCar(641.7, -314.4, 1.84); OD.S.car.v = 0;"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r4_cockpit_day.png")
        nkm = await pg.evaluate("OD.G.ops.filter(function(o){return o.k===4 && o.s==='km/h';}).length")
        check(nkm == 1, "desktop cockpit draws only the gauge km/h label, no lower-left speed box (%d)" % nkm)
        await pg.evaluate("OD.setView(0)")

        # 1.6 traffic: a car stops behind the player (10 s real time), then resumes when the player leaves
        await pg.evaluate("""(()=>{ OD.startGame('free'); const T = OD.trafficList(); let tc = null;
          for (const t of T) { if (t.r.trLen > 120 && t.turn <= 0 && !(t.blend > 0) && t.v > 2) { tc = t; break; } }
          const sn = Math.sin(tc.a), cs = Math.cos(tc.a); OD.placeCar(tc.x + sn*30, tc.y + cs*30, tc.a); OD.S.car.v = 0; window.__tc = tc.i; })()""")
        await pg.wait_for_timeout(9500)
        st = await pg.evaluate("""(()=>{ const tc = OD.trafficList()[window.__tc]; const dx = OD.S.car.x - tc.x, dy = OD.S.car.y - tc.y;
          const sn = Math.sin(tc.a), cs = Math.cos(tc.a); return {d: Math.hypot(dx, dy), v: tc.v, ahead: dx*sn + dy*cs, side: Math.abs(dx*cs - dy*sn), notice: OD.S.notice}; })()""")
        check(st["v"] < 0.05 and st["d"] > 6.5 and st["d"] < 10, "traffic car stops behind the player with a safe gap after 9.5 s (d=%.2f m, v=%.2f)" % (st["d"], st["v"]))
        # turn the player around to show the car waiting behind, hood view
        await pg.evaluate("""(()=>{ const tc = OD.trafficList()[window.__tc]; OD.placeCar(OD.S.car.x, OD.S.car.y, tc.a + Math.PI); OD.setView(0); })()""")
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH + "real_r4_traffic_stopped.png")
        st2 = await pg.evaluate("(()=>{ const tc = OD.trafficList()[window.__tc]; return {v: tc.v, d: Math.hypot(OD.S.car.x - tc.x, OD.S.car.y - tc.y), notice: OD.S.notice}; })()")
        check(st2["v"] < 0.05 and st2["d"] > 6.5, "it stays stopped while the player faces it (d=%.2f, v=%.2f)" % (st2["d"], st2["v"]))
        # move the player far away -> the car resumes
        await pg.evaluate("(()=>{ const tc = OD.trafficList()[window.__tc]; OD.placeCar(tc.x - 420, tc.y, 0); })()")
        await pg.wait_for_timeout(2500)
        st3 = await pg.evaluate("(()=>{ const tc = OD.trafficList()[window.__tc]; return {v: tc.v}; })()")
        check(st3["v"] > 2.0, "it resumes after the way is clear (v=%.2f m/s)" % st3["v"])

        # side contact: place the player beside a moving car and drive
        await pg.evaluate("""(()=>{ OD.startGame('free'); const T = OD.trafficList(); let tc = null;
          for (const t of T) { if (t.v > 3 && t.turn <= 0) { tc = t; break; } }
          const sn = Math.sin(tc.a), cs = Math.cos(tc.a); OD.placeCar(tc.x + cs*1.3, tc.y - sn*1.3, tc.a); OD.S.car.v = 8; OD.setView(1); window.__tc2 = tc.i; })()""")
        await pg.wait_for_timeout(120)
        await pg.screenshot(path=SH + "real_r4_traffic_contact.png")
        sc = await pg.evaluate("""(()=>{ const tc = OD.trafficList()[window.__tc2]; const dx = OD.S.car.x - tc.x, dy = OD.S.car.y - tc.y; const sn = Math.sin(tc.a), cs = Math.cos(tc.a);
          const lv = dx*sn + dy*cs, lu = dx*cs - dy*sn; const cu = Math.max(-0.9, Math.min(0.9, lu)), cv = Math.max(-2.15, Math.min(2.15, lv));
          return {overlap: 1.15 - Math.hypot(lu - cu, lv - cv), lu: lu, lv: lv, notice: OD.S.notice, v: OD.S.car.v}; })()""")
        check(sc["overlap"] <= 0.02 and abs(sc["lu"]) >= 1.9, "side contact pushed the player out (side %.2f m, overlap %.3f)" % (sc["lu"], sc["overlap"]))
        check("차와 충돌" in sc["notice"], "side contact shows the collision notice (%r)" % sc["notice"])
        await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH + "real_r4_traffic_contact2.png")

        ops = await pg.evaluate("OD.G.ops.length")
        print("   desktop last frame ops:", ops)
        check(ops < 6000, "desktop frame ops under 6000 (%d)" % ops)
        check(len(errs) == 0, "desktop: zero page/console errors (%s)" % errs[:3])
        await ctx.close()

        # ================= phone 390x844 touch =================
        print("== phone 390x844 touch ==")
        ctxp = await b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pgp = await ctxp.new_page(); perrs = []
        pgp.on("pageerror", lambda e: perrs.append("PAGEERR " + str(e)[:160]))
        pgp.on("console", lambda m: perrs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pgp.goto(URL); await pgp.wait_for_timeout(600)
        await pgp.evaluate("localStorage.clear()"); await pgp.reload(); await pgp.wait_for_timeout(600)
        await pgp.tap("#btn-free"); await pgp.wait_for_timeout(250)
        await pgp.evaluate("OD.setView(2); OD.placeCar(641.7, -314.4, 1.84);"); await pgp.wait_for_timeout(350)
        codes = {x["code"]: x for x in await pgp.evaluate("OD.S.touchBtns")}
        check(all(k in codes for k in ["Pause", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]), "phone touch layout has all buttons")
        async def pointer(pg_, codes_, kind, pid, code):
            x, y = codes_[code]["x"], codes_[code]["y"]
            await pg_.evaluate("""([kind,pid,x,y]) => { const cv=document.getElementById('cv'); const ev=new PointerEvent(kind, {pointerId:pid, pointerType:'touch', clientX:x, clientY:y, buttons: kind==='pointerup'||kind==='pointercancel'?0:1, bubbles:true, cancelable:true}); cv.dispatchEvent(ev); }""", [kind, pid, x, y])
        await pointer(pgp, codes, "pointerdown", 11, "ArrowUp"); await pgp.wait_for_timeout(1300)
        km = await pgp.evaluate("({kmh: Math.abs(OD.S.car.v)*3.6, kmhl: OD.G.ops.filter(function(o){return o.k===4 && o.s==='km/h';}).length})")
        await pgp.screenshot(path=SH + "real_r4_phone_cockpit.png")
        check(km["kmh"] > 10 and km["kmhl"] == 2, "phone portrait cockpit drives (%s km/h) and keeps the speed box (%d km/h labels)" % (round(km["kmh"], 1), km["kmhl"]))
        await pointer(pgp, codes, "pointerup", 11, "ArrowUp"); await pgp.wait_for_timeout(120)
        check(len(perrs) == 0, "phone: zero page/console errors (%s)" % perrs[:3])
        await ctxp.close()

        # ================= phone landscape 844x390 touch =================
        print("== phone landscape 844x390 touch ==")
        ctxl = await b.new_context(viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pgl = await ctxl.new_page(); lerrs = []
        pgl.on("pageerror", lambda e: lerrs.append("PAGEERR " + str(e)[:160]))
        pgl.on("console", lambda m: lerrs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pgl.goto(URL); await pgl.wait_for_timeout(600)
        await pgl.evaluate("localStorage.clear()"); await pgl.reload(); await pgl.wait_for_timeout(600)
        await pgl.tap("#btn-free"); await pgl.wait_for_timeout(300)
        await pgl.screenshot(path=SH + "real_r4_land_hood.png")
        btns = await pgl.evaluate("OD.S.touchBtns")
        codesL = {x["code"]: x for x in btns}
        check(all(k in codesL for k in ["Pause", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]), "landscape touch buttons present (%s)" % list(codesL.keys()))
        over = [x["code"] for x in btns if x["x"] + x["r"] > 844 * 0.5 - 70 and x["x"] - x["r"] < 844 * 0.5 + 70 and x["y"] + x["r"] > 390 * 0.44]
        check(over == [], "landscape: no touch button covers the road centre (%s)" % over)
        check(all(x["x"] - x["r"] >= 0 and x["x"] + x["r"] <= 844 and x["y"] - x["r"] >= 0 and x["y"] + x["r"] <= 390 for x in btns), "landscape: all buttons inside the viewport")
        await pgl.evaluate("OD.setView(2)"); await pgl.wait_for_timeout(300)
        kml = await pgl.evaluate("({n: OD.G.ops.filter(function(o){return o.k===4 && o.s==='km/h';}).map(function(o){return Math.round(o.size*10)/10;})})")
        await pgl.screenshot(path=SH + "real_r4_land_cockpit.png")
        check(len(kml["n"]) >= 2 and max(kml["n"]) >= 7.5, "landscape cockpit gauges sized by larger of width/height scales (km/h px %s)" % kml["n"])
        # every touch button works at 844x390
        await pgl.evaluate("OD.setView(0); OD.placeCar(641.7, -314.4, 1.84); OD.S.car.v = 0;")
        await pointer(pgl, codesL, "pointerdown", 21, "ArrowUp"); await pgl.wait_for_timeout(900)
        stL = await pgl.evaluate("({kmh: Math.abs(OD.S.car.v)*3.6, keys: OD.S.keys})")
        check(stL["kmh"] > 8, "landscape gas button accelerates (%s km/h)" % round(stL["kmh"], 1))
        await pointer(pgl, codesL, "pointerdown", 22, "ArrowLeft"); await pgl.wait_for_timeout(300)
        await pointer(pgl, codesL, "pointerdown", 23, "Space"); await pgl.wait_for_timeout(200)
        k3 = await pgl.evaluate("OD.S.keys")
        check(k3.get("ArrowLeft") and k3.get("Space") and k3.get("ArrowUp"), "landscape: gas + steer + handbrake held together (%s)" % {k: v for k, v in k3.items() if v})
        await pointer(pgl, codesL, "pointerup", 23, "Space"); await pointer(pgl, codesL, "pointerup", 22, "ArrowLeft")
        await pointer(pgl, codesL, "pointerdown", 24, "ArrowDown"); await pgl.wait_for_timeout(150)
        check((await pgl.evaluate("OD.S.keys")).get("ArrowDown") and not (await pgl.evaluate("OD.S.keys")).get("ArrowLeft"), "landscape: brake button works")
        await pointer(pgl, codesL, "pointerup", 24, "ArrowDown"); await pointer(pgl, codesL, "pointerup", 21, "ArrowUp"); await pgl.wait_for_timeout(120)
        await pointer(pgl, codesL, "pointerdown", 25, "Pause"); await pgl.wait_for_timeout(200)
        check(await pgl.evaluate("OD.S.state") == "paused", "landscape pause button pauses")
        await pgl.screenshot(path=SH + "real_r4_land_pause.png")
        await pgl.tap("#btn-resume"); await pgl.wait_for_timeout(200)
        check(await pgl.evaluate("OD.S.state") == "drive", "landscape resume returns to driving")
        check(len(lerrs) == 0, "landscape: zero page/console errors (%s)" % lerrs[:3])
        await ctxl.close()

        await b.close()
    print()
    if FAIL:
        print("FAILED: %d" % len(FAIL))
        for f in FAIL:
            print("  -", f)
        sys.exit(1)
    print("REAL R4 VERIFICATION PASSED")

asyncio.run(main())

#!/usr/bin/env python3
"""Round-5 real-browser verification (headless Chrome): 1280x720, 390x844 touch, 844x390 touch.
Checks the sidewalk/plaza/park pedestrians (counts by day and night, draw distance, night subset, car-overlap skip,
op budget) and writes shots/real_r5_*.png."""
import asyncio, os, json, sys, math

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

# viewpoints: (x, y, heading, name)
PLAZA = (650, -356, 3.10, "station_plaza")
PLAZA_CHASE = (652, -350, 3.10, "station_plaza_chase")
PLAZA_WIDE = (668, -352, -2.35, "station_plaza_wide")   # forecourt looking west across the plaza toward the station
SHOP = (711.0, -293, 0.28, "shop_street")
SHOP_NIGHT = (714.5, -281, 0.28, "shop_street_night")
POINTS = [
    (641.7, -314.4, 1.84, "start"), PLAZA, PLAZA_CHASE, PLAZA_WIDE, SHOP, SHOP_NIGHT,
    (690, -331, -2.5, "station"), (741, 7, 1.48, "residential"), (802, -366, 0.5, "oncheonjang"),
    (562, -177, 1.0, "market"), (266, -876, 2.94, "eouijeong"), (357.8, 272.3, 1.63, "bridge"),
]
OPS_SCAN = """([x, y, a]) => {
  const out = {};
  for (let n = 0; n < 2; n++) for (let v = 0; v < 3; v++) {
    OD.S.night = !!n; OD.setView([0, 2, 1][v]); OD.placeCar(x, y, a); OD.S.car.v = 0;
    for (let i = 0; i < 20; i++) OD.step(1/60); OD.render();
    out[(n ? 'night' : 'day') + '_v' + [0, 2, 1][v]] = { ops: OD.G.ops.length, drawn: OD.pedStats().drawn };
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
        await pg.goto(URL); await pg.wait_for_timeout(700)
        await pg.evaluate("localStorage.clear()"); await pg.reload(); await pg.wait_for_timeout(700)
        await pg.screenshot(path=SH + "real_r5_start.png")
        check(len(errs) == 0, "start loads with zero page/console errors (%s)" % errs[:2])

        st = await pg.evaluate("OD.pedStats()")
        print("   pedStats:", st)
        check(40 <= st["people"] <= 70, "40-70 pedestrians exist in the world (%d)" % st["people"])
        check(st["night"] * 2 == st["people"] or abs(st["night"] - st["people"] / 2) <= 1, "half of them are out at night (day %d, night %d)" % (st["day"], st["night"]))
        z = st["peopleByZone"]
        check(z["sidewalk"] > 0 and z["plaza"] > 0 and z["park"] > 0 and z["square"] > 0, "people on sidewalks, plaza, park paths and the landmark squares (%s)" % z)

        # op peak across viewpoints x 3 views x day/night
        peak = 0; where = None; drawnDayPlaza = 0; drawnNightPlaza = 0; totDay = 0; totNight = 0
        for (x, y, a, nm) in POINTS:
            res = await pg.evaluate(OPS_SCAN, [x, y, a])
            for k, v in res.items():
                if v["ops"] > peak: peak = v["ops"]; where = nm + " " + k
                if k.endswith("_v0"): totDay += v["drawn"] if k.startswith("day") else 0; totNight += v["drawn"] if k.startswith("night") else 0
                if nm == "station_plaza" and k == "day_v0": drawnDayPlaza = v["drawn"]
                if nm == "station_plaza" and k == "night_v0": drawnNightPlaza = v["drawn"]
        check(peak <= 5600, "1280x720 op peak over %d viewpoints x 3 views x day/night <= 5600 (max %d at %s)" % (len(POINTS), peak, where))
        check(drawnDayPlaza >= 4, "plaza hood view draws people in daytime (%d people)" % drawnDayPlaza)
        check(0 < drawnNightPlaza <= drawnDayPlaza * 0.75, "night plaza draws fewer (day %d, night %d)" % (drawnDayPlaza, drawnNightPlaza))
        ratio = totNight / max(1, totDay)
        check(0.35 <= ratio <= 0.65, "across %d viewpoints the night crowd is about half the daytime crowd (%d vs %d, %.2f)" % (len(POINTS), totNight, totDay, ratio))

        # screenshots: hood / cockpit / chase, day and night, plaza and shop street
        # positions are chosen relative to a real pedestrian so someone is always in frame
        PICK = """([kind, back]) => {
          const P = OD.pedestrians(); const bk = back || 17;
          if (kind === 'plaza_day' || kind === 'plaza_night') {
            const list = P.filter(p => p.zone === 'plaza' && (kind === 'plaza_day' || p.night));
            let best = null, bd = 1e9;
            for (const p of list) { const d = Math.hypot(p.x - 650, p.y + 372); if (d < bd) { bd = d; best = p; } }
            const cx = best.x + 1.2, cy = best.y + bk;
            return [cx, cy, Math.atan2(best.x - cx, best.y - cy), best.i];
          }
          // shop street: nearest sidewalk pedestrian to (715, -266), camera on the carriageway centre line behind them
          const list = P.filter(p => p.zone === 'sidewalk' && (kind === 'shop_day' || p.night));
          let best = null, bd = 1e9;
          for (const p of list) { const d = Math.hypot(p.x - 715, p.y + 266); if (d < bd) { bd = d; best = p; } }
          let q = null, qd = 1e9, dirx = 0, diry = 0;
          for (const r of OD.M.roads) {
            if (r.w < 6 || r.c === 'service' || r.c === 'track' || r.c === 'pedestrian') continue;
            const pts = r.p;
            for (let i = 0; i + 3 < pts.length; i += 2) {
              const x1 = pts[i], y1 = pts[i + 1], x2 = pts[i + 2], y2 = pts[i + 3];
              const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
              const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((best.x - x1) * dx + (best.y - y1) * dy) / l2)) : 0;
              const px = x1 + dx * t, py = y1 + dy * t, d = Math.hypot(best.x - px, best.y - py);
              if (d < qd) { qd = d; q = [px, py]; const l = Math.sqrt(l2) || 1; dirx = dx / l; diry = dy / l; }
            }
          }
          // pick the road direction whose backward side keeps the camera closer to the person's approach
          const tx = best.x - q[0], ty = best.y - q[1];
          const sgn = (tx * dirx + ty * diry) >= 0 ? 1 : -1;
          const hx = dirx * sgn, hy = diry * sgn;
          const cx = q[0] - hx * bk, cy = q[1] - hy * bk;
          return [cx, cy, Math.atan2(hx, hy), best.i];
        }"""
        async def shot(name, kind, view=0, night=False, back=17):
            x, y, a, who = await pg.evaluate(PICK, [kind, back])
            await pg.evaluate("OD.startGame('free'); OD.resetPedestrians(); OD.S.night=%s; OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % ("true" if night else "false", view, x, y, a))
            await pg.wait_for_timeout(320)
            await pg.screenshot(path=SH + name + ".png")
            r = await pg.evaluate("({ops: OD.G.ops.length, drawn: OD.pedStats().drawn})")
            r["who"] = who
            return r
        r = await shot("real_r5_station_plaza", "plaza_day", view=0)
        check(r["drawn"] >= 2 and r["ops"] < 6000, "station plaza close hood day: %d people drawn, %d ops" % (r["drawn"], r["ops"]))
        await shot("real_r5_station_plaza_cockpit", "plaza_day", view=2)
        await shot("real_r5_station_plaza_chase", "plaza_day", view=1, back=23)
        await shot("real_r5_station_plaza_night", "plaza_night", view=0, night=True)
        await shot("real_r5_station_plaza_night_cockpit", "plaza_night", view=2, night=True)
        await shot("real_r5_station_plaza_night_chase", "plaza_night", view=1, night=True, back=23)
        # wide forecourt framing (fixed point): several people across the plaza in front of the station
        async def wide_shot(name, view=0, night=False, back=0.0):
            x, y, a = PLAZA_WIDE[0] + math.sin(PLAZA_WIDE[2]) * back, PLAZA_WIDE[1] + math.cos(PLAZA_WIDE[2]) * back, PLAZA_WIDE[2]
            await pg.evaluate("OD.startGame('free'); OD.resetPedestrians(); OD.S.night=%s; OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % ("true" if night else "false", view, x, y, a))
            await pg.wait_for_timeout(320)
            await pg.screenshot(path=SH + name + ".png")
            return await pg.evaluate("({ops: OD.G.ops.length, drawn: OD.pedStats().drawn})")
        rw = await wide_shot("real_r5_station_forecourt", view=0)
        check(rw["drawn"] >= 5, "station forecourt wide hood day draws several people (%d people, %d ops)" % (rw["drawn"], rw["ops"]))
        await wide_shot("real_r5_station_forecourt_cockpit", view=2)
        await wide_shot("real_r5_station_forecourt_chase", view=1, back=6.3)
        await wide_shot("real_r5_station_forecourt_night", view=0, night=True)
        await wide_shot("real_r5_station_forecourt_night_cockpit", view=2, night=True)
        await wide_shot("real_r5_station_forecourt_night_chase", view=1, night=True, back=6.3)
        # shop street (충무로): camera on the carriageway looking along the road past sidewalk pedestrians
        async def fixed_shot(name, x, y, a, view=0, night=False, back=0.0):
            xx, yy = x + math.sin(a) * back, y + math.cos(a) * back
            await pg.evaluate("OD.startGame('free'); OD.resetPedestrians(); OD.S.night=%s; OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % ("true" if night else "false", view, xx, yy, a))
            await pg.wait_for_timeout(320)
            await pg.screenshot(path=SH + name + ".png")
            return await pg.evaluate("({ops: OD.G.ops.length, drawn: OD.pedStats().drawn})")
        r2 = await shot("real_r5_shop_street", "shop_day", view=0, back=15)
        check(r2["drawn"] >= 1, "shop street hood day: %d people drawn" % r2["drawn"])
        await shot("real_r5_shop_street_cockpit", "shop_day", view=2, back=15)
        await shot("real_r5_shop_street_chase", "shop_day", view=1, back=21)
        r3 = await shot("real_r5_shop_street_night", "shop_night", view=0, night=True, back=15)
        check(r3["drawn"] >= 1, "shop street night: %d people drawn" % r3["drawn"])
        await shot("real_r5_shop_street_night_cockpit", "shop_night", view=2, night=True, back=15)
        await shot("real_r5_shop_street_night_chase", "shop_night", view=1, night=True, back=21)

        # behaviour checks in the real page: walking, draw distance, night subset, car overlap skip
        beh = await pg.evaluate("""(() => {
          OD.startGame('free'); OD.S.night = false; OD.setView(0); OD.placeCar(650, -356, 3.10); OD.S.car.v = 0;
          const dd = OD.pedDrawDist();
          const before = OD.pedestrians();
          let moved = 0, minMove = 1e9;
          const walked = before.map(() => 0); let prev = before;
          for (let s2 = 0; s2 < 120; s2++) {
            OD.step(1/60);
            const cur = OD.pedestrians();
            for (let i = 0; i < cur.length; i++) walked[i] += Math.hypot(cur[i].x - prev[i].x, cur[i].y - prev[i].y);
            prev = cur;
          }
          for (let i = 0; i < before.length; i++) { if (walked[i] > 0.5) moved++; if (walked[i] < minMove) minMove = walked[i]; }
          OD.render();
          const drawn = OD.pedestrians().filter(p => p.drawn);
          const farDrawn = drawn.filter(p => Math.hypot(p.x - 650, p.y + 356) > dd + 0.01).length;
          const dayN = drawn.length;
          const target = OD.pedestrians().filter(p => p.zone === 'plaza')[0];
          OD.placeCar(target.x, target.y, 0); OD.render();
          const selfDrawn = OD.pedestrians().filter(p => p.i === target.i && p.drawn).length;
          OD.S.night = true; OD.placeCar(650, -356, 3.10); OD.render();
          const nightP = OD.pedestrians().filter(p => p.drawn);
          const wrong = nightP.filter(p => !p.night).length;
          OD.S.night = false;
          return {moved, minMove, dayDrawn: dayN, nightDrawn: nightP.length, farDrawn, wrong, selfDrawn, dd};
        })()""")
        print("   behaviour:", beh)
        check(beh["moved"] == st["people"] and beh["minMove"] > 0.5, "after 2 s every pedestrian has walked on foot (min %.2f m)" % beh["minMove"])
        check(beh["farDrawn"] == 0, "no person is drawn beyond the draw distance (%d m)" % beh["dd"])
        check(beh["nightDrawn"] <= beh["dayDrawn"] * 0.8 and beh["wrong"] == 0, "night draws only the night subset (day %d, night %d, non-night drawn %d)" % (beh["dayDrawn"], beh["nightDrawn"], beh["wrong"]))
        check(beh["selfDrawn"] == 0, "a person overlapped by the car is not drawn (person %d)" % 0)

        # real keyboard drive past the plaza: 2.5 s of ArrowUp, no errors, people still valid
        await pg.evaluate("OD.startGame('free'); OD.S.night=false; OD.setView(0); OD.placeCar(650,-356,3.10);")
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(1200); await pg.keyboard.up("ArrowUp")
        await pg.wait_for_timeout(200)
        dr = await pg.evaluate("({v: Math.abs(OD.S.car.v)*3.6, ops: OD.G.ops.length, bad: OD.pedestrians().filter(function(p){ var c=OD.pedClassify(p.x,p.y); return ['sidewalk','plaza','park','square'].indexOf(c)<0; }).length})")
        check(dr["v"] > 15 and dr["bad"] == 0 and dr["ops"] < 6000, "driving through the plaza area: %.1f km/h, %d ops, %d pedestrians off walkable ground" % (dr["v"], dr["ops"], dr["bad"]))
        check(len(errs) == 0, "desktop: zero page/console errors (%s)" % errs[:3])
        await ctx.close()

        # ================= phone 390x844 touch =================
        print("== phone 390x844 touch ==")
        ctxp = await b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pgp = await ctxp.new_page(); perrs = []
        pgp.on("pageerror", lambda e: perrs.append("PAGEERR " + str(e)[:160]))
        pgp.on("console", lambda m: perrs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pgp.goto(URL); await pgp.wait_for_timeout(700)
        await pgp.evaluate("localStorage.clear()"); await pgp.reload(); await pgp.wait_for_timeout(700)
        await pgp.tap("#btn-free"); await pgp.wait_for_timeout(250)
        px, py, pa, _ = await pgp.evaluate(PICK, ["plaza_day", 9])
        await pgp.evaluate("OD.S.night=false; OD.setView(0); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % (px, py, pa))
        await pgp.wait_for_timeout(350)
        await pgp.screenshot(path=SH + "real_r5_phone.png")
        ph = await pgp.evaluate("({drawn: OD.pedStats().drawn, ops: OD.G.ops.length, touch: OD.S.touch})")
        check(ph["drawn"] >= 1 and ph["ops"] < 6000 and ph["touch"] is True, "phone portrait plaza hood: %d people drawn, %d ops, touch=%s" % (ph["drawn"], ph["ops"], ph["touch"]))
        await pgp.evaluate("OD.setView(2); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % (px, py, pa))
        await pgp.wait_for_timeout(320)
        await pgp.screenshot(path=SH + "real_r5_phone_cockpit.png")
        await pgp.evaluate("OD.setView(0); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % (PLAZA_WIDE[0], PLAZA_WIDE[1], PLAZA_WIDE[2]))
        await pgp.wait_for_timeout(320)
        await pgp.screenshot(path=SH + "real_r5_phone_forecourt.png")
        sx, sy, sa, _ = await pgp.evaluate(PICK, ["shop_day", 12])
        await pgp.evaluate("OD.setView(0); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % (sx, sy, sa))
        await pgp.wait_for_timeout(320)
        await pgp.screenshot(path=SH + "real_r5_phone_shop.png")
        codes = {x["code"]: x for x in await pgp.evaluate("OD.S.touchBtns")}
        check(all(k in codes for k in ["Pause", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]), "phone touch buttons present")
        check(len(perrs) == 0, "phone: zero page/console errors (%s)" % perrs[:3])
        await ctxp.close()

        # ================= phone landscape 844x390 touch =================
        print("== phone landscape 844x390 touch ==")
        ctxl = await b.new_context(viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pgl = await ctxl.new_page(); lerrs = []
        pgl.on("pageerror", lambda e: lerrs.append("PAGEERR " + str(e)[:160]))
        pgl.on("console", lambda m: lerrs.append("CONSOLE " + m.type + ": " + m.text[:160]) if m.type == "error" else None)
        await pgl.goto(URL); await pgl.wait_for_timeout(700)
        await pgl.evaluate("localStorage.clear()"); await pgl.reload(); await pgl.wait_for_timeout(700)
        await pgl.tap("#btn-free"); await pgl.wait_for_timeout(300)
        lx, ly, la, _ = await pgl.evaluate(PICK, ["plaza_day", 17])
        await pgl.evaluate("OD.S.night=false; OD.setView(0); OD.placeCar(%r,%r,%r); OD.S.car.v=0;" % (PLAZA_WIDE[0], PLAZA_WIDE[1], PLAZA_WIDE[2]))
        await pgl.wait_for_timeout(350)
        await pgl.screenshot(path=SH + "real_r5_land.png")
        lh = await pgl.evaluate("({drawn: OD.pedStats().drawn, ops: OD.G.ops.length})")
        check(lh["drawn"] >= 3 and lh["ops"] < 6000, "landscape phone plaza hood: %d people drawn, %d ops" % (lh["drawn"], lh["ops"]))
        check(len(lerrs) == 0, "landscape: zero page/console errors (%s)" % lerrs[:3])
        await ctxl.close()

        await b.close()
    print()
    if FAIL:
        print("FAILED: %d" % len(FAIL))
        for f in FAIL:
            print("  -", f)
        sys.exit(1)
    print("REAL R5 VERIFICATION PASSED")

asyncio.run(main())

#!/usr/bin/env python3
"""Real-browser verification with headless Chrome (Playwright).
Usage: python3 tools/real_check.py [--file /path/to/page.html] [--tag dev]
Saves real_*.png shots into shots/ and prints console/errors + measurements."""
import argparse, asyncio, json, os, sys

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'shots')


async def run(file_path, tag):
    from playwright.async_api import async_playwright
    url = "file://" + os.path.abspath(file_path)
    results = {"console": [], "errors": [], "checks": []}
    os.makedirs(SHOTS, exist_ok=True)

    def check(cond, msg):
        results["checks"].append((bool(cond), msg))
        print(("  ok   " if cond else "  FAIL ") + msg)

    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=["--allow-file-access-from-files"])
        ctx = await b.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
        pg = await ctx.new_page()
        pg.on("console", lambda m: results["console"].append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: results["errors"].append(str(e)))
        await pg.goto(url)
        await pg.wait_for_timeout(700)
        await pg.screenshot(path=os.path.join(SHOTS, f"real_{tag}_start.png"))
        check(await pg.evaluate("OD && OD.S.state === 'start'"), "start screen state")
        check(await pg.evaluate("document.documentElement.hasAttribute('data-wide')"), "wide layout attribute set (1280x720)")

        # start by click
        await pg.click("#btn-free")
        await pg.wait_for_timeout(200)
        check(await pg.evaluate("OD.S.state === 'drive' && OD.S.mode === 'free'"), "free drive starts by click")

        # drive with W held 2.5s
        x0, y0 = await pg.evaluate("[OD.S.car.x, OD.S.car.y]")
        await pg.keyboard.down("ArrowUp")
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path=os.path.join(SHOTS, f"real_{tag}_driving.png"))
        await pg.keyboard.up("ArrowUp")
        x1, y1, v1 = await pg.evaluate("[OD.S.car.x, OD.S.car.y, Math.abs(OD.S.car.v)*3.6]")
        moved = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
        check(moved > 15 and v1 > 25, "driving moves car (%.1f m, %.1f km/h)" % (moved, v1))

        # steer left while moving
        a0 = await pg.evaluate("OD.S.car.a")
        await pg.keyboard.down("ArrowUp"); await pg.keyboard.down("ArrowLeft")
        await pg.wait_for_timeout(700)
        await pg.keyboard.up("ArrowLeft"); await pg.keyboard.up("ArrowUp")
        a1 = await pg.evaluate("OD.S.car.a")
        check(abs(a1 - a0) > 0.05, "steering changes heading (%.3f -> %.3f)" % (a0, a1))

        # view toggle (C) -> chase view
        await pg.keyboard.press("KeyC")
        await pg.wait_for_timeout(150)
        check(await pg.evaluate("OD.S.view === 1"), "C toggles chase view")
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(900); await pg.keyboard.up("ArrowUp")
        await pg.screenshot(path=os.path.join(SHOTS, f"real_{tag}_chase.png"))
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(100)

        # minimap toggle (M)
        await pg.keyboard.press("KeyM"); await pg.wait_for_timeout(100)
        check(await pg.evaluate("OD.S.minimap === false"), "M toggles minimap off")
        await pg.keyboard.press("KeyM"); await pg.wait_for_timeout(100)

        # night toggle (N)
        await pg.keyboard.press("KeyN"); await pg.wait_for_timeout(200)
        check(await pg.evaluate("OD.S.night === true"), "N toggles night")
        await pg.screenshot(path=os.path.join(SHOTS, f"real_{tag}_night.png"))
        await pg.keyboard.press("KeyN"); await pg.wait_for_timeout(100)

        # reset (R) -> back on road, speed 0
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(800); await pg.keyboard.up("ArrowUp")
        await pg.keyboard.press("KeyR"); await pg.wait_for_timeout(150)
        rr = await pg.evaluate("[OD.S.car.v, OD.onRoad(OD.S.car.x, OD.S.car.y)]")
        check(abs(rr[0]) < 0.01 and rr[1], "R resets to last road point (v=%s onRoad=%s)" % (rr[0], rr[1]))

        # pause (Escape) and resume
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(150)
        check(await pg.evaluate("OD.S.state === 'paused'"), "Escape pauses")
        await pg.screenshot(path=os.path.join(SHOTS, f"real_{tag}_pause.png"))
        await pg.click("#btn-resume"); await pg.wait_for_timeout(150)
        check(await pg.evaluate("OD.S.state === 'drive'"), "resume button works")

        # mission mode via quit -> mission button
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(100)
        await pg.click("#btn-quit"); await pg.wait_for_timeout(150)
        await pg.click("#btn-mission"); await pg.wait_for_timeout(250)
        ms = await pg.evaluate("OD.S.mode==='mission' && OD.S.mission ? OD.S.mission.targets.length : 0")
        check(ms == 5, "mission mode starts with 5 targets (%s)" % ms)
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(1200); await pg.keyboard.up("ArrowUp")
        await pg.screenshot(path=os.path.join(SHOTS, f"real_{tag}_mission.png"))

        # rAF frame count over 2 seconds
        fps = await pg.evaluate("""new Promise(function(res){ var n=0; var t0=performance.now(); function f(){ n++; if(performance.now()-t0<2000) requestAnimationFrame(f); else res(n/2); } requestAnimationFrame(f); })""")
        print("  rAF fps (software rendering lower bound): %.1f" % fps)
        results["fps"] = fps

        # localStorage writes
        ls = await pg.evaluate("JSON.stringify(Object.assign({}, window.localStorage))")
        print("  localStorage:", ls)

        await ctx.close()

        # ---- phone viewport with touch ----
        ctx2 = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg2 = await ctx2.new_page()
        pg2.on("console", lambda m: results["console"].append(f"phone {m.type}: {m.text}") if m.type in ("error", "warning") else None)
        pg2.on("pageerror", lambda e: results["errors"].append("phone: " + str(e)))
        await pg2.goto(url)
        await pg2.wait_for_timeout(700)
        await pg2.screenshot(path=os.path.join(SHOTS, f"real_{tag}_phone_start.png"))
        check(await pg2.evaluate("!document.documentElement.hasAttribute('data-wide')"), "phone layout is not wide")
        check(await pg2.evaluate("OD.S.touch === true"), "touch mode detected")
        await pg2.tap("#btn-free")
        await pg2.wait_for_timeout(250)
        check(await pg2.evaluate("OD.S.state === 'drive'"), "phone: starts by tap")
        btns = await pg2.evaluate("JSON.stringify(OD.S.touchBtns)")
        btns = json.loads(btns)
        gas = [bt for bt in btns if bt["code"] == "ArrowUp"][0]
        # hold gas via pointer events on canvas
        await pg2.mouse.move(gas["x"], gas["y"])
        await pg2.mouse.down()
        await pg2.wait_for_timeout(2000)
        await pg2.screenshot(path=os.path.join(SHOTS, f"real_{tag}_phone_drive.png"))
        v2 = await pg2.evaluate("Math.abs(OD.S.car.v)*3.6")
        await pg2.mouse.up()
        check(v2 > 15, "phone: touch gas button drives (%.1f km/h)" % v2)
        # page width check: no horizontal overflow
        ow = await pg2.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
        check(ow[0] <= ow[1], "phone: no horizontal overflow (%s)" % ow)
        await ctx2.close()
        await b.close()

    print("console:", results["console"][:20])
    print("page errors:", results["errors"][:20])
    bad = [m for ok, m in results["checks"] if not ok]
    if results["errors"] or bad:
        print("FAILED:", bad, results["errors"][:3])
        return 1
    print("REAL BROWSER CHECKS PASSED")
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=os.path.join(ROOT, "onyang-drive.html"))
    ap.add_argument("--tag", default="single")
    a = ap.parse_args()
    sys.exit(asyncio.run(run(a.file, a.tag)))

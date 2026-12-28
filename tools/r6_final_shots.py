#!/usr/bin/env python3
"""Round-6 final showcase shots: SUV front quarter, cockpit (desktop / phone / landscape), arch, and
side-by-side comparison boards with the two reference photos (reference photos stay in attachments/, never in the game)."""
import asyncio, os, sys
from PIL import Image

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.dirname(ROOT)
URL = "file://" + os.path.join(ROOT, "onyang-drive.html")
SH = os.path.join(ROOT, "shots") + "/"
REF_CAR = os.path.join(WS, "attachments", "2026-12-28", "1000000071-ab9b9b20358b41a297df600104be414a.jpg")
REF_COCK = os.path.join(WS, "attachments", "2026-12-28", "1000000070-0bc379dc89bd4aae88d8ddb7cb36f3ae.jpg")

async def main():
    from playwright.async_api import async_playwright
    errs_all = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=["--allow-file-access-from-files"])
        # desktop showcase
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)[:160]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.text[:160]) if m.type == "error" else None)
        await pg.goto(URL); await pg.wait_for_timeout(800)
        await pg.evaluate("localStorage.clear()"); await pg.reload(); await pg.wait_for_timeout(800)
        # 1) SUV front quarter: chase-camera position behind the heading while the view looks back at the car
        await pg.evaluate("""(()=>{ OD.startGame('free'); OD.S.night=false; OD.setView(1); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0;
            var a=OD.S.car.a; OD.S.camYaw = a + Math.PI - 0.34; OD.S.state='paused'; })()""")
        await pg.wait_for_timeout(350)
        await pg.screenshot(path=SH + "r6_car.png")
        car_ops = await pg.evaluate("OD.G.ops.length")
        # 2) cockpit desktop (day) — wait for the mirror pass
        await pg.evaluate("OD.startGame('free'); OD.S.night=false; OD.setView(2); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; for(var i=0;i<30;i++) OD.step(1/60);")
        await pg.wait_for_timeout(700)
        await pg.screenshot(path=SH + "r6_cockpit_desktop.png")
        ck_ops = await pg.evaluate("OD.G.ops.length")
        # steering turned: wheel rotates
        await pg.evaluate("OD.setKey('ArrowRight', true); for(var i=0;i<40;i++) OD.step(1/60); OD.setKey('ArrowRight', false);")
        await pg.wait_for_timeout(350)
        await pg.screenshot(path=SH + "r6_cockpit_turn.png")
        # night cockpit
        await pg.evaluate("OD.S.night=true; OD.setView(2); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.render();")
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH + "r6_cockpit_night.png")
        # 3) arch close view on Oncheon-daero
        await pg.evaluate("OD.startGame('free'); OD.S.night=false; OD.setView(0); OD.placeCar(676.0,-321.4,1.84); OD.S.car.v=0; OD.render();")
        await pg.wait_for_timeout(350)
        await pg.screenshot(path=SH + "r6_arch.png")
        # 4) junction signs close: move right next to a road sign (e point)
        await pg.evaluate("OD.startGame('free'); OD.S.night=false; OD.setView(0); OD.placeCar(627.7,-310.5,1.84); OD.S.car.v=0; OD.render();")
        await pg.wait_for_timeout(350)
        await pg.screenshot(path=SH + "r6_signs_junction.png")
        print("desktop ops: car %d cockpit %d | errors %d" % (car_ops, ck_ops, len(errs)))
        errs_all += errs
        await ctx.close()
        # phone portrait & landscape
        for (w, h, name) in ((390, 844, "phone"), (844, 390, "land")):
            ctxp = await b.new_context(viewport={"width": w, "height": h}, has_touch=True, is_mobile=True, device_scale_factor=2)
            pgp = await ctxp.new_page(); perrs = []
            pgp.on("pageerror", lambda e: perrs.append("PAGEERR " + str(e)[:160]))
            pgp.on("console", lambda m: perrs.append("CONSOLE " + m.text[:160]) if m.type == "error" else None)
            await pgp.goto(URL); await pgp.wait_for_timeout(800)
            await pgp.evaluate("localStorage.clear()"); await pgp.reload(); await pgp.wait_for_timeout(800)
            await pgp.tap("#btn-free"); await pgp.wait_for_timeout(250)
            await pgp.evaluate("OD.S.night=false; OD.setView(2); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; for(var i=0;i<20;i++) OD.step(1/60);")
            await pgp.wait_for_timeout(650)
            await pgp.screenshot(path=SH + "r6_cockpit_%s.png" % name)
            ops = await pgp.evaluate("OD.G.ops.length")
            print("%s cockpit ops %d errors %d" % (name, ops, len(perrs)))
            errs_all += perrs
            await ctxp.close()
        await b.close()
    # side-by-side comparison boards (for the report only)
    if os.path.exists(REF_CAR):
        a = Image.open(REF_CAR).convert("RGB"); b2 = Image.open(SH + "r6_car.png").convert("RGB")
        # crop the car region from our shot and enlarge it next to the reference
        c = b2.crop((720, 300, 1040, 560)).resize((a.width, int(a.width * 260 / 320)), Image.LANCZOS)
        board = Image.new("RGB", (a.width, a.height + c.height + 24), (255, 255, 255))
        board.paste(a, (0, 0)); board.paste(c, (0, a.height + 24))
        board.save(SH + "r6_car_vs_ref.png")
    if os.path.exists(REF_COCK):
        a = Image.open(REF_COCK).convert("RGB").resize((1280, 720), Image.LANCZOS)
        b2 = Image.open(SH + "r6_cockpit_desktop.png").convert("RGB")
        board = Image.new("RGB", (1280, 720 * 2 + 16), (0, 0, 0))
        board.paste(a, (0, 0)); board.paste(b2, (0, 720 + 16))
        board.save(SH + "r6_cockpit_ref.png")
    print("comparison boards saved; total errors", len(errs_all), errs_all[:3])
    sys.exit(1 if errs_all else 0)

asyncio.run(main())

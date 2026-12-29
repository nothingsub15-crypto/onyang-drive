#!/usr/bin/env python3
"""Round 8 before/after comparison shots + cockpit steering shots.
Before = onyang-drive-3d-v7-polish.html (round 7), After = onyang-drive-3d.html (round 8).
Outputs: shots/compare_r8_suv_{chase_day,34_front,34_rear,tunnel,dusk_brake}.png (2568x760, left=round 7, right=round 8)
and shots/r8_cockpit_turn_left.png / r8_cockpit_turn_right.png (+ r8_suv_*.png single after shots)."""
import asyncio, json, os, sys
from PIL import Image, ImageDraw, ImageFont

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
FONT = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"

# helpers injected in-page: local -> world offset relative to the car
W_FN = "var a=OD.S.car.a, cs=Math.cos(a), sn=Math.sin(a), cx=OD.S.car.x, cy=OD.S.car.y; function W(lx,ly,lz){return [cx+lx*cs-lz*sn, ly, -cy+lx*sn+lz*cs];}"

SHOTS = [
    # name, title(after), setup js (after OD.startGame('free') + place), settle ms
    ("chase_day", "추격 시점·낮 — 바로 뒤에서 (평소 타는 화면)",
     "(function(){ OD.setTimePhase(0); OD.setView(1); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; OD.RND.freeCam=null; for(var k=0;k<20;k++) OD.step(1/60); })()", 900),
    ("34_front", "3/4 앞 — 기준 사진과 같은 각도",
     "(function(){ OD.setTimePhase(0); OD.setView(1); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; " + W_FN + " OD.RND.freeCam={p:W(-3.9,1.35,-4.3), t:W(0,0.82,-0.1), fov:34}; for(var k=0;k<20;k++) OD.step(1/60); })()", 900),
    ("34_rear", "3/4 뒤 — 테일램프·해치·디퓨저·휠",
     "(function(){ OD.setTimePhase(0); OD.setView(1); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; " + W_FN + " OD.RND.freeCam={p:W(3.6,1.55,4.4), t:W(0,0.80,0.1), fov:34}; for(var k=0;k<20;k++) OD.step(1/60); })()", 900),
    ("tunnel", "남산터널 안 추격 시점 (7회차 compare_r7_5_tunnel_in 과 같은 각도)",
     "(function(){ OD.setTimePhase(0); OD.setView(1); OD.RND.freeCam=null; OD.placeCar(-625.0,-1459.3,-1.666); OD.S.car.v=0; OD.setKey('ArrowUp', true); for (var i=0;i<70;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()", 900),
    ("dusk_brake", "저녁(황혼) 정차 — LED 테일램프 바 + 브레이크등",
     "(function(){ OD.setTimePhase(1); OD.setView(1); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; " + W_FN + " OD.RND.freeCam={p:W(1.7,1.45,5.6), t:W(0,0.92,0.1), fov:38}; OD.keys={}; for(var k=0;k<20;k++) OD.step(1/60); })()", 1200),
]

def compose(before_png, after_png, out_png, left_label, right_label):
    a = Image.open(before_png).convert("RGB"); b = Image.open(after_png).convert("RGB")
    W, H, HB, GAP = 1280, 720, 40, 8
    im = Image.new("RGB", (W * 2 + GAP, H + HB), (18, 20, 24))
    im.paste(a.resize((W, H)), (0, HB)); im.paste(b.resize((W, H)), (W + GAP, HB))
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT, 19)
    d.text((14, 9), left_label, font=f, fill=(235, 238, 242))
    d.text((W + GAP + 14, 9), right_label, font=f, fill=(255, 214, 150))
    im.save(out_png)
    print("  composed", out_png, im.size)

async def shoot(pg, js, path, settle):
    await pg.evaluate(js)
    await pg.wait_for_timeout(settle)
    await pg.screenshot(path=path)

async def main():
    from playwright.async_api import async_playwright
    v7 = "file://" + os.path.join(ROOT, "onyang-drive-3d-v7-polish.html")
    v8 = "file://" + os.path.join(ROOT, "onyang-drive-3d.html")
    tmp = os.path.join(ROOT, "shots", "_r8tmp"); os.makedirs(tmp, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        # ---- after (round 8) ----
        pg8 = await (await b.new_context(viewport={"width": 1280, "height": 720})).new_page()
        e8 = []
        pg8.on("pageerror", lambda e: e8.append(str(e)[:300]))
        pg8.on("console", lambda m: e8.append("console " + m.text[:200]) if m.type == "error" else None)
        await pg8.goto(v8); await pg8.wait_for_timeout(4000)
        await pg8.evaluate("localStorage.clear()")
        for name, title, js, settle in SHOTS:
            await pg8.evaluate("OD.startGame('free');")
            await shoot(pg8, js, os.path.join(ROOT, "shots", "r8_suv_%s.png" % name), settle)
            await pg8.evaluate("OD.setKey('ArrowUp', false); OD.setKey('ArrowDown', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);")
        # start screen (state = start; reload keeps no game state)
        await pg8.reload(); await pg8.wait_for_timeout(4200)
        await pg8.screenshot(path=os.path.join(ROOT, "shots", "r8_start_screen.png"))
        await pg8.close()
        # ---- before (round 7) ----
        pg7 = await (await b.new_context(viewport={"width": 1280, "height": 720})).new_page()
        await pg7.goto(v7); await pg7.wait_for_timeout(5000)
        await pg7.evaluate("localStorage.clear()")
        for name, title, js, settle in SHOTS:
            await pg7.evaluate("OD.startGame('free');")
            await shoot(pg7, js, os.path.join(tmp, "v7_%s.png" % name), settle + 900)
            await pg7.evaluate("OD.setKey('ArrowUp', false); OD.setKey('ArrowDown', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);")
        print("after errors:", len(e8), e8[:3])
        await b.close()
    # ---- compose compare images ----
    for name, title, js, settle in SHOTS:
        compose(os.path.join(tmp, "v7_%s.png" % name), os.path.join(ROOT, "shots", "r8_suv_%s.png" % name),
                os.path.join(ROOT, "shots", "compare_r8_suv_%s.png" % name), "7회차 (이전) — " + title, "8회차 (이후) — " + title)
    return 1 if e8 else 0

if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

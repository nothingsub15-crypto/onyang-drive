#!/usr/bin/env python3
"""Real-browser screenshot helper (headless Chrome for Testing + Playwright).

Usage:
  python3 /workspace/candy-tools/shot.py --file PATH.html [--hash "demo=hood&sec=5"]
      [--size 1280x720] [--keys "ArrowUp:2500,ArrowLeft:600"] [--out OUT.png]
      [--eval "JS expression"] [--wait 500] [--settle 300] [--json]

--keys   hold each key for the given milliseconds, in order (name:ms, ...). Key names are
         Playwright key names: ArrowUp, ArrowDown, ArrowLeft, ArrowRight, KeyW, KeyA, KeyS, KeyD, Space, KeyC, KeyM, KeyN, Escape.
--eval   a JS expression evaluated after the keys; its JSON result is printed.
Prints console messages, page errors, and --eval results. Saves the screenshot to --out.
"""
import argparse, asyncio, json, os, sys

ap = argparse.ArgumentParser()
ap.add_argument("--file")
ap.add_argument("--url")
ap.add_argument("--hash", default="")
ap.add_argument("--size", default="1280x720")
ap.add_argument("--keys", default="")
ap.add_argument("--out", required=True)
ap.add_argument("--eval", default="")
ap.add_argument("--wait", type=int, default=300)
ap.add_argument("--settle", type=int, default=200)
ap.add_argument("--dpr", type=float, default=1.0)
ap.add_argument("--json", action="store_true")
ap.add_argument("--pre", default="")
ap.add_argument("--preinit", default="")
ap.add_argument("--touch", action="store_true")
a = ap.parse_args()
w, h = [int(x) for x in a.size.lower().split("x")]
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")

async def main():
    from playwright.async_api import async_playwright
    log = {"console": [], "errors": [], "eval": None}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"])
        ctx = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=a.dpr, has_touch=a.touch, is_mobile=a.touch)
        if a.preinit:
            await ctx.add_init_script(a.preinit)
        pg = await ctx.new_page()
        pg.on("console", lambda m: log["console"].append(f"{m.type}: {m.text}"))
        pg.on("pageerror", lambda e: log["errors"].append(str(e)))
        target = a.url or ("file://" + os.path.abspath(a.file))
        if a.hash:
            target += "#" + a.hash
        await pg.goto(target)
        await pg.wait_for_timeout(a.wait)
        if a.pre:
            try:
                await pg.evaluate(a.pre)
            except Exception as e:
                log["errors"].append("pre error: " + str(e))
        for part in [k for k in a.keys.split(",") if k.strip()]:
            name, ms = part.split(":")
            await pg.keyboard.down(name)
            await pg.wait_for_timeout(int(ms))
            await pg.keyboard.up(name)
            await pg.wait_for_timeout(80)
        await pg.wait_for_timeout(a.settle)
        if a.eval:
            try:
                log["eval"] = await pg.evaluate(a.eval)
            except Exception as e:
                log["eval"] = f"eval error: {e}"
        await pg.wait_for_timeout(600)
        await pg.screenshot(path=a.out)
        await b.close()
    if a.json:
        print(json.dumps(log, ensure_ascii=False, indent=1))
    else:
        for c in log["console"][:40]: print("console:", c)
        for e in log["errors"][:40]: print("PAGE ERROR:", e)
        if log["eval"] is not None: print("eval:", json.dumps(log["eval"], ensure_ascii=False))
        print("saved", a.out)
    sys.exit(1 if log["errors"] else 0)

asyncio.run(main())

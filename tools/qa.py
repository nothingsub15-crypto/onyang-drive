#!/usr/bin/env python3
"""tiny query helper: python3 tools/qa.py <file> <js expr>"""
import asyncio, os, json, sys
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ARGS=["--allow-file-access-from-files","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--enable-webgl","--disable-gpu-sandbox"]
async def main():
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        pg = await (await b.new_context(viewport={"width":1280,"height":720})).new_page()
        await pg.goto("file://" + os.path.abspath(sys.argv[1]))
        await pg.wait_for_timeout(3000)
        r = await pg.evaluate(sys.argv[2])
        print(json.dumps(r, ensure_ascii=False)[:6000])
        await b.close()
asyncio.run(main())

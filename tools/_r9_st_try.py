import asyncio, os, json
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
ROOT="/workspace/onyang-drive-3d"
async def main():
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        pg = await (await b.new_context(viewport={"width": 1280, "height": 720})).new_page()
        await pg.goto("file://"+ROOT+"/onyang-drive-3d.html")
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=60000)
        await pg.evaluate("(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setKey('ArrowUp',false); for(var i=0;i<3600;i++){ OD.step(1/60); var t=OD.trainInfo(); if(t.active && t.s >= t.stationS - 15) break; } return 1; })()")
        await pg.wait_for_timeout(500)
        print(await pg.evaluate("JSON.stringify(OD.trainInfo())"))
        cams = [("a", [520,-330,3.4, 590,8.5,-402, 55]), ("b", [560,-320,4.5, 600,9.0,-404, 50]), ("c", [668,-335,7.2, 610,9.2,-404, 58])]
        for nm, c in cams:
            js = "OD.RND.freeCam={p:[%r,%r,%r], t:[%r,%r,%r], fov:%r}; 1" % (c[0], c[2], -c[1], c[3], c[4], -c[5], c[6])
            await pg.evaluate(js); await pg.wait_for_timeout(700)
            await pg.screenshot(path=ROOT+"/shots/_try_%s.png"%nm)
        await b.close()
asyncio.run(main())

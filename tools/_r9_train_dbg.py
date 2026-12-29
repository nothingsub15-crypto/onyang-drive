import asyncio, os, json
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
async def main():
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        pg = await (await b.new_context(viewport={"width": 1280, "height": 720})).new_page()
        await pg.goto("file:///workspace/onyang-drive-3d/onyang-drive-3d.html")
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=60000)
        res = await pg.evaluate('''(function(){
          OD.startGame('free');
          for (var i=0;i<4000;i++){ OD.step(1/60); var t=OD.trainInfo(); if (t.active && t.s >= t.stationS-30) break; }
          return OD.trainInfo();
        })()''')
        await pg.wait_for_timeout(400)
        pos = await pg.evaluate('''(function(){
          var out=[];
          OD.R3.scene.traverse(function(o){ if(o.isGroup && o.children.length===3 && o.children[0].isGroup && o.children[0].children.length>=8){ out.push([o.visible, o.children.map(function(c){ return [Math.round(c.position.x), Math.round(c.position.y*10)/10, Math.round(-c.position.z), c.visible]; })]); } });
          // also sample the merged chain geometry: where is the chain at s=1860 vs the station
          var info=OD.trainInfo();
          return {out: out, info: info};
        })()''')
        print(json.dumps({'t': res, 'pos': pos}, ensure_ascii=False))
        await b.close()
asyncio.run(main())

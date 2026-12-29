import asyncio, os, sys, time
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
async def main():
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width":1280,"height":720})
        pg = await ctx.new_page()
        errs=[]; cons=[]
        pg.on("pageerror", lambda e: errs.append(str(e)[:500]))
        pg.on("console", lambda m: cons.append(m.type+': '+m.text[:300]) if m.type in ('error','warning') else None)
        t0=time.time()
        await pg.goto("file:///workspace/onyang-drive-3d/onyang-drive-3d.html", wait_until="commit")
        for k in range(16):
            await pg.wait_for_timeout(5000)
            st = await pg.evaluate("(function(){ try { return JSON.stringify({od: !!window.OD, frame: window.OD && OD.RND ? OD.RND.frameNo : -1, state: window.OD ? OD.S.state : ''}); } catch(e){ return 'E:'+e.message; } })()")
            print('%4.1fs'%(time.time()-t0), st, 'errs', errs[-2:], 'cons', cons[-2:])
            sys.stdout.flush()
            if 'frame' in st and '"frame":' in st and not '"frame":-1' in st and not '"frame":0' in st:
                break
        print('ERRS', errs[:6]); print('CONS', cons[:8])
        await b.close()
asyncio.run(main())

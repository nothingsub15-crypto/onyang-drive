#!/usr/bin/env python3
"""Assemble src parts -> src/game3d.js, dev src/index.html, and the self-contained ../onyang-drive-3d.html"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
PARTS = ['01_logic.js', '02_textures.js', '03_world.js', '04_actors.js', '05_render.js', '06_hud.js', '08_cockpit3d.js', '07_boot.js']


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def main():
    body = '\n'.join(read(os.path.join(SRC, p)) for p in PARTS)
    game = "(function () {\n'use strict';\n" + body + "\n})();\n"
    with open(os.path.join(SRC, 'game3d.js'), 'w', encoding='utf-8') as f:
        f.write(game)
    tpl = read(os.path.join(SRC, 'index.template.html'))
    style = read(os.path.join(SRC, 'style.css'))
    three = read(os.path.join(ROOT, 'vendor', 'three.inline.js'))
    data = read(os.path.join(SRC, 'data.js'))

    # dev page: external files (classic scripts, works from a local server or file://)
    dev_scripts = '<script src="../vendor/three.inline.js"></script>\n<script src="data.js"></script>\n<script src="game3d.js"></script>'
    dev = tpl.replace('/*__STYLE__*/', style).replace('<!--__SCRIPTS__-->', dev_scripts)
    with open(os.path.join(SRC, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(dev)

    def esc(js):
        return js.replace('</script', '<\\/script')

    single_scripts = ('<script>\n' + esc(three) + '\n</script>\n<script>\n' + esc(data) + '\n</script>\n<script>\n' + esc(game) + '\n</script>')
    single = tpl.replace('/*__STYLE__*/', style).replace('<!--__SCRIPTS__-->', single_scripts)
    out = os.path.join(ROOT, 'onyang-drive-3d.html')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(single)
    print('game3d.js', len(game.encode('utf-8')), 'bytes')
    print('onyang-drive-3d.html', os.path.getsize(out), 'bytes')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Inline CSS, data.js and game.js into one self-contained HTML file."""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
OUT = os.path.join(ROOT, 'onyang-drive.html')


def esc(js):
    return js.replace('</script', '<\\/script').replace('</SCRIPT', '<\\/SCRIPT')


def build():
    html = open(os.path.join(SRC, 'index.html'), encoding='utf-8').read()
    css = open(os.path.join(SRC, 'style.css'), encoding='utf-8').read()
    data = open(os.path.join(SRC, 'data.js'), encoding='utf-8').read()
    game = open(os.path.join(SRC, 'game.js'), encoding='utf-8').read()
    html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '\n</style>')
    html = html.replace('<script src="data.js"></script>', '<script>\n' + esc(data) + '\n</script>')
    html = html.replace('<script src="game.js"></script>', '<script>\n' + esc(game) + '\n</script>')
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(html)
    return len(html.encode('utf-8'))


if __name__ == '__main__':
    n = build()
    print('wrote', OUT, n, 'bytes (%.2f MB)' % (n / 1048576.0))
    # sanity: no external references besides the attribution XML namespace-like text
    s = open(OUT, encoding='utf-8').read()
    ext = re.findall(r'(?:src|href)\s*=\s*["\']([^"\']+)["\']', s)
    print('src/href attrs:', ext)
    urls = re.findall(r'https?://[^\s"\'<>)]+', s)
    print('URLs in file:', sorted(set(urls)))

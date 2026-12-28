"""Pillow rasteriser for the G op list (poly/line/rect/circle/text/vgrad)."""
import math
from PIL import Image, ImageDraw, ImageFont

FONT_SANS = '/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf'
FONT_DISPLAY = '/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf'
_fc = {}


def _font(path, size):
    key = (path, int(max(4, round(size))))
    f = _fc.get(key)
    if f is None:
        f = ImageFont.truetype(path, key[1])
        _fc[key] = f
    return f


def _rgba(c, a):
    c = c.lstrip('#')
    if len(c) == 3:
        c = ''.join(ch * 2 for ch in c)
    r, g, b = int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)
    return (r, g, b, int(max(0, min(1, a)) * 255))


def _hex(c):
    c = c.lstrip('#')
    if len(c) == 3:
        c = ''.join(ch * 2 for ch in c)
    return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16))


class Raster:
    def __init__(self, W, H):
        self.W, self.H = W, H
        self.img = Image.new('RGBA', (W, H), (0, 0, 0, 255))
        self.dr = ImageDraw.Draw(self.img)
        self.ovl = None
        self.odr = None

    def _overlay(self):
        if self.ovl is None:
            self.ovl = Image.new('RGBA', (self.W, self.H), (0, 0, 0, 0))
            self.odr = ImageDraw.Draw(self.ovl)
        return self.odr

    def _flush_overlay(self):
        if self.ovl is not None:
            self.img.alpha_composite(self.ovl)
            self.ovl = None
            self.odr = None
            self.dr = ImageDraw.Draw(self.img)

    def _draw(self, alpha, fn):
        if alpha >= 0.999:
            self._flush_overlay()
            fn(self.dr)
        else:
            fn(self._overlay())

    def run(self, ops, out_path):
        W, H = self.W, self.H
        for o in ops:
            k = o['k']
            a = o.get('a', 1)
            if k == 0:
                p = o['p']
                pts = [(p[i], p[i + 1]) for i in range(0, len(p) - 1, 2)]
                if len(pts) >= 3:
                    self._draw(a, lambda d, pts=pts, o=o, a=a: d.polygon(pts, fill=_rgba(o['c'], a)))
            elif k == 1:
                p = o['p']
                pts = [(p[i], p[i + 1]) for i in range(0, len(p) - 1, 2)]
                w = max(1, int(round(o.get('w', 1))))
                if len(pts) >= 2:
                    col = _rgba(o['c'], a)

                    def fn(d, pts=pts, w=w, col=col):
                        d.line(pts, fill=col, width=w, joint='curve')
                        if w >= 2:
                            r = w / 2.0
                            for (x, y) in (pts[0], pts[-1]):
                                d.ellipse([x - r, y - r, x + r, y + r], fill=col)
                    self._draw(a, fn)
            elif k == 2:
                x, y, w, h = o['x'], o['y'], o['w'], o['h']
                self._draw(a, lambda d, x=x, y=y, w=w, h=h, c=o['c'], a=a: d.rectangle([x, y, x + w, y + h], fill=_rgba(c, a)))
            elif k == 3:
                x, y, r = o['x'], o['y'], o['r']
                self._draw(a, lambda d, x=x, y=y, r=r, c=o['c'], a=a: d.ellipse([x - r, y - r, x + r, y + r], fill=_rgba(c, a)))
            elif k == 4:
                s = o['s']
                size = max(4, o['size'])
                path = FONT_DISPLAY if o.get('font') == 1 else FONT_SANS
                f = _font(path, size)
                al = o.get('align', 0)
                anchor = 'lm' if al == 0 else ('mm' if al == 1 else 'rm')
                col = _rgba(o['c'], a)
                rot = o.get('rot', 0)
                if not rot:
                    self._draw(a, lambda d, o=o, s=s, f=f, col=col, anchor=anchor: d.text((o['x'], o['y']), s, font=f, fill=col, anchor=anchor))
                else:
                    self._flush_overlay()
                    bb = self.dr.textbbox((0, 0), s, font=f, anchor='lt')
                    tw, th = bb[2] - bb[0] + 8, bb[3] - bb[1] + 8
                    tmp = Image.new('RGBA', (int(tw), int(th)), (0, 0, 0, 0))
                    ImageDraw.Draw(tmp).text((4, 4), s, font=f, fill=col, anchor='lt')
                    if a < 1:
                        al2 = tmp.getchannel('A').point(lambda v: int(v * a))
                        tmp.putalpha(al2)
                    tmp = tmp.rotate(-math.degrees(rot), expand=True, resample=Image.BICUBIC)
                    px = int(o['x'] - tmp.width / 2)
                    py = int(o['y'] - tmp.height / 2)
                    sx0 = max(0, -px); sy0 = max(0, -py)
                    dx0 = max(0, px); dy0 = max(0, py)
                    ww = min(tmp.width - sx0, W - dx0); hh = min(tmp.height - sy0, H - dy0)
                    if ww > 0 and hh > 0:
                        self.img.alpha_composite(tmp, dest=(dx0, dy0), source=(sx0, sy0, sx0 + ww, sy0 + hh))
                    self.dr = ImageDraw.Draw(self.img)
            elif k == 5:
                self._flush_overlay()
                x, y, w, h = o['x'], o['y'], o['w'], o['h']
                c1, c2 = _hex(o['c1']), _hex(o['c2'])
                x0, y0 = max(0, int(x)), max(0, int(y))
                x1, y1 = min(W, int(x + w)), min(H, int(y + h))
                if x1 <= x0 or y1 <= y0:
                    continue
                if abs(h) < 2:
                    self.dr.rectangle([x0, y0, x1, y1], fill=c1 + (255,))
                    continue
                for yy in range(y0, y1):
                    t = (yy - y) / h
                    t = 0 if t < 0 else (1 if t > 1 else t)
                    c = (int(c1[0] + (c2[0] - c1[0]) * t), int(c1[1] + (c2[1] - c1[1]) * t), int(c1[2] + (c2[2] - c1[2]) * t), 255)
                    self.dr.line([(x0, yy), (x1 - 1, yy)], fill=c)
        self._flush_overlay()
        self.img.convert('RGB').save(out_path)
        return out_path


def raster(ops, W, H, out_path):
    return Raster(W, H).run(ops, out_path)

import sys, math, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

U = '/root/.claude/uploads/58de531e-bc14-5b3f-932e-109c6f03be8f/'
SRC = U + 'fc4564a5-33593.mp4'
W, H, FPS = 624, 1112, 30
FONT_T = '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf'
FONT_A = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'

# ---------- easing ----------
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def prog(t, t0, d): return clamp((t - t0) / d)
def e_out_cubic(x): return 1 - (1 - x) ** 3
def e_in_out(x): return x * x * (3 - 2 * x)
def e_out_back(x, c=1.15):
    c3 = c + 1
    return 1 + c3 * (x - 1) ** 3 + c * (x - 1) ** 2

# ---------- assets ----------
def load_cover(name, target_h):
    im = Image.open(U + name).convert('RGBA')
    a = np.array(im)
    al = a[:, :, 3].astype(np.int32)
    al[al < 140] = 0            # drop baked-in mockup ground shadow / halo
    al[al > 240] = 255          # covers are ~253 alpha: make them fully opaque
    a[:, :, 3] = al
    im = Image.fromarray(a)
    im = im.crop(im.getbbox())
    s = target_h / im.height
    return im.resize((round(im.width * s), target_h), Image.LANCZOS)

BOOK_H = 590
COVERS = {
    'dt': load_cover('0bd941f6-image.webp', BOOK_H),
    'ah': load_cover('6f068a6e-image.png', BOOK_H),
    'tz': load_cover('c88fbf20-image.png', BOOK_H),
}

def tracked(draw, xy, text, font, fill, track):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill)
        x += draw.textlength(ch, font=font) + track

def tracked_w(text, font, track):
    d = ImageDraw.Draw(Image.new('L', (1, 1)))
    return sum(d.textlength(c, font=font) for c in text) + track * (len(text) - 1)

def text_layer(title, author):
    SS = 3
    size = 34
    while True:
        ft = ImageFont.truetype(FONT_T, size * SS)
        tw = tracked_w(title, ft, 2.2 * SS)
        if tw <= 540 * SS or size <= 22: break
        size -= 1
    fa = ImageFont.truetype(FONT_A, 21 * SS)
    lw, lh = W * SS, 110 * SS
    lay = Image.new('RGBA', (lw, lh), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    tracked(d, ((lw - tw) / 2, 0), title, ft, (17, 17, 17, 255), 2.2 * SS)
    aw = tracked_w(author, fa, 0.6 * SS)
    tracked(d, ((lw - aw) / 2, 56 * SS), author, fa, (40, 40, 40, 255), 0.6 * SS)
    return lay.resize((W, 110), Image.LANCZOS)

TEXT = {
    'dt': (text_layer('THE DISCIPLINED TRADER', 'By Mark Douglas')),
    'ah': (text_layer('ATOMIC HABITS', 'By James Clear')),
    'tz': (text_layer('TRADING IN THE ZONE', 'By Mark Douglas')),
}

def shadow_assets(cov):
    pad = 80
    a = cov.split()[3]
    m = Image.new('L', (cov.width + 2 * pad, cov.height + 2 * pad), 0)
    m.paste(a, (pad, pad))
    soft = m.filter(ImageFilter.GaussianBlur(26))
    # contact shadow: soft ellipse under the book base
    cw, chh = int(cov.width * 1.0), 40
    e = Image.new('L', (cw + 2 * pad, chh + 2 * pad), 0)
    ImageDraw.Draw(e).ellipse((pad, pad, pad + cw, pad + chh), fill=255)
    e = e.filter(ImageFilter.GaussianBlur(14))
    return soft, e, pad

SHADOWS = {k: shadow_assets(v) for k, v in COVERS.items()}

# ---------- compositing helpers ----------
def place(canvas, src, cx, cy, s=1.0, opacity=1.0, tint=None):
    """Alpha-composite src (RGBA or L mask w/ tint) centred at (cx,cy) with sub-pixel affine."""
    if opacity <= 0.002: return
    if src.mode == 'L':
        rgba = Image.new('RGBA', src.size, tint)
        rgba.putalpha(src)
        src = rgba
    sw, sh = src.size
    a = 1.0 / s
    data = (a, 0, sw / 2 - cx * a, 0, a, sh / 2 - cy * a)
    pm = src.convert('RGBa').transform((W, H), Image.AFFINE, data, resample=Image.BICUBIC)
    lay = pm.convert('RGBA')
    if opacity < 0.998:
        al = np.array(lay.split()[3], dtype=np.float32) * opacity
        lay.putalpha(Image.fromarray(al.clip(0, 255).astype(np.uint8)))
    canvas.alpha_composite(lay)

BOOK_CY = 470
TEXT_CY = 855

def draw_book(canvas, key, t, t_in, t_out, out_kind='fade'):
    """Book + shadow + title/author with pop-in, float, and exit."""
    cov = COVERS[key]
    soft, ell, pad = SHADOWS[key]
    # entrance
    p = prog(t, t_in, 0.75)
    op_in = e_out_cubic(prog(t, t_in, 0.4))
    sc = 0.9 + 0.1 * e_out_back(p)
    dy = 46 * (1 - e_out_cubic(p))
    # float (starts gently once entered)
    fl_w = e_in_out(prog(t, t_in + 0.4, 0.8))
    fy = -6.0 * math.sin(2 * math.pi * (t - t_in) / 3.4) * fl_w
    # exit
    q = e_in_out(prog(t, t_out, 0.32))
    op = op_in * (1 - q)
    sc *= (1 - 0.04 * q)
    dy += -14 * q
    by = BOOK_CY + dy + fy
    lift = (fy + 6) / 12.0  # 0 (low) .. 1 (high)
    # shadows
    base_y = BOOK_CY + dy + BOOK_H / 2 * sc
    place(canvas, ell, W / 2, base_y + 10, sc * (1.0 - 0.06 * lift), op * (0.30 - 0.06 * lift), (0, 0, 0))
    place(canvas, soft, W / 2 + 10 * sc, by + 24 + 4 * lift, sc, op * 0.30, (0, 0, 0))
    place(canvas, cov, W / 2, by, sc, op)
    # text
    pt = e_out_cubic(prog(t, t_in + 0.22, 0.6))
    place(canvas, TEXT[key], W / 2, TEXT_CY + 18 * (1 - pt) + dy * 0.15, 1.0, pt * (1 - q))

# ---------- checkpoint page card ----------
SS = 3
CARD_W, CARD_H = 420, 560
CARD_CY = 450
ROW_Y0, ROW_DY = 190, 88
ROWS = 4
BOX = 30
BOX_X = 52
BAR_LENS = [(250, 170), (230, 120), (262, 190), (210, 140)]

def rrect_mask(w, h, r):
    m = Image.new('L', (w * SS, h * SS), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w * SS - 1, h * SS - 1), r * SS, fill=255)
    return m.resize((w, h), Image.LANCZOS)

def card_base():
    c = Image.new('RGBA', (CARD_W * SS, CARD_H * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(c)
    d.rounded_rectangle((0, 0, CARD_W * SS - 1, CARD_H * SS - 1), 16 * SS, fill=(252, 251, 248, 255),
                        outline=(232, 230, 225, 255), width=2)
    g = (222, 221, 218, 255)
    # faint binding shade on the left edge so the card reads as an opened book page
    sh = np.zeros((CARD_H * SS, CARD_W * SS, 4), np.uint8)
    sh[:, :, :3] = (110, 100, 85)
    ramp = (22 * (1 - np.arange(28 * SS) / (28 * SS)) ** 2).astype(np.uint8)
    sh[:, :28 * SS, 3] = ramp[None, :]
    shl = Image.fromarray(sh)
    shl.putalpha(Image.fromarray(np.minimum(np.array(shl.split()[3]), np.array(c.split()[3]))))
    c.alpha_composite(shl)
    d = ImageDraw.Draw(c)
    # heading placeholder bars (no readable text)
    d.rounded_rectangle((BOX_X * SS, 64 * SS, (BOX_X + 200) * SS, 78 * SS), 7 * SS, fill=(200, 199, 196, 255))
    d.rounded_rectangle((BOX_X * SS, 94 * SS, (BOX_X + 130) * SS, 104 * SS), 5 * SS, fill=g)
    d.line((BOX_X * SS, 140 * SS, (CARD_W - BOX_X) * SS, 140 * SS), fill=(234, 232, 228, 255), width=2 * SS)
    return c.resize((CARD_W, CARD_H), Image.LANCZOS)

def row_layer(i):
    rw, rh = CARD_W, 70
    c = Image.new('RGBA', (rw * SS, rh * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(c)
    d.rounded_rectangle((BOX_X * SS, 4 * SS, (BOX_X + BOX) * SS, (4 + BOX) * SS), 7 * SS,
                        outline=(17, 17, 17, 255), width=int(2.4 * SS))
    l1, l2 = BAR_LENS[i]
    x0 = BOX_X + BOX + 22
    d.rounded_rectangle((x0 * SS, 8 * SS, (x0 + l1) * SS, 18 * SS), 5 * SS, fill=(214, 213, 210, 255))
    d.rounded_rectangle((x0 * SS, 28 * SS, (x0 + l2) * SS, 37 * SS), 5 * SS, fill=(228, 227, 224, 255))
    return c

def tick_layer(fill_p, stroke_p):
    """Filled checkbox + white check, both progressive. Returned at SS scale, card-row coordinates."""
    rw, rh = CARD_W, 70
    c = Image.new('RGBA', (rw * SS, rh * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(c)
    if fill_p > 0:
        cx, cy = (BOX_X + BOX / 2) * SS, (4 + BOX / 2) * SS
        hs = BOX / 2 * SS * (0.55 + 0.45 * e_out_back(fill_p, 1.6))
        d.rounded_rectangle((cx - hs, cy - hs, cx + hs, cy + hs), 7 * SS, fill=(17, 17, 17, int(255 * min(1, fill_p * 2))))
    if stroke_p > 0:
        pts = [(BOX_X + 8, 4 + 15.5), (BOX_X + 13.5, 4 + 21), (BOX_X + 23, 4 + 9.5)]
        pts = [(x * SS, y * SS) for x, y in pts]
        seg = [math.dist(pts[0], pts[1]), math.dist(pts[1], pts[2])]
        L = sum(seg) * stroke_p
        wdt = int(3.2 * SS)
        if L <= seg[0]:
            f = L / seg[0]
            end = (pts[0][0] + (pts[1][0] - pts[0][0]) * f, pts[0][1] + (pts[1][1] - pts[0][1]) * f)
            path = [pts[0], end]
        else:
            f = (L - seg[0]) / seg[1]
            end = (pts[1][0] + (pts[2][0] - pts[1][0]) * f, pts[1][1] + (pts[2][1] - pts[1][1]) * f)
            path = [pts[0], pts[1], end]
        d.line(path, fill=(255, 255, 255, 255), width=wdt, joint='curve')
        for p in (path[0], path[-1]):
            d.ellipse((p[0] - wdt / 2, p[1] - wdt / 2, p[0] + wdt / 2, p[1] + wdt / 2), fill=(255, 255, 255, 255))
    return c

CARD = card_base()
CARD_SHADOW = Image.new('L', (CARD_W + 160, CARD_H + 160), 0)
CARD_SHADOW.paste(rrect_mask(CARD_W, CARD_H, 16), (80, 80))
CARD_SHADOW = CARD_SHADOW.filter(ImageFilter.GaussianBlur(24))
ROW_IMGS = [row_layer(i) for i in range(ROWS)]

def draw_card(canvas, t, t_in, row_times, tick_times, t_out):
    p = e_out_cubic(prog(t, t_in, 0.6))
    q = e_in_out(prog(t, t_out, 0.32))
    op = e_out_cubic(prog(t, t_in, 0.35)) * (1 - q)
    if op <= 0: return
    sc = (0.94 + 0.06 * p) * (1 - 0.03 * q)
    cy = CARD_CY + 60 * (1 - p) - 12 * q
    place(canvas, CARD_SHADOW, W / 2 + 6, cy + 18, sc, op * 0.22, (0, 0, 0))
    card = CARD.copy()
    for i in range(ROWS):
        rp = e_out_cubic(prog(t, row_times[i], 0.35))
        if rp <= 0: continue
        big = ROW_IMGS[i].copy()
        tp = prog(t, tick_times[i], 0.42)
        if tp > 0:
            big.alpha_composite(tick_layer(clamp(tp / 0.4), clamp((tp - 0.25) / 0.75)))
        small = big.resize((CARD_W, 70), Image.LANCZOS)
        if rp < 1:
            al = np.array(small.split()[3], dtype=np.float32) * rp
            small.putalpha(Image.fromarray(al.astype(np.uint8)))
        # sub-pixel slide handled by integer offset on the card (card itself is affine placed)
        card.alpha_composite(small, (0, int(round(ROW_Y0 + i * ROW_DY + 12 * (1 - rp)))))
    place(canvas, card, W / 2, cy, sc, op)

# ---------- timeline (seconds, from word-level audio alignment) ----------
SEGMENTS = [
    # (plate_in, plate_out)
    (2.18, 12.30),   # Disciplined Trader  ("ye jo hai na Disciplined..." -> "...Mark Douglas ji ne author hai")
    (15.58, 34.58),  # Atomic Habits -> Trading in the Zone -> checkpoints (continuous white; books swap at the 22.7s pause)
]
PLATE_D = 0.36

def plate_alpha(t):
    a = 0.0
    for t0, t1 in SEGMENTS:
        if t0 <= t <= t1 + PLATE_D + 0.1:
            a = max(a, e_in_out(prog(t, t0, PLATE_D)) * (1 - e_in_out(prog(t, t1 + 0.04, PLATE_D))))
    return a

ROW_T = [31.22, 31.52, 31.82, 32.12]
TICK_T = [33.30, 33.58, 33.86, 34.12]

def overlay(t):
    """Returns (plate_alpha, RGBA content layer or None)."""
    pa = plate_alpha(t)
    if pa <= 0: return 0.0, None
    can = Image.new('RGBA', (W, H), (255, 255, 255, 0))
    if 2.0 <= t <= 13.0:
        draw_book(can, 'dt', t, 2.30, 12.24)
    if 15.4 <= t <= 23.2:
        draw_book(can, 'ah', t, 15.72, 22.66)
    if 22.8 <= t <= 31.4:
        # Trading in the Zone; at 30.5 the cover lifts away and the page card takes over
        cov_out = 30.46
        draw_book_tz(can, t, 22.98, cov_out)
    if t >= 30.55:
        draw_card(can, t, 30.74, ROW_T, TICK_T, 34.58)
    return pa, can

def draw_book_tz(can, t, t_in, t_cov_out):
    """Cover exits (lift + fade) while the title/author line stays until the card section ends."""
    key = 'tz'
    cov = COVERS[key]; soft, ell, pad = SHADOWS[key]
    p = prog(t, t_in, 0.75)
    op_in = e_out_cubic(prog(t, t_in, 0.4))
    sc = 0.9 + 0.1 * e_out_back(p)
    dy = 46 * (1 - e_out_cubic(p))
    fl_w = e_in_out(prog(t, t_in + 0.4, 0.8))
    fy = -6.0 * math.sin(2 * math.pi * (t - t_in) / 3.4) * fl_w
    q = e_in_out(prog(t, t_cov_out, 0.30))
    op = op_in * (1 - q)
    sc2 = sc * (1 - 0.06 * q)
    by = BOOK_CY + dy + fy - 40 * q
    lift = (fy + 6) / 12.0
    base_y = BOOK_CY + dy + BOOK_H / 2 * sc2 - 40 * q
    place(can, ell, W / 2, base_y + 10, sc2 * (1.0 - 0.06 * lift), op * (0.30 - 0.06 * lift), (0, 0, 0))
    place(can, soft, W / 2 + 10 * sc2, by + 24 + 4 * lift, sc2, op * 0.30, (0, 0, 0))
    place(can, cov, W / 2, by, sc2, op)

def draw_tz_text(can, t):
    pt = e_out_cubic(prog(t, 22.98 + 0.22, 0.6))
    q = e_in_out(prog(t, 34.58, 0.32))
    place(can, TEXT['tz'], W / 2, TEXT_CY + 18 * (1 - pt), 1.0, pt * (1 - q))

_overlay = overlay
def overlay_full(t):
    pa, can = _overlay(t)
    if can is not None and 22.8 <= t <= 35.2:
        draw_tz_text(can, t)
    return pa, can

def composite(raw, t):
    pa, can = overlay_full(t)
    if pa <= 0: return raw
    f = raw.astype(np.float32)
    f = f * (1 - pa) + 255.0 * pa
    c = np.array(can, dtype=np.float32)
    a = c[:, :, 3:4] / 255.0 * pa
    f = f * (1 - a) + c[:, :, :3] * a
    return f.round().clip(0, 255).astype(np.uint8)

if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'preview':
        out = sys.argv[2]
        times = [float(x) for x in sys.argv[3:]]
        tiles = []
        for t in times:
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t), '-i', SRC, '-frames:v', '1',
                                  '-vf', 'scale=in_color_matrix=bt709:flags=accurate_rnd+full_chroma_int',
                                  '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True).stdout
            fr = np.frombuffer(raw, np.uint8).reshape(H, W, 3)
            im = Image.fromarray(composite(fr, t))
            ImageDraw.Draw(im).text((8, 8), f'{t:.2f}', fill=(255, 0, 0))
            tiles.append(im)
        cols = min(len(tiles), 6)
        rows = (len(tiles) + cols - 1) // cols
        sheet = Image.new('RGB', (cols * W, rows * H), 'gray')
        for i, im in enumerate(tiles): sheet.paste(im, ((i % cols) * W, (i // cols) * H))
        sheet.save(out)
    elif mode == 'render':
        out = sys.argv[2]
        dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', SRC, '-map', '0:v:0',
                                '-vf', 'scale=in_color_matrix=bt709:in_range=tv:flags=accurate_rnd+full_chroma_int',
                                '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
        enc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y',
                                '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                                '-i', SRC, '-map', '0:v', '-map', '1:a',
                                '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int',
                                '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-profile:v', 'high',
                                '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709',
                                '-color_trc', 'bt709', '-color_range', 'tv', '-r', str(FPS),
                                '-c:a', 'copy', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
        n = 0
        fs = W * H * 3
        while True:
            b = dec.stdout.read(fs)
            if len(b) < fs: break
            fr = np.frombuffer(b, np.uint8).reshape(H, W, 3)
            enc.stdin.write(composite(fr, n / FPS).tobytes())
            n += 1
        enc.stdin.close(); enc.wait(); dec.wait()
        print('frames', n)

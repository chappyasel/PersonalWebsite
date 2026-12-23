# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "scikit-image", "scipy"]
# ///
"""Turn one screenshot-mode render of the room into the X header and LinkedIn banner.

    uv run headers.py build <render.png> <out_dir> [--ref look-reference.jpg] [--no-punch]
    uv run headers.py mock <x-header.jpg> <out.png> [--screenshot PNG] [--banner JPG]

`pnpm generate:social-headers` runs `build` after rendering. `build` expects the render
from capture.mjs: a 1500x603 CSS viewport at 3x (4500x1809 px) with screenshot-fov=24,
dolly=6, tilt=0. A different render needs new crop constants below. The grade is the one
approved on 2026-12-12.

`mock` needs an iPhone screenshot of the X profile and the banner X was showing in it,
which stay out of this public repo (default: ~/Desktop/Agents/social-headers/ref/).

Steps for X:
  1. Crop 1.45x around the shelf (fov 24 is screenshot mode's floor, so the crop does the
     rest of the zoom). That keeps the Golden Gate left of the shelf and the sun out.
  2. Row match: each row's median Lab and spread (IQR) move to the same row of the look
     reference. That carries its brightness, contrast and color over and removes haze.
  3. Cool: Lab b down 4 (a down 1) everywhere except warm, saturated shelf pixels.
  4. Tone: S-curve on L plus a lift, 4 more of cooling, bright warm haze pulled to neutral.
LinkedIn uses a wider crop of the same render. Grading it on its own came out hazy, so it
replays X's row transform at the same scene height, then the same cool and tone, then
cools the top-left corner where the sun sits just outside the frame.
"""
import sys
import warnings
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import gaussian_filter1d
from skimage import color

warnings.filterwarnings("ignore", message=".*negative Z values.*")  # lab2rgb clipping noise
HERE = Path(__file__).resolve().parent
PRIVATE_REF = Path.home() / "Desktop/Agents/social-headers/ref"
CSS_W = 1500  # render viewport width in CSS px

# Crops, in CSS px of the render: zoom (relative to full width) and top edge.
X_CROP = dict(zoom=1.45, top=82.4, size=(1500, 500))
LI_CROP = dict(zoom=1.16, top=135.3, size=(1584, 396))

COOL = 4.0
TONE = dict(exposure=8.0, contrast=0.6, cool_amount=4.0)
# Light lost at the very corners, and where the falloff starts (0 center, 1 corner).
VIGNETTE = dict(amount=0.42, start=0.45)


def load_rgb(path, size=None):
    im = Image.open(path).convert("RGB")
    if size:
        im = im.resize(size, Image.LANCZOS)
    return np.asarray(im, dtype=np.float32) / 255


def jpeg(rgb_or_lab, quality, is_lab=True):
    """JPEG round trip. The approved pipeline saved a JPEG between steps, and those round
    trips cool the result about 0.5 Lab b; keeping them reproduces the approved files."""
    import io
    rgb = np.clip(color.lab2rgb(rgb_or_lab), 0, 1) if is_lab else rgb_or_lab
    buf = io.BytesIO()
    Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)).save(buf, "JPEG", quality=quality)
    buf.seek(0)
    out = np.asarray(Image.open(buf).convert("RGB"), dtype=np.float32) / 255
    return color.rgb2lab(out) if is_lab else out


def to_lab(rgb):
    return color.rgb2lab(rgb)


def save_lab(lab, path, quality=95):
    rgb = np.clip(color.lab2rgb(lab), 0, 1)
    Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)).save(path, quality=quality)


def crop(render_path, zoom, top, size):
    im = Image.open(render_path).convert("RGB")
    s = im.width / CSS_W
    W, H = size
    cw = CSS_W / zoom
    ch = cw * H / W
    x0 = (CSS_W - cw) / 2
    box = (round(x0 * s), round(top * s), round((x0 + cw) * s), round((top + ch) * s))
    if box[3] > im.height:
        sys.exit(f"build: the crop needs {box[3]} px of height but the render is {im.width}x{im.height}; "
                 "render with capture.mjs (1500x603 at 3x) or update X_CROP/LI_CROP")
    return np.asarray(im.crop(box).resize(size, Image.LANCZOS), dtype=np.float32) / 255


def row_transform(src_lab, ref_lab):
    """Per-row affine Lab transform (median and IQR) from src rows to ref rows."""
    H = src_lab.shape[0]
    sg = H / 25
    iqr = lambda x: np.percentile(x, 75, 1) - np.percentile(x, 25, 1)
    ms = gaussian_filter1d(np.median(src_lab, 1), sg, axis=0)
    mr = gaussian_filter1d(np.median(ref_lab, 1), sg, axis=0)
    ss = gaussian_filter1d(iqr(src_lab), sg, axis=0)
    sr = gaussian_filter1d(iqr(ref_lab), sg, axis=0)
    k = np.clip(sr / np.maximum(ss, 1e-3), 0.7, 1.6)
    return ms, mr, k


def cool(lab, amount):
    a, b = lab[..., 1], lab[..., 2]
    keep = np.clip((b - 22) / 10, 0, 1) * np.clip((a - 4) / 8, 0, 1)  # warm shelf pixels
    lab[..., 2] = b - amount * (1 - keep)
    lab[..., 1] = a - 0.25 * amount * (1 - keep)
    return lab


def tone(lab, exposure, contrast, cool_amount):
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    x = L / 100
    s = x + contrast * (x - 0.5) * (1 - np.abs(2 * x - 1))
    L2 = np.clip(s * 100 + exposure * (1 - x) * 1.2, 0, 100)
    keep = np.clip((b - 22) / 10, 0, 1) * np.clip((a - 4) / 8, 0, 1)
    haze = np.clip((L - 60) / 25, 0, 1) * np.clip(b / 8, 0, 1) * (1 - keep)
    b2 = b - cool_amount * (1 - keep) - 0.6 * haze * b
    a2 = a - 0.25 * cool_amount * (1 - keep)
    return np.stack([L2, a2, b2], -1)


def cool_corner(lab):
    H, W = lab.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    m = np.exp(-np.hypot(xx, yy * 1.6) / 260)
    warm = np.clip(lab[..., 2] / 10, 0, 1)
    lab[..., 2] -= 16 * m * warm
    lab[..., 1] -= 5 * m * np.clip(lab[..., 1] / 5, 0, 1)
    return lab


def vignette(lab, amount, start):
    """Darken toward the corners of the finished crop. The room's own vignette is fitted to
    the full render, so the crops cut most of it off."""
    h, w = lab.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.hypot((xx - (w - 1) / 2) / (w / 2), (yy - (h - 1) / 2) / (h / 2)) / np.sqrt(2)
    t = np.clip((r - start) / (1 - start), 0, 1)
    t = t * t * (3 - 2 * t)
    light = 1 - amount * t
    # The sun's haze sits in the top-left corner, and darkening it alone turns it grey. Pull
    # it toward the color of the open sky in its row, leaving the bridge's red alone.
    sky = np.median(lab[:, int(w * 0.55) : int(w * 0.65), 1:], axis=1, keepdims=True)
    haze = np.clip(1.6 * t, 0, 1) * np.clip((0.4 - yy / h) / 0.2, 0, 1) * (xx < w / 2)
    haze = haze * np.clip((22 - lab[..., 1]) / 8, 0, 1)
    lab = lab.copy()
    lab[..., 1:] += 0.8 * haze[..., None] * (sky - lab[..., 1:])
    # Scaling linear light by k scales Lab by about the cube root of k.
    k = np.cbrt(light)[..., None]
    out = lab * k
    out[..., 0] -= 16 * (1 - k[..., 0])
    return out


def punch(lab, contrast=0.2, chroma=1.12):
    x = lab[..., 0] / 100
    lab[..., 0] = np.clip((x + contrast * (x - 0.5) * (1 - np.abs(2 * x - 1))) * 100, 0, 100)
    lab[..., 1] *= chroma
    lab[..., 2] *= chroma
    return lab


def build(render, out_dir, ref=HERE / "look-reference.jpg", punchier=True):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # X header
    x_lab = to_lab(jpeg(crop(render, **X_CROP), 95, is_lab=False))
    ref_lab = to_lab(load_rgb(ref, X_CROP["size"]))
    ms, mr, k = row_transform(x_lab, ref_lab)
    x_out = (x_lab - ms[:, None]) * k[:, None] + mr[:, None]
    x_out = tone(jpeg(cool(x_out, COOL), 94), **TONE)
    written = [out_dir / "x-header-1500x500.jpg"]
    save_lab(vignette(x_out, **VIGNETTE), written[-1], quality=94)

    # LinkedIn: replay X's row transform at the same scene height
    li_lab = to_lab(jpeg(crop(render, **LI_CROP), 95, is_lab=False))
    Hx = X_CROP["size"][1]
    x_css_h = (CSS_W / X_CROP["zoom"]) * Hx / X_CROP["size"][0]
    li_css_h = (CSS_W / LI_CROP["zoom"]) * LI_CROP["size"][1] / LI_CROP["size"][0]
    li_out = np.empty_like(li_lab)
    for j in range(li_lab.shape[0]):
        y = LI_CROP["top"] + j * li_css_h / li_lab.shape[0]
        i = int(np.clip(round((y - X_CROP["top"]) * Hx / x_css_h), 0, Hx - 1))
        li_out[j] = (li_lab[j] - ms[i]) * k[i] + mr[i]
    li_out = cool_corner(jpeg(tone(jpeg(cool(li_out, COOL), 95), **TONE), 94))
    written.append(out_dir / "linkedin-banner-1584x396.jpg")
    save_lab(vignette(li_out, **VIGNETTE), written[-1], quality=94)
    if punchier:
        written.append(out_dir / "linkedin-banner-1584x396-punchier.jpg")
        save_lab(vignette(punch(jpeg(li_out, 94)), **VIGNETTE), written[-1])
    print("wrote", *(p.name for p in written))


def mock(header, out_path, screenshot=PRIVATE_REF / "x-iphone-profile-screenshot.png",
         banner=PRIVATE_REF / "x-banner-in-screenshot.jpg"):
    """Composite an X header into the iPhone profile screenshot, keeping X's UI on top.

    X's iOS profile shows the banner at full height (1448x483 in a 1206-wide screenshot),
    cropping about 8% off each side; the status bar and Dynamic Island cover the top 31%.
    """
    ph = np.asarray(Image.open(screenshot).convert("RGB"), dtype=np.float32)
    if ph.shape[1] != 1206 or ph.shape[0] < 700:
        # The banner placement, island, buttons and avatar below were fitted to a
        # 1206-px-wide iPhone screenshot; another resolution needs them refitted.
        sys.exit(f"mock: expected a 1206-px-wide iPhone screenshot, got {ph.shape[1]}x{ph.shape[0]}")
    H, W, OX = 483, 1448, 121

    def mapped(p):
        return np.asarray(Image.open(p).convert("RGB").resize((W, H), Image.LANCZOS), dtype=np.float32)[:, OX:OX + 1206]

    old = mapped(banner)
    new = mapped(header)
    top = ph[:H].copy()
    yy, xx = np.mgrid[0:H, 0:1206]
    diff = np.abs(top - old).max(-1)
    # Dynamic Island: the near-black pill in its window. Dark banner artwork there would
    # inflate the fit, so the pixels the old banner can't explain must span the same box.
    window = (yy > 25) & (yy < 170) & (xx > 300) & (xx < 950)
    ys, xs = np.nonzero((top.max(-1) < 45) & window)
    us, ux = np.nonzero((top.max(-1) < 45) & (diff > 40) & window)
    if (len(us) < 2000 or not (250 <= xs.max() - xs.min() <= 650 and 70 <= ys.max() - ys.min() <= 130)
            or max(abs(xs.min() - ux.min()), abs(xs.max() - ux.max()), abs(ys.min() - us.min()), abs(ys.max() - us.max())) > 6):
        sys.exit("mock: couldn't isolate the Dynamic Island: dark banner art touches it, or --banner isn't the banner the screenshot shows")
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    rr = (y1 - y0) / 2
    cxl, cxr, cy = x0 + rr, x1 - rr, (y0 + y1) / 2
    pill = ((xx >= cxl) & (xx <= cxr) & (yy >= y0) & (yy <= y1)) | ((xx - cxl) ** 2 + (yy - cy) ** 2 <= rr * rr) | ((xx - cxr) ** 2 + (yy - cy) ** 2 <= rr * rr)
    circles = [(108, 270, 60), (953, 270, 60), (1098, 270, 60)]
    incirc = np.zeros((H, 1206), bool)
    for cx, cyy, r in circles:
        incirc |= (xx - cx) ** 2 + (yy - cyy) ** 2 <= (r + 2) ** 2
    avatar = (xx - 147) ** 2 + (yy - 565) ** 2 <= 128 ** 2
    status = ((xx > 95) & (xx < 270)) | ((xx > 935) & (xx < 1125))
    # X darkens the banner under the status bar; measure that per row and reapply it.
    clean = ~incirc & ~avatar & ~status & (diff < 60) & ~pill
    gain = np.ones(H, np.float32)
    for y in range(H):
        m = clean[y]
        if m.sum() > 50:
            gain[y] = (np.median(top[y][m], 0) / np.maximum(np.median(old[y][m], 0), 1)).mean()
    gain = np.convolve(gain, np.ones(15) / 15, mode="same")
    gain[:8], gain[-8:] = gain[8], gain[-9]
    out = new * np.clip(gain, 0.5, 1.2)[:, None, None]
    bat = (xx >= 1024) & (xx <= 1118) & (yy >= 74) & (yy <= 122)
    st = status & (yy > 55) & (yy < 140) & ~bat  # the battery gets its own pass below
    # Clock and icons: white at partial opacity over the scrimmed old banner (top =
    # a*white + (1-a)*gain*old), so bright banner art behind them isn't mistaken for UI.
    bg = old * np.clip(gain, 0.5, 1.2)[:, None, None]
    wa = np.clip(((top - bg) / np.maximum(255 - bg, 1)).min(-1), 0, 1) * st
    out = out * (1 - wa[..., None]) + 255 * wa[..., None]
    qx = np.clip(xx, cxl, cxr)
    sd = np.hypot(xx - qx, yy - cy) - rr - 0.5
    out = out * (1 - np.clip(1.0 - sd, 0, 1)[..., None])
    inner = sd < -3
    out[inner] = top[inner]
    # Battery: white UI at partial opacity over the banner. Solve each pixel's opacity
    # against the old banner (top = a*white + (1-a)*old), then lay it over the new one,
    # so its translucent body and knocked-out digits show the new banner.
    ba = np.clip(((top - old) / np.maximum(255 - old, 1)).mean(-1), 0, 1) * bat
    out = out * (1 - ba[..., None]) + 255 * ba[..., None]
    aa = np.clip((diff - 20) / 30, 0, 1) * avatar
    out = out * (1 - aa[..., None]) + top * aa[..., None]
    blur = np.asarray(Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14)), dtype=np.float32)
    lum_ph, lum_old = top.mean(-1), old.mean(-1)
    for cx, cyy, r in circles:  # translucent round buttons
        d = np.hypot(xx - cx, yy - cyy)
        m = d <= r
        icon = m & (lum_ph > 170)
        body = m & ~icon & (d < r - 2)
        kk = np.median(lum_ph[body] / np.maximum(lum_old[body], 1))
        tint = np.median(top[body], axis=0) - kk * np.median(old[body], axis=0)
        edge = np.clip(r + 0.5 - d, 0, 1)[m]
        out[m] = out[m] * (1 - edge[:, None]) + (blur[m] * kk + tint) * edge[:, None]
        out[icon] = top[icon]
    res = ph.copy()
    res[:H] = out
    Image.fromarray(np.clip(res, 0, 255).astype(np.uint8)).save(out_path)
    print("wrote", out_path)


def flag(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "build":
        ref = flag("--ref", HERE / "look-reference.jpg")
        build(sys.argv[2], sys.argv[3], ref=ref, punchier="--no-punch" not in sys.argv)
    elif len(sys.argv) >= 4 and sys.argv[1] == "mock":
        mock(sys.argv[2], sys.argv[3],
             screenshot=flag("--screenshot", PRIVATE_REF / "x-iphone-profile-screenshot.png"),
             banner=flag("--banner", PRIVATE_REF / "x-banner-in-screenshot.jpg"))
    else:
        print(__doc__)
        sys.exit(2)

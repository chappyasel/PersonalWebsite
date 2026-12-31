# Makes the dark bezels from the Weightlifting App's light ones (Apple's iPhone 18 Pro Max and
# iPhone Duo product bezels through a 246-to-234 gradient map). Their levels run from 234
# (Apple's white) to 246 (Apple's black), so this maps them back out to a dark titanium.
# The closed Duo is also turned to stand like a tent, its hinge on top.
# Usage: uv run --with pillow --with numpy python dark-bezel.py <WeightliftingApp>/screenshots/frames
import sys
from pathlib import Path

import numpy as np
from PIL import Image

source, frames = Path(sys.argv[1]), Path(__file__).parent / "frames"
dark, light = np.array([20.0, 20.0, 22.0]), np.array([120.0, 120.0, 124.0])
for name in ("iphone-18-pro-max", "duo-inner", "duo-outer"):
    image = np.asarray(Image.open(source / f"{name}.png").convert("RGBA")).astype(float)
    rgb, alpha = image[..., :3], image[..., 3:]
    level = rgb.mean(axis=2, keepdims=True)
    # 0 where Apple drew black, 1 where it drew white
    t = np.clip((246.0 - level) / 12.0, 0, 1)
    # The Duo's camera hole is dark already.
    out = np.where(level < 200, rgb, dark + t * (light - dark))
    bezel = Image.fromarray(np.concatenate([out, alpha], axis=2).astype(np.uint8), "RGBA")
    mask = Image.open(source / f"{name}-mask.png")
    if name == "duo-outer":
        name = "duo-standing"
        bezel, mask = (x.transpose(Image.Transpose.ROTATE_270) for x in (bezel, mask))
    bezel.save(frames / f"{name}-dark.png", optimize=True)
    mask.save(frames / f"{name}-mask.png", optimize=True)
    print("wrote", name)

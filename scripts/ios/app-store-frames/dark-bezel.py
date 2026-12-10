# Makes the dark bezel from the Weightlifting App's light one (Apple's iPhone 18 Pro Max
# product bezel through a 246-to-234 gradient map). Its levels run from 234 (Apple's white)
# to 246 (Apple's black), so this maps them back out to a dark titanium.
# Usage: uv run --with pillow --with numpy python dark-bezel.py
from pathlib import Path

import numpy as np
from PIL import Image

frames = Path(__file__).parent / "frames"
image = np.asarray(Image.open(frames / "iphone-18-pro-max.png").convert("RGBA")).astype(float)
rgb, alpha = image[..., :3], image[..., 3:]
# 0 where Apple drew black, 1 where it drew white
t = np.clip((246.0 - rgb.mean(axis=2, keepdims=True)) / 12.0, 0, 1)
dark, light = np.array([20.0, 20.0, 22.0]), np.array([120.0, 120.0, 124.0])
out = dark + t * (light - dark)
Image.fromarray(np.concatenate([out, alpha], axis=2).astype(np.uint8), "RGBA").save(
    frames / "iphone-18-pro-max-dark.png", optimize=True)
print("wrote", frames / "iphone-18-pro-max-dark.png")

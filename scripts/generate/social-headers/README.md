# Social headers

These scripts render the room and grade it into the X header (1500×500) and the LinkedIn banner (1584×396). The framing was approved on 2026-12-12. The color changed on 2026-12-29 to match the App Store header:

- The Golden Gate sits left of the shelf, and the sun is out of frame.
- The shelf is big, with little empty grass, and on iPhone it sits below the Dynamic Island.
- The sky is clear blue, the grass is green up to the horizon, and the shelf is crisp.

```bash
out=~/Desktop/Agents/social-headers/$(date +%F)
pnpm generate:social-headers "$out"
uv run scripts/generate/social-headers/headers.py mock "$out/x-header-1500x500.jpg" "$out/mock.png"
```

The first command renders the room from production into `room.png`, which takes about a minute. It then writes `x-header-1500x500.jpg` and `linkedin-banner-1584x396.jpg`. The rendered and graded images are personal artifacts, so write them under `~/Desktop/Agents/social-headers/`, not into the repo.

The second command places the X header in an iPhone screenshot of the X profile, so you can check it before uploading. X on iPhone shows the banner at full height but crops about 8% off each side, and the status bar and Dynamic Island cover the top 31%. That screenshot, and the banner X was showing in it, stay out of this public repo, in `~/Desktop/Agents/social-headers/ref/`. Pass `--screenshot` and `--banner` to use a newer pair. The layout is fitted to a 1206-px-wide screenshot, and `mock` stops with an error on any other width.

The scripts need Google Chrome, which Playwright drives through `channel: "chrome"`, and `uv`.

## What each step does

`capture.mjs` loads `/?screenshot=1` in headless Chrome with Metal and renders a 1500×603 viewport at 3x. It passes `screenshot-fov=24`, `screenshot-dolly=6`, `screenshot-tilt=0` and `screenshot-grass-patches=0`.

- **fov 24:** the telephoto look. It makes the background large compared with the shelf, which moves the bridge to the left and the sun out of frame. 24 is the parameter's floor, so `headers.py` crops in the rest of the way: 1.45x for X and 1.16x for LinkedIn.
- **tilt 0:** lowers the horizon, so the bridge clears the iPhone status bar. Tilt moves the horizon but not the shelf, because screenshot mode re-aims at the shelf.
- **dolly 6:** a positive dolly moves the camera back.
- **grass-patches 0:** evens out the lawn's light and dark color patches. A dark one sits where the Books shelf would stand, and in a header it looks like that hidden shelf's shadow.
- **fog 0.25, far-fog 0.4:** `--fog` keeps that share of the room's fog near the shelf, and `--far-fog` at the horizon. At full strength, the fog between the camera and the shelf turns the grass teal and the props grey, because this camera stands much farther back than a visitor does. No grade removed that cleanly. The room has no parameter for it, so `capture.mjs` patches the shaders in its own browser and stops with an error when it can't find them. The live site doesn't change.
- **Finer far grass (`FINER`):** the room plants its far hill with a few huge tufts and hides them in fog and lens blur, which keeps it fast. This lens magnifies them into dark stripes. The capture plants 22 times as many on the hill and 4 times as many in the middle, much narrower, and eases the blur from 2 to 0.6. It edits the site's scripts in its own browser and stops with an error when a pattern no longer matches once. The render already runs at Cinematic+, the room's top level.
- **Other options:** `--origin http://localhost:3000`, `--theme dark`, `--params` and `--settle-ms`.

`headers.py build` gives both crops the same light grade:

1. **Crop:** a window around the shelf.
2. **Corner:** the sun's warm haze at top left is cooled.
3. **Skyline:** the bridge and the city get more contrast against the sky in their row, so they read through the haze.
4. **Tone:** midtones get a little deeper and colors a little stronger.
5. **Vignette:** the corners lose a little light. The room has its own vignette, but it is fitted to the full render and the crops cut most of it off.

## Changing the look

- **Haze:** `--fog` and `--far-fog` on the capture. Lower is crisper.
- **Contrast and color:** `TONE["contrast"]` and `TONE["chroma"]`. `SKYLINE["red"]` sets how far the bridge stands out, and `SKYLINE["gain"]` the city.
- **Vignette:** `VIGNETTE["amount"]` is the share of light lost at the very corners, and `VIGNETTE["start"]` is where the falloff begins, from 0 at the center to 1 at the corner.
- **Framing:** if the camera, the viewport or the room's layout changes, update `X_CROP` and `LI_CROP`. Each is a zoom plus a top edge in CSS pixels. `SKYLINE["fade"]` is where the sky ends, in the same pixels.

## Known problems

- The fog bank drifts, and screenshot mode has no parameter that pins it, so two renders can differ. Butterflies move too. Render two or three times and keep the one with the clearest bridge and nothing in front of the shelf.
- Raising the grass toward green in the grade, over a foggy render, tinted the shelf yellow and the horizon murky. Thin the fog instead.
- Local-contrast and clarity passes leave halos around the shelf.
- `browser.close()` can hang on an orphaned crashpad process, so `capture.mjs` gives up on it after 5 s.

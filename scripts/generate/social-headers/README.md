# Social headers

These scripts render the room and grade it into the X header (1500×500) and the LinkedIn banner (1584×396). The look was approved on 2026-12-12:

- The Golden Gate sits left of the shelf, and the sun is out of frame.
- The shelf is big, with little empty grass, and on iPhone it sits below the Dynamic Island.
- The color is neutral-cool, matched to the blue sky and palm-leaf green behind the profile photo.

```bash
out=~/Desktop/Agents/social-headers/$(date +%F)
pnpm generate:social-headers "$out"
uv run scripts/generate/social-headers/headers.py mock "$out/x-header-1500x500.jpg" "$out/mock.png"
```

The first command renders the room from production into `room.png`, which takes about a minute. It then writes three files: `x-header-1500x500.jpg`, `linkedin-banner-1584x396.jpg` and `linkedin-banner-1584x396-punchier.jpg`. The rendered and graded images are personal artifacts, so write them under `~/Desktop/Agents/social-headers/`, not into the repo.

The second command places the X header in an iPhone screenshot of the X profile, so you can check it before uploading. X on iPhone shows the banner at full height but crops about 8% off each side, and the status bar and Dynamic Island cover the top 31%. That screenshot, and the banner X was showing in it, stay out of this public repo, in `~/Desktop/Agents/social-headers/ref/`. Pass `--screenshot` and `--banner` to use a newer pair. The layout is fitted to a 1206-px-wide screenshot, and `mock` stops with an error on any other width.

The scripts need Google Chrome, which Playwright drives through `channel: "chrome"`, and `uv`.

## What each step does

`capture.mjs` loads `/?screenshot=1` in headless Chrome with Metal and renders a 1500×603 viewport at 3x. It passes `screenshot-fov=24`, `screenshot-dolly=6`, `screenshot-tilt=0` and `screenshot-grass-patches=0`.

- **fov 24:** the telephoto look. It makes the background large compared with the shelf, which moves the bridge to the left and the sun out of frame. 24 is the parameter's floor, so `headers.py` crops in the rest of the way: 1.45x for X and 1.16x for LinkedIn.
- **tilt 0:** lowers the horizon, so the bridge clears the iPhone status bar. Tilt moves the horizon but not the shelf, because screenshot mode re-aims at the shelf.
- **dolly 6:** a positive dolly moves the camera back.
- **grass-patches 0:** evens out the lawn's light and dark color patches. A dark one sits where the Books shelf would stand, and in a header it looks like that hidden shelf's shadow.
- **Other options:** `--origin http://localhost:3000`, `--theme dark`, `--params` and `--settle-ms`.

For the X header, `headers.py build` does five things:

1. **Crop:** a window around the shelf.
2. **Row match:** each row's median Lab and spread move to the same row of `look-reference.jpg`. This carries over the reference's brightness, contrast and color, and it removes haze.
3. **Cool:** Lab b drops by 4 everywhere except warm shelf pixels such as wood, the lamp and the books.
4. **Tone:** an S-curve plus a lift on L, 4 more points of cooling, and bright warm haze pulled to neutral.
5. **Vignette:** the corners lose light. The room has its own vignette, but it is fitted to the full render and the crops cut most of it off. The sun's haze at top left also takes the sky's color as it darkens, because darkening it alone turned it grey.

LinkedIn is a wider crop of the same render. Grading it on its own came out washed out, so it replays X's per-row transform at the same scene height, then the same cool and tone, then cools the top-left corner where the sun's glow sits. The vignette comes last, fitted to LinkedIn's own frame.

The approved pipeline saved a JPEG between steps, and the script keeps those round trips because they cool the result by about 0.5 Lab b. Before the vignette was added on 2026-12-23, they reproduced the approved X header byte for byte, and the LinkedIn banner matched in color, within 1/255 per pixel on average.

## Changing the look

- **Warmer or cooler:** `COOL` and `TONE["cool_amount"]`. Each point is about 1 Lab b. When you compare two crops, mean Lab b is a poor gauge, because more grass raises it. Compare the sky and the fog line instead.
- **Brightness and contrast:** `TONE["exposure"]` (8) and `TONE["contrast"]` (0.6).
- **Vignette:** `VIGNETTE["amount"]` is the share of light lost at the very corners, and `VIGNETTE["start"]` is where the falloff begins, from 0 at the center to 1 at the corner.
- **Framing:** if the camera, the viewport or the room's layout changes, update `X_CROP` and `LI_CROP`. Each is a zoom plus a top edge in CSS pixels, and LinkedIn's row mapping follows from them.
- **Reference look:** pass `--ref other.jpg`, which must have the same composition: sky, then a fog line, then grass.

## Known problems

- The fog bank drifts, and screenshot mode has no parameter that pins it, so two renders can differ. The grade absorbs some of the difference but not all of it. Render two or three times and keep the one with the clearest fog line under the bridge.
- Warming toward the skin tones in the profile photo came out too golden, and matching its teal came out too teal. Matching the sky and the palm leaves behind the subject worked.
- Local-contrast and clarity passes leave halos around the shelf.
- `browser.close()` can hang on an orphaned crashpad process, so `capture.mjs` gives up on it after 5 s.

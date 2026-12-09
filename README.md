# ascii christmas 🎄✨

> A 3D Christmas tree printed entirely in characters. Snap your fingers to build it.

![A spinning ASCII Christmas tree being built](docs/demo.gif)

Plain JavaScript and the Canvas API. No 3D library, no images, no backend.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/neetikapaliwal98/ascii-christmas.git
cd ascii-christmas
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173), then build the tree in five snaps:
**floor → tree → baubles → presents and train → star**. Extra snaps set off fireworks.

| Control | What it does |
| --- | --- |
| **M** | Turn on the snap microphone (the browser asks permission once). Sound is only measured, never recorded or sent |
| **Space** or click | Same as a snap (the 6th one turns the tree into the QR code) |
| **Q** (or a snap / click once the tree is built) | The tree flies apart into a scannable QR code for your link, and back again. Change the link in the **QR link** box (default is this repo) |
| **P** | Next colour palette |
| Drag | Spin the tree |
| Move the mouse | Sparkle trail, and characters move out of the way |
| **F** | Full screen (restarts from the beginning) |
| **R** | Start over |
| auto-build | The tree builds itself, no snaps needed |
| Format, Name, Palette | 16:9 or 9:16, an optional name under the greeting, four colour themes |
| intro | A 2-second terminal intro (decorative: `npx ascii-christmas` is not a published package) |
| Record video | Saves up to 30 seconds, including your cursor (no sound) |

## How it works

1. **Models** (`src/models.js`): branches, baubles, presents, train and floor are all clouds of 3D points.
2. **Projection** (`src/scene.js`): each point is rotated and given perspective. The screen is a grid of character cells, and the nearest point in each cell wins.
3. **Shading**: how much a point faces the light picks its shade of green and its character.
4. **Snaps** (`src/snap.js`): the microphone signal is high-pass filtered, and a sudden spike counts as a snap.
5. **Cursor push** (`src/push.js`): characters lean away from where the cursor has just been.
6. **Glow**: a ¼-size blurred copy is added back with `lighter`.
7. **Repeatable frames**: random numbers are seeded, so `window.app.renderAt(t)` draws the same frame every time.

## Export a smooth MP4

Needs [ffmpeg](https://ffmpeg.org). Keep `npm run dev` running, then in a second terminal:

```bash
npm i --no-save playwright && npx playwright install chromium
npm run export                      # 16:9
npm run export -- 1080x1920         # 9:16
```

The export builds the tree automatically and adds a scripted cursor sweep. Edit `path` in `scripts/export.mjs` to change it.

Made by **Nikki** · [@nikkilogsoff](https://instagram.com/nikkilogsoff)

MIT licensed.

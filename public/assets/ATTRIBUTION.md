# Third-party assets

Every file under `public/assets` is registered in `public/assets/manifest.json`
with its byte size and SHA-256 digest. The runtime loader refuses to build a
scene from bytes that do not match the manifest, so a swapped file is a hard
error rather than a silent visual change.

## Characters

### Fox — `characters/fox/Fox.glb`

- **License:** CC-BY 4.0
- **Source:** Khronos glTF Sample Assets
- **Credit:** Model by [PixelMannen](https://opengameart.org/content/fox-and-shiba),
  rigged and animated by [@tomkranis](https://sketchfab.com/tomkranis),
  export fixes by [@AsoboStudio](https://github.com/AsoboStudio) and
  [@scurest](https://github.com/scurest).
- **Modifications:** none to the file. At runtime the studio scales and grounds
  the model, and plays its embedded `Survey`, `Walk` and `Run` clips.

### CesiumMan — `characters/cesium-man/CesiumMan.glb`

- **License:** CC-BY 4.0
- **Source:** Khronos glTF Sample Assets (originally published by Cesium)
- **Credit:** Cesium / Analytical Graphics, Inc.
- **Modifications:** none to the file. At runtime the studio scales and grounds
  the model, plays its embedded walk animation, and retargets the studio's own
  humanoid clips onto its skeleton. The retargeted poses are new animation data;
  the mesh, skeleton and texture are unchanged.

## Software

- [Three.js](https://threejs.org) — MIT
- [Vite](https://vite.dev) — MIT
- [Playwright](https://playwright.dev) — Apache-2.0
- [FFmpeg](https://ffmpeg.org) — LGPL/GPL, installed by the runner, not vendored

CC-BY 4.0 licence text: <https://creativecommons.org/licenses/by/4.0/>

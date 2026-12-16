# AI Animation Studio

An AI-controlled 3D animation studio built on **Three.js**, controlled from a phone, with **deterministic frame rendering on GitHub Actions** and MP4 delivery through workflow artifacts.

> **Status: Phase 1 complete.** A five-second, 120-frame nursery scene renders from the cloud pipeline and validates as a playable H.264 MP4 — and two independent cloud renders of the same commit produce **byte-identical frames**. Later phases (GLB characters, broader environment/prop libraries, LLM director, full mobile production panel) are scaffolded but not claimed as finished.

**Verified runs**

- Preview 640×360: [run 49768790297](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49768790297) · Standard 1280×720: [run 49768814311](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49768814311)
- Cross-run determinism (12 frames, byte-identical): [run A](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49769631512) · [run B](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49769656433)
- Full Phase 1 report: [`docs/PHASE1-REPORT.md`](docs/PHASE1-REPORT.md)

<img src="docs/media/phase1-preview.png" alt="Pip dancing in the garden — 1280×720 cloud render" width="720" />

[`docs/media/phase1-preview.mp4`](docs/media/phase1-preview.mp4) — the 5-second, 120-frame, 720p render produced by GitHub Actions.

---

## What is actually working

| Capability | State |
| --- | --- |
| Three.js studio app (TypeScript + Vite) | ✅ working |
| Deterministic timestamp renderer (`seek(t)` → frame) | ✅ tested |
| Procedural rigged character + 7 reusable animation clips | ✅ working |
| Character DNA / identity manifests with SHA-256 fingerprints | ✅ tested |
| Garden / meadow / bedroom environments, props, 7 lighting presets | ✅ working |
| Keyframed cinematic camera, shot library | ✅ tested |
| Scene JSON schema + validation before execution | ✅ tested |
| Offline prompt → scene director (no API key needed) | ✅ tested |
| Chromium + SwiftShader WebGL2 rendering | ✅ verified on runner |
| GitHub Actions chunked render → FFmpeg MP4 → artifact | ✅ working |
| Mobile browser studio UI (scene / cast / camera / AI / render) | ✅ working |
| Local render bridge (`gh` dispatch + status) | ✅ working |
| GLB character import, facial morph targets, viseme lip-sync | ⛔ Phase 2 |
| Hosted LLM provider, dialogue/music assets, transitions | ⛔ Phase 4 |

---

## Architecture

```
project JSON  ──►  Timeline  ──►  StudioEngine.seek(t)
                                   ├─ scene visibility
                                   ├─ AnimationDirector (AnimationMixer, explicit action.time)
                                   ├─ facial rig (blink / emotion / speak)
                                   ├─ CinematicCamera (keyframe evaluation)
                                   ├─ environment update (clouds, lamps)
                                   └─ lighting preset + exposure
                                        │
                                        ▼
                              WebGL2 renderer → PNG data URL
                                        │
                         Playwright driver (Node) → frame_00000.png …
                                        │
                                  FFmpeg + ffprobe → animation.mp4
```

Key design rules:

1. **No wall clock in the renderer.** Frame `N` is rendered at exactly `N / fps`. Animation actions are *set*, never accumulated, so there is no drift between runs.
2. **No unseeded randomness.** Every procedural placement comes from `RandomStream(seed)`.
3. **Identity is immutable.** Characters are built from a DNA manifest; the identity hash is computed from that manifest and is checked when scenes are validated.
4. **AI cannot bypass the engine.** A planner returns a `ProjectSpec` that must pass `validateProject()` and can only reference existing characters, clips, environments and shots.

### Source layout

```
src/
  engine/StudioEngine.ts     deterministic scene build + seek + render
  renderer (frame capture)   inside StudioEngine (renderFramePNG)
  characters/dna.ts          Character DNA manifests, identity/asset hashes
  characters/rig.ts          procedural rig, face rig, materials
  animation/clips.ts         reusable authored AnimationClips
  animation/AnimationDirector.ts  timestamp-driven mixer + blending
  camera/CinematicCamera.ts  keyframe camera evaluation, shot library
  environments/index.ts      garden, meadow, bedroom
  props/library.ts           toy ball, chair, table, books, flower pot, kite
  lighting/presets.ts        nursery, indoor, sunset, daylight, night, cinematic, fantasy
  timeline/Timeline.ts       project → scene → local time
  scenes/validate.ts         schema validation for human + AI scenes
  ai/                        planner interface, offline director, remote provider
  ui/                        mobile studio shell
  types/                     the single source of truth for project/scene data
scripts/
  render-frames.ts           Playwright frame renderer (chunk aware)
  plan-chunks.ts             frame range planning for the Actions matrix
  assemble.ts                frame ordering, FFmpeg encode, ffprobe validation
  verify-webgl.ts            WebGL2 context + readback verification
  bridge.ts                  local `gh` bridge: dispatch, status, artifacts
  lib/                       static server, Chromium SwiftShader launcher
tests/
  engine.test.ts             determinism, camera, timeline, validation, director
  identity.test.ts           SHA-256 + character identity hashes
  e2e/studio.spec.ts         browser smoke test (render mode + phone shell)
```

---

## Running it

```bash
npm install
npm run dev          # http://127.0.0.1:5173  (phone browser can open this)
npm test             # unit tests
npm run typecheck
npm run build
```

Local tools that need a browser or ffmpeg:

```bash
npx playwright install chromium   # one-time, needs disk space
npm run verify:webgl              # proves WebGL2 + real pixel readback
node -e "…"                       # or use the cloud render below
```

### Render locally (small previews only)

```bash
npm run build
npm run render -- --project projects/demo-garden.json --preset preview --out frames
npm run assemble -- --frames-dir frames --fps 24 --expected 120 --out out/animation.mp4
```

### Render in the cloud (the intended path)

Either use the bridge from the studio UI, or dispatch directly:

```bash
gh workflow run render.yml \
  -f project=projects/demo-garden.json \
  -f preset=preview -f fps=24 -f chunkSize=60
gh run watch
```

The workflow:

1. `plan` — computes frame count and chunk ranges from the project JSON.
2. `render` — matrix job per chunk; installs Node, Playwright Chromium, FFmpeg; verifies WebGL2 with SwiftShader; renders only its frame range.
3. `assemble` — downloads all chunk artifacts, verifies every frame is present, encodes H.264, validates with ffprobe, uploads `render-output` (MP4 + preview PNG + reports).

Chunking keeps one bad frame range from destroying a long render; each chunk uploads independently.

### Local bridge (phone → GitHub)

```bash
npm run bridge     # http://127.0.0.1:8787, requires authenticated gh + git
```

`POST /api/render` writes the edited project into `public/projects/`, commits and pushes it, then dispatches `render.yml`. `GET /api/status` returns the latest run and its artifacts. The token never reaches the browser — `gh` holds it.

---

## Render presets

| Preset | Resolution | Use |
| --- | --- | --- |
| `preview` | 640×360 | fast scene checks |
| `standard` | 1280×720 | normal production |
| `high` | 1920×1080 | final quality |

Default 24 fps; `fps=0` in workflow inputs means "use the project's fps".

## Scene schema (excerpt)

```json
{
  "schemaVersion": 1,
  "id": "demo-garden",
  "fps": 24,
  "scenes": [{
    "id": "scene-1",
    "duration": 5,
    "environment": { "id": "garden", "seed": 12 },
    "lighting": { "preset": "nursery" },
    "characters": [{
      "characterId": "pip",
      "position": [0, 0, 0.4],
      "animation": { "clipId": "dance", "loop": true },
      "expression": { "emotion": "happy" }
    }],
    "props": [{ "propId": "toyBall", "position": [1.15, 0, 0.95] }],
    "camera": [{
      "kind": "dolly", "start": 0, "duration": 5,
      "from": { "position": [0, 2.7, 8.6], "target": [0, 1, 0], "fov": 42 },
      "to":   { "position": [0.85, 1.72, 4.4], "target": [0, 1.05, 0.3], "fov": 38 }
    }]
  }]
}
```

Everything is validated before a scene is built. Unknown characters, clips, environments or materials are hard errors, never silent fallbacks.

---

## Limitations (honest list)

- **Character quality.** Characters are procedural, stylised, and built from primitives. This is a foundation for a production pipeline, not a sculpted/rigged character pack. GLB import is designed for but not implemented yet.
- **No facial morph targets or viseme lip-sync** yet. The face rig does blink, emotion and an open/close mouth driven by the scene clock.
- **No audio assets shipped.** `assemble.ts` can mux an audio file (`--audio`) and the workflow exposes the input, but music/voice generation is a Phase 4 concern.
- **Rendering is software (SwiftShader).** A 1080p frame takes seconds, not milliseconds. Phone never renders final output.
- **Artifacts expire** (3 days for chunk frames, 14 days for the final output), and Actions minutes/storage are finite.
- **One render concurrency group** per branch: simultaneous renders queue instead of racing.

## Cost and quota notes

- Public repositories use standard GitHub-hosted runners with no charge for the minutes used by this workflow, subject to GitHub's fair-use limits.
- Private repositories consume included minutes (2,000/month on Free), and macOS/GPU runners are not used here.
- No paid service is required: Three.js, Vite, Playwright, Chromium, FFmpeg and GitHub Actions are free/open source. An LLM key is optional and never required for manual scene creation or rendering.

## Roadmap

- **Phase 2** — GLB pipeline, permanent asset storage, morph targets, viseme lip-sync, animation state machine, asset hashing on files.
- **Phase 3** — environment/prop libraries, material presets, camera rigs and transitions, quality profiling on the runner.
- **Phase 4** — hosted LLM director through a server-side proxy, richer scene planning, audio event planning.
- **Phase 5** — full mobile production panel (projects, timeline editing, logs, artifact preview, download).

See `docs/ROADMAP.md` for the phase acceptance criteria.

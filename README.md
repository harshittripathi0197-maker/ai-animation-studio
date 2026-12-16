# AI Animation Studio

An AI-controlled 3D animation studio built on **Three.js**, controlled from a phone, with **deterministic frame rendering on GitHub Actions** and MP4 delivery through workflow artifacts.

> **Status: Phase 1 complete, Phase 2 implemented.** Phase 1 proves the deterministic cloud pipeline: a five-second, 120-frame scene renders to a playable H.264 MP4, and two independent cloud renders of the same commit produce **byte-identical frames**. Phase 2 adds hash-verified GLB characters, bone-map retargeting, morph-target faces with viseme lip-sync, layered animation and a silhouette-based identity test. Later phases (environment/prop libraries, LLM director, full mobile production panel) remain open.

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
| GLB characters with SHA-256 manifest verification | ✅ working |
| Bone-map retargeting of shared clips onto GLB skeletons | ✅ working |
| Morph-target mouth / eyelids / brows + text → viseme lip-sync | ✅ working |
| Weighted animation layers (state machine) | ✅ working |
| Identity triptych: one silhouette across three environments | ✅ working (CI job) |
| Hosted LLM provider, dialogue/music assets, transitions | ⛔ Phase 4 |

---

## The cast

| Character | Kind | Identity | Clips |
| --- | --- | --- | --- |
| Pip | procedural (`procedural-rig@1`) | own DNA manifest | 7 shared clips + morph-target face |
| Lumi | procedural (`procedural-rig@1`) | own DNA manifest | 7 shared clips + morph-target face |
| Fox | GLB (`glb@2`, hash-pinned) | `d97044e7…` | embedded `Survey`, `Walk`, `Run` |
| CesiumMan | GLB (`glb@2`, hash-pinned) | `b7001eae…` | embedded walk + all shared humanoid clips retargeted |

GLB models are CC-BY 4.0; attribution is in
[`public/assets/ATTRIBUTION.md`](public/assets/ATTRIBUTION.md).

---

## Architecture

```
project JSON  ──►  Timeline  ──►  StudioEngine.seek(t)
                                   ├─ scene visibility
                                   ├─ AnimationDirector (AnimationMixer, explicit action.time)
                                   ├─ facial rig (morph targets: visemes, blink, brows)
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
5. **External bytes are verified, not trusted.** Every GLB is fetched through `assets/manifest.json` (size + SHA-256) before `GLTFLoader` sees it; the character DNA pins the same digest. A changed file fails the build instead of quietly changing the cast.

### Source layout

```
src/
  engine/StudioEngine.ts     deterministic scene build + seek + render
  renderer (frame capture)   inside StudioEngine (renderFramePNG)
  characters/dna.ts          Character DNA manifests, identity/asset hashes
  characters/rig.ts          procedural rig, morph-target face rig, materials
  characters/glbCharacter.ts GLB instance: normalise, ground, embedded + retargeted clips
  characters/build.ts        procedural / GLB dispatch
  assets/manifest.ts         manifest fetch + SHA-256 verification (no trust on read)
  assets/glb.ts              verified, cached GLTFLoader parse
  assets/preload.ts          preload every GLB a project needs
  animation/clips.ts         reusable authored AnimationClips
  animation/retarget.ts      rest-pose-compensated bone-map retargeting
  animation/visemes.ts       deterministic text → phoneme track → mouth weights
  animation/AnimationDirector.ts  timestamp-driven mixer, blend + weighted layers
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
  hash-assets.ts             regenerates public/assets/manifest.json (--check in CI)
  identity-check.ts          silhouette triptych test across three scenes
  plan-chunks.ts             frame range planning for the Actions matrix
  assemble.ts                frame ordering, FFmpeg encode, ffprobe validation
  verify-webgl.ts            WebGL2 context + readback verification
  bridge.ts                  local `gh` bridge: dispatch, status, artifacts
  lib/                       static server, Chromium SwiftShader launcher
tests/
  engine.test.ts             determinism, camera, timeline, validation, director
  identity.test.ts           SHA-256 + character identity hashes
  phase2.test.ts             retargeting math, morph face, visemes, asset manifest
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
npm run assets:hash  # regenerate public/assets/manifest.json after adding an asset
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

GLB assets need a WebGL2 implementation that actually rasterises. The phone can
parse and build the scene but cannot draw it, so visual checks belong in CI:

```bash
npm run build
npm run identity:check   # GitHub runner / SwiftShader only
```

### Render in the cloud (the intended path)

Either use the bridge from the studio UI, or dispatch directly:

```bash
gh workflow run render.yml \
  -f project=projects/phase2-showcase.json \
  -f preset=preview -f fps=24 -f chunkSize=60
gh run watch
```

The workflow:

1. `plan` — computes frame count and chunk ranges from the project JSON.
2. `render` — matrix job per chunk; installs Node, Playwright Chromium, FFmpeg; verifies WebGL2 with SwiftShader; verifies the asset manifest; renders only its frame range.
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
      "animation": {
        "clipId": "wave",
        "loop": true,
        "layers": [{ "clipId": "idle", "weight": 0.3, "from": 2, "to": 4 }]
      },
      "expression": {
        "emotion": "happy",
        "dialogue": { "text": "Hello! I am Pip.", "from": 0.4, "to": 3.4 }
      }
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

`dialogue` is turned into a timestamped phoneme track and sampled per frame; it
needs a morph-target face (procedural characters). `layers` blends a second clip
over the base with a fade window. Everything is validated before a scene is
built; unknown characters, clips, environments or materials are hard errors,
never silent fallbacks, and a shared clip is rejected on a GLB character that
has no bone map to retarget it onto.

---

## Limitations (honest list)

- **Procedural character quality.** Pip and Lumi are stylised, built from primitives and share one rig. The bundled GLB characters are sample assets, not a character pack.
- **Lip-sync is rule-based, not audio-aligned.** Text becomes phonemes by spelling rules fitted to the speaking window. There is no forced alignment against recorded audio, and GLB characters have no morph-target face, so only procedural characters speak.
- **Retargeting is rotation-only and approximate.** Rest-pose compensation preserves each joint's world-space rotation, but translation/scale tracks (root motion, exact foot planting) are dropped and IK is not solved, so feet can slide. The bundled CesiumMan bone map covers 9 canonical joints, not hands or lower legs.
- **The identity test needs real rasterisation.** It compares silhouettes and colour frames in Chromium on the runner; the phone can build the scene but cannot draw it.
- **No audio assets shipped.** `assemble.ts` can mux an audio file (`--audio`) and the workflow exposes the input, but music/voice generation is a Phase 4 concern.
- **Rendering is software (SwiftShader).** A 1080p frame takes seconds, not milliseconds. Phone never renders final output.
- **Artifacts expire** (3 days for chunk frames, 14 days for the final output), and Actions minutes/storage are finite.
- **One render concurrency group** per branch: simultaneous renders queue instead of racing.

## Cost and quota notes

- Public repositories use standard GitHub-hosted runners with no charge for the minutes used by this workflow, subject to GitHub's fair-use limits.
- Private repositories consume included minutes (2,000/month on Free), and macOS/GPU runners are not used here.
- No paid service is required: Three.js, Vite, Playwright, Chromium, FFmpeg and GitHub Actions are free/open source. An LLM key is optional and never required for manual scene creation or rendering.

## Roadmap

- **Phase 2 ✅** — GLB pipeline, permanent asset storage, morph targets, viseme lip-sync, animation state machine, asset hashing on files.
- **Phase 3** — environment/prop libraries, material presets, camera rigs and transitions, quality profiling on the runner.
- **Phase 4** — hosted LLM director through a server-side proxy, richer scene planning, audio event planning.
- **Phase 5** — full mobile production panel (projects, timeline editing, logs, artifact preview, download).

See `docs/ROADMAP.md` for the phase acceptance criteria.

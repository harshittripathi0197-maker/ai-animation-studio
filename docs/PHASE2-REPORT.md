# Phase 2 report — GLB cast, retargeting, morph lip-sync, identity

Phase 2 turns the Phase 1 foundation into a character pipeline: external GLB
assets that are verified before use, a shared clip library that can be
retargeted onto a foreign skeleton, a real morph-target face driven by a
phoneme track, weighted animation layers, and a visual identity test that
compares the same character across three different worlds.

All heavy work runs on GitHub runners. The phone is used for editing and
control, not for rendering.

## What was built

### 1. Hash-verified asset pipeline

- `scripts/hash-assets.ts` walks `public/assets`, writes
  `public/assets/manifest.json` with each file's byte size and SHA-256, and
  embeds licence/source provenance. `npm run assets:hash -- --check` fails if
  the committed manifest is stale; both the unit and visual CI jobs run it.
- `src/assets/manifest.ts` fetches an asset, compares size and digest against
  the manifest, and only then returns the bytes. A mismatch is a hard error.
- `src/assets/glb.ts` parses the verified bytes once, caches the result, and
  `SkeletonUtils.clone` gives each placement its own skeleton.
- `src/characters/dna.ts` pins the same digest (`assetSha256`) into the
  character's asset hash, so identity and bytes cannot drift apart.
- Vite is configured with `build.assetsDir: 'static'`, so bundled JS/CSS never
  overwrite `dist/assets` (the hash-verified public files).

Bundled characters:

| Character | File | Bytes | SHA-256 (first 16) | Licence |
| --- | --- | --- | --- | --- |
| Fox | `characters/fox/Fox.glb` | 162,852 | `d97044e701822bac` | CC-BY 4.0 |
| CesiumMan | `characters/cesium-man/CesiumMan.glb` | 438,044 | `b7001eaeea8254bd` | CC-BY 4.0 |

Attribution ships in `public/assets/ATTRIBUTION.md` and in the manifest.

### 2. GLB characters without coordinate-system guesswork

`buildGlbCharacter` clones the asset, scales to a declared height, grounds it at
`y = 0`, centres it on x/z, and exposes clips under project clip ids. Two facts
were measured before writing the loader rather than assumed:

- glTF is always Y-up. CesiumMan's `Z_UP` node already contains the Z-up →
  Y-up conversion, so an extra X rotation would have laid it on its back.
  The loader now applies only an optional facing yaw.
- Fox is authored 79 units tall and 154 units long (tail included). It is
  normalised to 0.85 m, which keeps it believable beside 1.4–1.6 m characters.

Measured after normalisation (in Chromium, from the built scene):

| Character | World bounds min → max | Height |
| --- | --- | --- |
| Fox | `(-0.14, 0, -0.83)` → `(0.14, 0.85, 0.83)` | 0.85 m |
| CesiumMan | `(-0.61, 0, -0.17)` → `(0.61, 1.62, 0.17)` | 1.62 m |

### 3. Bone-map retargeting

Shared clips are authored against canonical joint names (`hips`, `spine`,
`chest`, `head`, `armL_upper`, …). `src/animation/retarget.ts` rewrites a clip's
rotation tracks onto a target skeleton with rest-pose compensation:

```
deltaLocal    = inverse(qSourceRestLocal) · qSourceKey
deltaWorld    = qSourceRestWorld · deltaLocal · inverse(qSourceRestWorld)
qTargetLocal  = qTargetRestLocal · inverse(qTargetRestWorld) · deltaWorld · qTargetRestWorld
```

The unit test applies a retargeted track to a differently oriented target
skeleton and checks that the resulting **world** rotation equals
`key · targetRestWorld` within `1e-4`, and that it is far from the rest pose.

CesiumMan's map now follows the real chain — torso root, spine, chest, neck,
head, shoulders, elbows, hands, hips, knees, feet — after an earlier version
pointed the upper arm at the *elbow* and bent the wave sideways. That mistake
was caught in the rendered frame and fixed; a unit test pins the mapping.

Honest limits: rotation tracks only. Root motion, exact foot planting and IK are
not retargeted, so feet can slide on a long walk. Only the 17 mapped joints
move; unmapped bones (fingers, toes) keep their rest pose.

### 4. Morph-target face and viseme lip-sync

`src/characters/rig.ts` now builds real morph targets with per-target normals:

- mouth: `jawOpen`, `smile`, `pucker`, `press`
- eyelids: `close`
- brows: `raise`, `furrow`

`src/animation/visemes.ts` turns dialogue text into a deterministic viseme
track (`AA EE IH OH OO UH MM FV TH L WQ`, plus `REST`), fits it exactly into the
speaking window, and samples overlapping triangular windows per frame. Weights
are normalised, so transitions are smooth and reproducible; nothing depends on
audio or wall-clock time.

The face rig maps viseme weights onto the same morph targets. A test asserts
`AA` opens the jaw (`> 0.8`) while `MM` closes it (`< 0.05`), and that morph
normals exist for every target.

### 5. Animation state machine

`AnimationDirector` now supports weighted overlay layers in addition to the
primary clip and one crossfade:

```json
"animation": {
  "clipId": "fox-walk",
  "layers": [{ "clipId": "fox-survey", "weight": 0.35, "from": 2.2, "to": 4, "fade": 0.6 }]
}
```

Each layer has a fade window evaluated as a pure function of scene time; the
base clip yields weight (`1 - min(0.85, Σ layers)`), so a pose never collapses.
Validation and the UI only offer clips a character can actually play: shared
clips require a procedural rig or a bone map, and GLB-only characters are
limited to their embedded clips.

### 6. Identity triptych

`public/projects/identity-triptych.json` places the same character with the
same clip offset and the same static camera in the garden, the bedroom and the
meadow. `scripts/identity-check.ts` renders, at the same local time in each
scene:

1. a character-only silhouette — layer 1, white override material, black
   background, tone mapping disabled so exposure cannot tint the matte;
2. the full colour frame.

The silhouette PNGs must be byte-identical; colour frames must differ; and
silhouette coverage must exceed 1% so a blank image cannot pass.

CI result (run [49777832206](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49776316332)):

| Scene | Silhouette SHA-256 | Coverage | Colour SHA-256 |
| --- | --- | --- | --- |
| garden | `89af2e1b…` | 5.02% | `c13e9f31…` |
| room | `89af2e1b…` | 5.02% | `74b06723…` |
| meadow | `89af2e1b…` | 5.02% | `dcbe4505…` |

One silhouette, three worlds. The `identity-check` artifact keeps the report
and all six PNGs.

## The showcase project

`public/projects/phase2-showcase.json` — 12 s, 288 frames at 24 fps, three
scenes:

1. **Pip speaks** (garden) — morph-target face, dialogue
   “Hello! I am Pip. Welcome to the animation studio.” fitted into 0.35–3.6 s,
   waving and looking at the camera.
2. **CesiumMan waves** (bedroom) — a shared humanoid clip retargeted onto the
   GLB skeleton, then a deterministic crossfade to retargeted idle.
3. **Fox walks** (meadow) — the asset's embedded `Walk` clip with a later
   `Survey` layer fading in, proving both clip sources coexist.

Cloud render (preview 640×360): run
[49782567999](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49777848453)
— 288/288 frames, H.264, 12.0 s, validated by ffprobe; runs [49777848453](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49777848453) and [49782567999](https://github.com/harshittripathi0197-maker/ai-animation-studio/actions/runs/49782567999)

Stills: `docs/media/phase2-*.png`; video: `docs/media/phase2-showcase.mp4`. Clockwise from top-left: frame 1.5s, 5.2s, 9.8s during Pip's garden speech, CesiumMan's wave, and Fox's walk.

## Verification summary

| Check | Where | Result |
| --- | --- | --- |
| Typecheck + build | CI `unit` job | passing |
| 39 unit tests (determinism, hashing, retargeting, visemes, assets, schema) | CI `unit` job | passing |
| Asset manifest freshness | both CI jobs | passing |
| WebGL2 + pixel readback (SwiftShader) | CI `visual` job | passing |
| Identity triptych (1 silhouette, 3 distinct colour frames) | CI `visual` job | passing |
| GLB scene build + clips present | Chromium, built bundle | verified |
| Wave raises the hand above the head | Chromium, built scene | 0.93 m → 1.59 m (head 1.28 m) |
| Fox walk lifts a paw | Chromium, built scene | 0.01 m → 0.10 m |
| Cloud render of the showcase | GitHub Actions | 288/288 frames, MP4 |

## Limitations carried forward

- Retargeting is rotation-only and approximate when several joints in a chain
  are animated; foot contact can slide. IK or a foot-lock pass is future work.
- Lip-sync is rule-based from text; there is no forced alignment to recorded
  audio. GLB characters have no face, so only procedural characters speak.
- The Fox and CesiumMan are sample assets with simple materials; they are not a
  production character pack.
- The identity test samples one frame per scene; it proves rig/pose identity,
  not every frame of every clip.
- The phone can build and validate GLB scenes but cannot rasterise them; visual
  truth always comes from the runner.

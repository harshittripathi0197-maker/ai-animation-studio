# Roadmap and acceptance criteria

Each phase must leave `main` in a working state: typecheck, build, unit tests and at least one real cloud render.

## Phase 1 — Foundation and first cloud render ✅

- Public repo, TypeScript + Vite + Three.js.
- Procedural stylised character with a reusable rig, 7 animation clips, facial rig.
- Garden environment, props, lighting presets, keyframed camera.
- Deterministic timestamp renderer (no wall clock, seeded procedural content).
- Playwright + Chromium with SwiftShader; WebGL2 verified by real pixel readback.
- GitHub Actions: chunked frame rendering, FFmpeg encode, ffprobe validation, artifacts.
- 5 s / 120 frame / 24 fps preview render produced and verified.
- Mobile browser UI and `gh`-backed render bridge.

## Phase 2 — Character and animation production system ✅

Acceptance criteria:

1. A GLB character loads through `GLTFLoader` with a manifest that records the file hash.
2. Skeleton + AnimationMixer retargeting works for at least one external clip.
3. Morph-target facial animation (blink, smile, brows) and viseme lip-sync from a timestamped phoneme track.
4. Animation state machine with idle/walk/talk layers blended by weight, still deterministic per frame.
5. Same character identity hash across three different scenes, proven by a screenshot comparison test.

## Phase 3 — Environments, camera and visual quality (in progress)

1. At least six reusable environment templates with lighting presets.
2. Prop library with instancing and placement rules.
3. Camera rigs: dolly, orbit, tracking, whip pan, with eased transitions between shots.
4. Shadow and exposure presets tuned per environment; frame-time budget measured on the runner.
5. Multi-scene project renders end to end with transitions.

## Phase 4 — AI production director

1. Provider interface with at least one hosted LLM behind a server-side proxy (no keys in the browser).
2. Prompt → `ProjectSpec` with retries and schema validation; invalid plans are rejected, not patched silently.
3. Director can select characters, clips, environments, shots, duration, audio events.
4. Deterministic offline director remains the default and the test fixture.
5. Prompt-driven render demonstrated in CI with the resulting MP4.

## Phase 5 — Complete mobile studio

1. Project list, create/duplicate/delete, stored as committed JSON.
2. Timeline editing (scene add/remove/reorder, duration, clip assignment).
3. Render panel with live run status, logs, artifact list, inline video preview, download.
4. Touch targets ≥ 44 px, no desktop-only interactions, tested at 390×844.
5. One-tap flow: prompt → scene → render → watch, entirely from the phone.

## Known technical debt

- Procedural character geometry is primitive-based; geometry cache is process-wide and never evicted.
- Retargeting is rotation-only: translation tracks (root motion, foot planting) are dropped and IK is not solved.
- The phoneme track is rule-based from text; there is no audio forced alignment yet.
- GLB characters have no facial morph targets, so dialogue is procedural-character only.
- Frame transfer uses PNG data URLs, which is fine at preview size and becomes the next bottleneck at 1080p/long durations.
- `assemble.ts` re-encodes every frame copy; incremental chunk assembly is a future optimisation.

import type { EnvironmentId, LightingPresetId, ProjectSpec, ResolutionPresetId } from '../types';
import { StudioEngine, RESOLUTIONS, type QualitySettings } from '../engine/StudioEngine';
import { LIGHTING_PRESETS } from '../lighting/presets';
import { CHARACTER_DNA, listCharacters } from '../characters/dna';
import { listClips } from '../animation/clips';
import { createPlanner } from '../ai/director';
import { validateProject } from '../scenes/validate';
import { preloadProjectAssets } from '../assets/preload';
import { SHOT_LIBRARY } from '../camera/CinematicCamera';

const BRIDGE_URL = (import.meta.env.VITE_BRIDGE_URL as string | undefined) ?? 'http://127.0.0.1:8787';

const PREVIEW_QUALITY: QualitySettings = {
  shadows: true,
  antialias: false,
  pixelRatio: 1,
  shadowMapSize: 512
};

interface StudioOptions {
  loadProject(path: string): Promise<ProjectSpec>;
  mountError(error: unknown): void;
}

interface BridgeStatus {
  repo?: string;
  available: boolean;
  message: string;
  run?: { id: number; status: string; conclusion: string | null; htmlUrl: string; createdAt: string };
  artifacts?: { name: string; sizeInBytes: number; id: number }[];
}

function el<T extends HTMLElement>(selector: string): T {
  const node = document.querySelector(selector);
  if (!node) throw new Error(`Missing element ${selector}`);
  return node as T;
}

function option(value: string, label: string, selected = false): string {
  return `<option value="${value}"${selected ? ' selected' : ''}>${label}</option>`;
}

/**
 * Clip ids a character can play: the shared library for procedural rigs and for
 * GLB characters with a bone map (retargeting), plus the clips inside its GLB.
 */
function clipsForCharacter(characterId: string): { id: string; label: string }[] {
  const model = CHARACTER_DNA[characterId]?.model;
  const shared =
    model && (model.kind === 'procedural' || model.boneMap)
      ? listClips().map((clip) => ({ id: clip.id, label: `${clip.label} · ${clip.duration}s` }))
      : [];
  const embedded = Object.keys(model?.embeddedClips ?? {}).map((id) => ({
    id,
    label: `${id} · GLB clip`
  }));
  return [...shared, ...embedded];
}

export async function bootStudio(options: StudioOptions): Promise<void> {
  const project = await options.loadProject('projects/demo-garden.json');
  const app = el<HTMLDivElement>('#app');

  app.innerHTML = `
    <header class="app-header">
      <div>
        <h1>AI Animation Studio</h1>
        <p class="subtitle" id="project-title">${project.title}</p>
      </div>
      <span class="pill" id="engine-pill">booting</span>
    </header>

    <main>
      <section class="stage">
        <div class="viewport" id="viewport"></div>
        <div class="transport">
          <button id="play" class="primary" aria-label="Play or pause">Pause</button>
          <input id="scrub" type="range" min="0" max="1000" value="0" step="1" aria-label="Timeline" />
          <span class="timecode" id="timecode">0.00s</span>
        </div>
      </section>

      <nav class="tabs" role="tablist">
        <button data-tab="scene" class="active" role="tab">Scene</button>
        <button data-tab="cast" role="tab">Cast</button>
        <button data-tab="camera" role="tab">Camera</button>
        <button data-tab="ai" role="tab">AI</button>
        <button data-tab="render" role="tab">Render</button>
      </nav>

      <section class="panel active" data-panel="scene">
        <label class="field">
          <span>Environment</span>
          <select id="environment">
            ${option('garden', 'Garden', true)}
            ${option('room', 'Bedroom')}
            ${option('meadow', 'Meadow')}
          </select>
        </label>
        <label class="field">
          <span>Lighting preset</span>
          <select id="lighting">
            ${Object.values(LIGHTING_PRESETS)
              .map((preset) => option(preset.id, preset.label, preset.id === 'nursery'))
              .join('')}
          </select>
        </label>
        <label class="field">
          <span>Character</span>
          <select id="character">
            ${listCharacters()
              .map((character) => option(character.id, `${character.name} · ${character.kind}`, character.id === 'pip'))
              .join('')}
          </select>
        </label>
        <label class="field">
          <span>Animation clip</span>
          <select id="clip">
            ${clipsForCharacter('pip')
              .map((clip) => option(clip.id, clip.label, clip.id === 'dance'))
              .join('')}
          </select>
        </label>
        <label class="field">
          <span>Lip-sync line (empty = off)</span>
          <input id="dialogue" type="text" value="" placeholder="Hello! Welcome to the studio." />
        </label>
        <div class="row">
          <button id="apply-dialogue" class="primary">Speak line</button>
          <button id="clear-dialogue">Clear line</button>
        </div>
        <div class="row">
          <button id="export">Download project JSON</button>
          <button id="reset">Reset scene</button>
        </div>
        <p class="hint">Viseme lip-sync is generated from the line text and fitted to the scene duration. GLB characters play their embedded clips; humanoid GLBs also receive retargeted shared clips.</p>
      </section>

      <section class="panel" data-panel="cast">
        <div id="cast-list" class="cast-list"></div>
        <p class="hint">Identity hashes are computed from the character manifest. The same hash means the same character across every scene.</p>
      </section>

      <section class="panel" data-panel="camera">
        <label class="field">
          <span>Shot</span>
          <select id="shot">
            ${Object.keys(SHOT_LIBRARY).map((name) => option(name, name, name === 'wide')).join('')}
          </select>
        </label>
        <label class="field">
          <span>Move</span>
          <select id="move">
            ${option('static', 'Static')}
            ${option('dolly', 'Dolly in', true)}
            ${option('orbit', 'Orbit')}
            ${option('pan', 'Pan')}
          </select>
        </label>
        <p class="hint">Camera moves are keyframed against the scene clock, so cloud renders reproduce exactly this framing.</p>
      </section>

      <section class="panel" data-panel="ai">
        <label class="field">
          <span>Prompt</span>
          <textarea id="prompt" rows="4">Three-second nursery scene: Pip dances in a sunny garden, then the camera moves closer.</textarea>
        </label>
        <div class="row">
          <button id="plan" class="primary">Plan scene (offline director)</button>
          <button id="apply-plan">Apply to studio</button>
        </div>
        <pre class="json" id="plan-json">No plan yet.</pre>
        <p class="hint">The offline director maps keywords onto existing characters, clips, environments and shots. It cannot invent a new character identity.</p>
      </section>

      <section class="panel" data-panel="render">
        <label class="field">
          <span>Resolution preset</span>
          <select id="preset">
            ${option('preview', 'Preview · 640×360', true)}
            ${option('standard', 'Standard · 1280×720')}
            ${option('high', 'High · 1920×1080')}
          </select>
        </label>
        <label class="field">
          <span>FPS</span>
          <input id="fps" type="number" min="1" max="60" value="24" inputmode="numeric" />
        </label>
        <p class="hint" id="render-summary"></p>
        <div class="row">
          <button id="dispatch" class="primary">Render on GitHub</button>
          <button id="status">Refresh status</button>
        </div>
        <pre class="json" id="render-status">Bridge not contacted yet.</pre>
        <p class="hint">Cloud rendering runs on GitHub Actions. The local bridge dispatches the workflow and reports the run.</p>
        <a id="artifact-link" class="link" target="_blank" rel="noreferrer" hidden>Open artifacts</a>
      </section>
    </main>
    <footer class="app-footer">
      <span id="footer-status">Ready</span>
    </footer>
  `;

  const viewport = el<HTMLDivElement>('#viewport');
  const enginePill = el<HTMLSpanElement>('#engine-pill');
  const footerStatus = el<HTMLSpanElement>('#footer-status');
  const timecode = el<HTMLSpanElement>('#timecode');
  const scrub = el<HTMLInputElement>('#scrub');
  const playButton = el<HTMLButtonElement>('#play');

  let projectState = structuredClone(project);
  let engine: StudioEngine | null = null;
  let playing = true;
  let time = 0;
  let lastFrame = performance.now();
  let plannedProject: ProjectSpec | null = null;

  const setStatus = (message: string): void => {
    footerStatus.textContent = message;
  };

  const renderSummary = el<HTMLParagraphElement>('#render-summary');
  const updateSummary = (): void => {
    const preset = el<HTMLSelectElement>('#preset').value as ResolutionPresetId;
    const resolution = RESOLUTIONS[preset];
    const fps = Number(el<HTMLInputElement>('#fps').value) || 24;
    const duration = projectState.scenes.reduce((sum, scene) => sum + scene.duration, 0);
    const frames = Math.max(1, Math.round(duration * fps));
    renderSummary.textContent = `${frames} frames · ${duration.toFixed(2)}s · ${resolution.width}×${resolution.height} · ${fps} fps`;
  };

  const rebuild = async (): Promise<void> => {
    try {
      // GLB assets are hash-verified and parsed before the synchronous build.
      await preloadProjectAssets(projectState);
    } catch (error) {
      setStatus(`Asset error: ${error instanceof Error ? error.message : String(error)}`);
      console.error('[studio] preload failed:', error);
      return;
    }
    if (engine) {
      engine.dispose();
      engine = null;
    }
    viewport.innerHTML = '';
    const width = Math.max(320, Math.round(viewport.clientWidth || 640));
    const height = Math.round((width * 9) / 16);
    engine = new StudioEngine({
      project: projectState,
      width,
      height,
      quality: PREVIEW_QUALITY
    });
    const canvas = engine.getCanvas();
    canvas.style.width = '100%';
    canvas.style.height = 'auto';
    canvas.style.display = 'block';
    viewport.appendChild(canvas);
    engine.seek(time);
    engine.render();
    enginePill.textContent = canvas.getContext('webgl2') ? 'WebGL2 ready' : 'WebGL1 only';
    enginePill.classList.add('ok');
    updateSummary();
  };

  // ---- Cast list -----------------------------------------------------------
  const castList = el<HTMLDivElement>('#cast-list');
  castList.innerHTML = listCharacters()
    .map(
      (character) => `
        <article class="cast-card">
          <div class="swatch" style="background:${character.appearance.shirt}"></div>
          <div>
            <h3>${character.name} <small>v${character.version}</small></h3>
            <p>${character.description}</p>
            <code>identity ${character.identityHash.slice(0, 16)}…</code><br />
            <code>asset ${character.assetHash.slice(0, 16)}…</code>
          </div>
        </article>`
    )
    .join('');

  // ---- Tabs ---------------------------------------------------------------
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll<HTMLElement>('.panel').forEach((panel) => panel.classList.remove('active'));
      button.classList.add('active');
      document.querySelector<HTMLElement>(`[data-panel="${button.dataset.tab}"]`)?.classList.add('active');
    });
  });

  // ---- Transport ----------------------------------------------------------
  const duration = (): number => projectState.scenes.reduce((sum, scene) => sum + scene.duration, 0);

  playButton.addEventListener('click', () => {
    playing = !playing;
    playButton.textContent = playing ? 'Pause' : 'Play';
    lastFrame = performance.now();
  });

  scrub.addEventListener('input', () => {
    time = (Number(scrub.value) / 1000) * duration();
    playing = false;
    playButton.textContent = 'Play';
    engine?.seek(time);
    engine?.render();
    timecode.textContent = `${time.toFixed(2)}s`;
  });

  // ---- Scene controls -----------------------------------------------------
  el<HTMLSelectElement>('#environment').addEventListener('change', (event) => {
    const value = (event.target as HTMLSelectElement).value as EnvironmentId;
    projectState.scenes[0].environment.id = value;
    if (value === 'room') projectState.scenes[0].lighting.preset = 'indoorSoft';
    rebuild();
    setStatus(`Environment → ${value}`);
  });

  el<HTMLSelectElement>('#lighting').addEventListener('change', (event) => {
    projectState.scenes[0].lighting.preset = (event.target as HTMLSelectElement).value as LightingPresetId;
    rebuild();
    setStatus('Lighting preset applied');
  });

  el<HTMLSelectElement>('#character').addEventListener('change', (event) => {
    const characterId = (event.target as HTMLSelectElement).value;
    const placement = projectState.scenes[0].characters[0];
    if (!placement) return;
    placement.characterId = characterId;
    const clips = clipsForCharacter(characterId);
    if (!clips.some((clip) => clip.id === placement.animation.clipId)) {
      placement.animation.clipId = clips[0].id;
    }
    const clipSelect = el<HTMLSelectElement>('#clip');
    clipSelect.innerHTML = clips
      .map((clip) => option(clip.id, clip.label, clip.id === placement.animation.clipId))
      .join('');
    rebuild();
    setStatus(`Cast → ${characterId}`);
  });

  el<HTMLSelectElement>('#clip').addEventListener('change', (event) => {
    const clipId = (event.target as HTMLSelectElement).value;
    projectState.scenes[0].characters.forEach((character) => {
      character.animation.clipId = clipId;
    });
    rebuild();
    setStatus(`Animation → ${clipId}`);
  });

  el<HTMLButtonElement>('#apply-dialogue').addEventListener('click', () => {
    const text = el<HTMLInputElement>('#dialogue').value.trim();
    const placement = projectState.scenes[0].characters[0];
    if (!placement) return;
    if (!text) {
      delete placement.expression?.dialogue;
      rebuild();
      setStatus('Dialogue cleared');
      return;
    }
    placement.expression = {
      ...(placement.expression ?? {}),
      emotion: placement.expression?.emotion ?? 'happy',
      dialogue: { text, from: 0.2 }
    };
    rebuild();
    setStatus(`Lip-sync → "${text}"`);
  });

  el<HTMLButtonElement>('#clear-dialogue').addEventListener('click', () => {
    const placement = projectState.scenes[0].characters[0];
    if (placement?.expression) {
      delete placement.expression.dialogue;
      delete placement.expression.speaking;
    }
    el<HTMLInputElement>('#dialogue').value = '';
    rebuild();
    setStatus('Dialogue cleared');
  });

  el<HTMLButtonElement>('#export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(projectState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${projectState.id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus('Project JSON downloaded');
  });

  el<HTMLButtonElement>('#reset').addEventListener('click', () => {
    projectState = structuredClone(project);
    time = 0;
    rebuild();
    setStatus('Scene reset');
  });

  // ---- Camera controls ----------------------------------------------------
  const applyCamera = (): void => {
    const shotName = el<HTMLSelectElement>('#shot').value;
    const move = el<HTMLSelectElement>('#move').value;
    const shot = SHOT_LIBRARY[shotName];
    const moveDuration = duration();
    projectState.scenes[0].camera = [
      {
        kind: move as 'static' | 'dolly' | 'orbit' | 'pan',
        start: 0,
        duration: moveDuration,
        from: shot,
        to:
          move === 'dolly'
            ? {
                position: [shot.position[0] * 0.55, shot.position[1] * 0.9, shot.position[2] * 0.62],
                target: shot.target,
                fov: Math.max(28, (shot.fov ?? 42) - 4)
              }
            : undefined,
        angle: move === 'orbit' ? Math.PI / 4 : move === 'pan' ? 0.4 : undefined,
        easing: 'smooth'
      }
    ];
    rebuild();
    setStatus(`Camera → ${shotName} / ${move}`);
  };
  el<HTMLSelectElement>('#shot').addEventListener('change', applyCamera);
  el<HTMLSelectElement>('#move').addEventListener('change', applyCamera);

  // ---- AI -----------------------------------------------------------------
  const planner = createPlanner('offline');
  const planJson = el<HTMLPreElement>('#plan-json');

  el<HTMLButtonElement>('#plan').addEventListener('click', async () => {
    const prompt = el<HTMLTextAreaElement>('#prompt').value.trim();
    if (!prompt) {
      planJson.textContent = 'Enter a prompt first.';
      return;
    }
    setStatus('Planning scene…');
    try {
      plannedProject = await planner.plan({ prompt, durationSeconds: 5, fps: 24 });
      planJson.textContent = JSON.stringify(plannedProject, null, 2);
      const validation = validateProject(plannedProject);
      setStatus(validation.ok ? `Plan valid · ${planner.label}` : `Plan invalid: ${validation.errors[0]}`);
    } catch (error) {
      planJson.textContent = String(error);
      setStatus('Planning failed');
    }
  });

  el<HTMLButtonElement>('#apply-plan').addEventListener('click', () => {
    if (!plannedProject) {
      planJson.textContent = 'Plan a scene first.';
      return;
    }
    projectState = plannedProject;
    time = 0;
    el<HTMLInputElement>('#fps').value = String(projectState.fps);
    el<HTMLParagraphElement>('#project-title').textContent = projectState.title;
    rebuild();
    setStatus('AI plan applied to studio');
  });

  // ---- Render / bridge ----------------------------------------------------
  el<HTMLSelectElement>('#preset').addEventListener('change', updateSummary);
  el<HTMLInputElement>('#fps').addEventListener('input', updateSummary);

  const renderStatus = el<HTMLPreElement>('#render-status');
  const artifactLink = el<HTMLAnchorElement>('#artifact-link');

  const refreshStatus = async (): Promise<void> => {
    renderStatus.textContent = 'Contacting bridge…';
    try {
      const response = await fetch(`${BRIDGE_URL}/api/status`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const status = (await response.json()) as BridgeStatus;
      renderStatus.textContent = JSON.stringify(status, null, 2);
      if (status.run?.htmlUrl) {
        artifactLink.hidden = false;
        artifactLink.href = status.run.htmlUrl;
        artifactLink.textContent = `Open workflow run #${status.run.id}`;
      }
      setStatus(`Bridge: ${status.message}`);
    } catch (error) {
      renderStatus.textContent = `Bridge unavailable at ${BRIDGE_URL}.\nStart it with: npm run bridge\n\n${String(error)}`;
      setStatus('Bridge offline');
    }
  };

  el<HTMLButtonElement>('#status').addEventListener('click', () => {
    void refreshStatus();
  });

  el<HTMLButtonElement>('#dispatch').addEventListener('click', async () => {
    const preset = el<HTMLSelectElement>('#preset').value as ResolutionPresetId;
    const fps = Number(el<HTMLInputElement>('#fps').value) || 24;
    renderStatus.textContent = 'Dispatching GitHub Actions workflow…';
    setStatus('Dispatching render…');
    try {
      const response = await fetch(`${BRIDGE_URL}/api/render`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ project: projectState, preset, fps, chunkSize: 60 })
      });
      const payload = (await response.json()) as { ok?: boolean; message?: string; runId?: number };
      renderStatus.textContent = JSON.stringify(payload, null, 2);
      if (payload.ok) {
        setStatus(`Render dispatched${payload.runId ? ` · run ${payload.runId}` : ''}`);
        void refreshStatus();
      } else {
        setStatus(`Dispatch failed: ${payload.message ?? 'unknown error'}`);
      }
    } catch (error) {
      renderStatus.textContent = `Could not reach the bridge.\nRun "npm run bridge" where gh is authenticated.\n\n${String(error)}`;
      setStatus('Bridge offline');
    }
  });

  // ---- Resize + preview loop ---------------------------------------------
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      const width = Math.max(320, Math.round(viewport.clientWidth || 640));
      const height = Math.round((width * 9) / 16);
      engine?.resize(width, height);
    }, 180);
  });

  const tick = (now: number): void => {
    const delta = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (playing && engine) {
      time = (time + delta) % Math.max(0.001, duration());
      engine.seek(time);
      engine.render();
      timecode.textContent = `${time.toFixed(2)}s`;
      scrub.value = String(Math.round((time / Math.max(0.001, duration())) * 1000));
    }
    requestAnimationFrame(tick);
  };

  rebuild();
  timecode.textContent = '0.00s';
  setStatus('Ready · local preview running');
  void refreshStatus();
  requestAnimationFrame(tick);
}

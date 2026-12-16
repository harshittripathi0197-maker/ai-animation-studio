import './ui/styles.css';
import type { ProjectSpec } from './types';
import { assertValidProject } from './scenes/validate';
import { DEFAULT_QUALITY, RESOLUTIONS, StudioEngine, type CharacterReport } from './engine/StudioEngine';
import { preloadProjectAssets } from './assets/preload';
import { bootStudio } from './ui/app';

declare global {
  interface Window {
    __studio?: StudioRenderApi;
    __studioReady?: boolean;
    __studioError?: string;
    __glInfo?: GlInfo;
  }
}

export interface GlInfo {
  version: string;
  shadingLanguage: string;
  renderer: string;
  vendor: string;
  maxTextureSize: number;
  maxSamples: number;
}

interface StudioRenderApi {
  projectId: string;
  fps: number;
  frameCount: number;
  duration: number;
  width: number;
  height: number;
  gl: GlInfo;
  scenes: { id: string; start: number; duration: number }[];
  characters: CharacterReport[];
  seek(time: number): void;
  renderFrameDataURL(time: number): string;
  renderFramePNG(frameIndex: number): string;
  renderSilhouetteDataURL(time: number): string;
  renderSilhouettePNG(frameIndex: number): string;
}

function readGlInfo(canvas: HTMLCanvasElement): GlInfo {
  const gl = canvas.getContext('webgl2');
  if (!gl) {
    return { version: 'none', shadingLanguage: 'none', renderer: 'none', vendor: 'none', maxTextureSize: 0, maxSamples: 0 };
  }
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    version: gl.getParameter(gl.VERSION) as string,
    shadingLanguage: gl.getParameter(gl.SHADING_LANGUAGE_VERSION) as string,
    renderer: debugInfo ? (gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) as string) : 'unavailable',
    vendor: debugInfo ? (gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) as string) : 'unavailable',
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    maxSamples: gl.getParameter(gl.MAX_SAMPLES) as number
  };
}

async function loadProject(path: string): Promise<ProjectSpec> {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Could not load project "${path}": HTTP ${response.status}`);
  }
  return assertValidProject(await response.json());
}

function numericParam(params: URLSearchParams, key: string, fallback: number): number {
  const raw = params.get(key);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

async function bootRenderMode(params: URLSearchParams): Promise<void> {
  const presetParam = params.get('preset') ?? 'preview';
  const preset = presetParam === 'high' ? 'high' : presetParam === 'standard' ? 'standard' : 'preview';
  const resolution = RESOLUTIONS[preset];
  const width = Math.round(numericParam(params, 'width', resolution.width));
  const height = Math.round(numericParam(params, 'height', resolution.height));

  const project = await loadProject(params.get('project') ?? 'projects/demo-garden.json');
  const fps = Math.round(numericParam(params, 'fps', project.fps));

  // GLB characters are hash-verified and parsed before the synchronous build.
  const assets = await preloadProjectAssets(project);
  if (assets.length > 0) {
    console.log(
      `[render] verified assets: ${assets
        .map((asset) => `${asset.path} (${asset.sha256.slice(0, 12)}…)`)
        .join(', ')}`
    );
  }

  const canvas = document.createElement('canvas');
  canvas.id = 'render-canvas';
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  document.body.appendChild(canvas);

  const engine = new StudioEngine({
    project: { ...project, fps },
    canvas,
    width,
    height,
    quality: DEFAULT_QUALITY[preset]
  });

  const gl = readGlInfo(canvas);
  window.__glInfo = gl;

  // Prime the first frame so the browser has a fully built scene before the
  // renderer starts asking for frames.
  engine.renderFrameDataURL(0);

  const api: StudioRenderApi = {
    projectId: project.id,
    fps,
    frameCount: engine.timeline.frameCount(fps),
    duration: engine.timeline.duration,
    width,
    height,
    gl,
    scenes: engine.timeline.scenes.map((entry) => ({
      id: entry.scene.id,
      start: entry.start,
      duration: entry.scene.duration
    })),
    characters: engine.characterReport(),
    seek(time: number) {
      engine.seek(time);
      engine.render();
    },
    renderFrameDataURL(time: number) {
      return engine.renderFrameDataURL(time);
    },
    renderFramePNG(frameIndex: number) {
      return engine.renderFramePNG(frameIndex, fps);
    },
    renderSilhouetteDataURL(time: number) {
      return engine.renderSilhouetteDataURL(time);
    },
    renderSilhouettePNG(frameIndex: number) {
      return engine.renderSilhouettePNG(frameIndex, fps);
    }
  };

  window.__studio = api;
  window.__studioReady = true;
  console.log(
    `[render] ready project=${project.id} ${width}x${height} fps=${fps} frames=${api.frameCount} ` +
      `characters=[${api.characters.map((character) => `${character.id}:${character.kind}`).join(', ')}] ` +
      `gl="${gl.renderer}"`
  );
}

function mountError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  window.__studioError = message;
  console.error('[studio] fatal:', message);
  const node = document.createElement('pre');
  node.className = 'fatal';
  node.textContent = `Studio failed to start:\n\n${message}`;
  document.body.appendChild(node);
}

const params = new URLSearchParams(window.location.search);

if (params.get('mode') === 'render') {
  bootRenderMode(params).catch(mountError);
} else {
  bootStudio({ loadProject, mountError }).catch(mountError);
}

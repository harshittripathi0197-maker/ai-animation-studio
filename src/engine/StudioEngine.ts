import * as THREE from 'three';
import type { ProjectSpec, SceneSpec, TimelineState } from '../types';
import { Timeline } from '../timeline/Timeline';
import { buildEnvironment, type EnvironmentInstance } from '../environments';
import { applyLighting, LIGHTING_PRESETS } from '../lighting/presets';
import { buildCharacterInstance } from '../characters/build';
import { getManifest } from '../characters/dna';
import { AnimationDirector } from '../animation/AnimationDirector';
import { buildPhonemeTrack, sampleVisemes, type Phoneme } from '../animation/visemes';
import { placeProp } from '../props/library';
import { evaluateCamera, SHOT_LIBRARY } from '../camera/CinematicCamera';

export interface QualitySettings {
  shadows: boolean;
  antialias: boolean;
  pixelRatio: number;
  shadowMapSize: number;
}

interface CharacterRig {
  placementIndex: number;
  director: AnimationDirector;
  instance: ReturnType<typeof buildCharacterInstance>;
  phonemeTrack: Phoneme[] | null;
}

interface SceneRig {
  spec: SceneSpec;
  group: THREE.Group;
  environment: EnvironmentInstance;
  characters: CharacterRig[];
  lightingExposure: number;
}

export interface EngineOptions {
  project: ProjectSpec;
  width: number;
  height: number;
  quality: QualitySettings;
  canvas?: HTMLCanvasElement;
}

export interface CharacterReport {
  id: string;
  kind: 'procedural' | 'glb';
  identityHash: string;
  assetHash: string;
  assetPath?: string;
  clips: string[];
}

/**
 * The deterministic studio engine.
 *
 * `seek(t)` rebuilds the complete state of the project at an exact timestamp
 * (scene visibility, skeletal pose, facial state, camera, environment motion),
 * and `render()` draws that state. There is no real-time clock in this class:
 * the same timestamp always produces the same frame.
 */
export class StudioEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly timeline: Timeline;
  readonly project: ProjectSpec;
  private readonly sceneRigs: SceneRig[];
  private readonly width: number;
  private readonly height: number;
  private currentTime = 0;

  constructor(options: EngineOptions) {
    this.project = options.project;
    this.width = options.width;
    this.height = options.height;
    this.timeline = new Timeline(options.project);

    const canvas = options.canvas ?? document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: options.quality.antialias,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(options.quality.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = options.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, this.width / this.height, 0.05, 260);
    // Layer 1 is reserved for characters so a silhouette can be rendered in isolation.
    this.camera.layers.enable(1);

    this.sceneRigs = options.project.scenes.map((spec) =>
      this.buildScene(spec, options.quality.shadowMapSize)
    );

    this.sceneRigs.forEach((rig, index) => {
      rig.group.visible = index === 0;
      this.scene.add(rig.group);
    });
  }

  private buildScene(spec: SceneSpec, shadowMapSize: number): SceneRig {
    const group = new THREE.Group();
    group.name = `scene:${spec.id}`;

    const seed = `${this.project.id}:${spec.id}:${spec.environment.seed ?? 1}`;
    const environment = buildEnvironment(spec.environment.id, seed);
    group.add(environment.group);

    const preset = LIGHTING_PRESETS[spec.lighting.preset];
    const lighting = applyLighting(preset, shadowMapSize);
    group.add(lighting.group);

    const characters: CharacterRig[] = spec.characters.map((placement, placementIndex) => {
      const manifest = getManifest(placement.characterId);
      const instance = buildCharacterInstance(manifest);
      instance.root.position.set(...placement.position);
      instance.root.rotation.y = placement.rotationY ?? 0;
      instance.root.scale.setScalar(placement.scale ?? 1);
      instance.root.traverse((child) => {
        if (child instanceof THREE.Mesh) child.layers.enable(1);
      });
      group.add(instance.root);

      const dialogue = placement.expression?.dialogue;
      const phonemeTrack = dialogue
        ? buildPhonemeTrack(
            dialogue.text,
            dialogue.from ?? 0,
            dialogue.to ?? spec.duration
          )
        : null;

      const director = new AnimationDirector(instance, placement.animation, spec.duration);
      return { placementIndex, director, instance, phonemeTrack };
    });

    spec.props.forEach((prop) => {
      group.add(placeProp(prop));
    });

    return { spec, group, environment, characters, lightingExposure: lighting.exposure };
  }

  /** Resolve the project timeline and rebuild every animated transform. */
  seek(time: number): TimelineState {
    const state = this.timeline.resolve(time);
    this.currentTime = time;

    this.sceneRigs.forEach((rig, index) => {
      rig.group.visible = index === state.sceneIndex;
    });

    const rig = this.sceneRigs[state.sceneIndex];
    const placementList = rig.spec.characters;

    // 1. Skeletal animation from the explicit scene clock.
    rig.characters.forEach((characterRig) => {
      characterRig.director.seek(state.localTime);
    });

    // 2. World matrices are needed before look-at / facial work.
    this.scene.updateMatrixWorld(true);

    // 3. Facial animation (morph targets + visemes) is layered on top.
    rig.characters.forEach((characterRig) => {
      const placement = placementList[characterRig.placementIndex];
      const expression = placement.expression;
      const speaking = expression?.speaking;
      const talking = speaking ? state.localTime >= speaking.from && state.localTime <= speaking.to : false;
      const visemes = characterRig.phonemeTrack
        ? sampleVisemes(characterRig.phonemeTrack, state.localTime)
        : undefined;
      const head = characterRig.instance.joints.head;
      characterRig.instance.face?.seek(state.localTime, {
        emotion: expression?.emotion ?? 'neutral',
        talking,
        visemes,
        lookAt: placement.lookAt ? new THREE.Vector3(...placement.lookAt) : undefined,
        head: head ?? characterRig.instance.root
      });
    });

    // 4. Camera choreography.
    const fallback = SHOT_LIBRARY.wide;
    const cameraState = evaluateCamera(rig.spec.camera, state.localTime, fallback);
    this.camera.position.copy(cameraState.position);
    this.camera.fov = cameraState.fov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(cameraState.target);

    // 5. Environment motion (clouds, lamps) — driven by the same clock.
    rig.environment.update?.(state.localTime);

    // 6. Scene look: background, fog, exposure.
    const preset = LIGHTING_PRESETS[rig.spec.lighting.preset];
    this.scene.background = new THREE.Color(preset.background);
    this.scene.fog = preset.fog ? new THREE.Fog(preset.fog.color, preset.fog.near, preset.fog.far) : null;
    this.renderer.toneMappingExposure = rig.lightingExposure;

    this.scene.updateMatrixWorld(true);
    return state;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  /** Seek + draw one frame, returning a data URL (PNG). */
  renderFrameDataURL(time: number): string {
    this.seek(time);
    this.render();
    return this.renderer.domElement.toDataURL('image/png');
  }

  /** Frame-accurate helper: frame N is rendered at exactly N / fps. */
  renderFramePNG(frameIndex: number, fps: number): string {
    return this.renderFrameDataURL(frameIndex / fps);
  }

  /**
   * Render only character meshes as a white-on-black matte.
   *
   * Used by the identity test: the same character in different scenes must
   * produce the same silhouette at the same local time, proving the rig and pose
   * are independent of the environment.
   */
  renderSilhouetteDataURL(time: number): string {
    this.seek(time);

    const previousBackground = this.scene.background;
    const previousFog = this.scene.fog;
    const previousOverride = this.scene.overrideMaterial;
    const previousLayers = this.camera.layers.mask;
    const previousClear = new THREE.Color();
    this.renderer.getClearColor(previousClear);
    const previousClearAlpha = this.renderer.getClearAlpha();
    // Exposure is per-lighting-preset; a matte must not depend on the scene's
    // look, or the same pose hashes differently in a dim room.
    const previousToneMapping = this.renderer.toneMapping;
    const previousExposure = this.renderer.toneMappingExposure;

    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = null;
    this.scene.overrideMaterial = white;
    this.camera.layers.set(1);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');

    this.scene.background = previousBackground;
    this.scene.fog = previousFog;
    this.scene.overrideMaterial = previousOverride;
    this.camera.layers.mask = previousLayers;
    this.renderer.setClearColor(previousClear, previousClearAlpha);
    this.renderer.toneMapping = previousToneMapping;
    this.renderer.toneMappingExposure = previousExposure;
    white.dispose();

    return dataUrl;
  }

  renderSilhouettePNG(frameIndex: number, fps: number): string {
    return this.renderSilhouetteDataURL(frameIndex / fps);
  }

  /** Manifest-level report used by the renderer and the identity check. */
  characterReport(): CharacterReport[] {
    const seen = new Map<string, CharacterReport>();
    for (const scene of this.project.scenes) {
      for (const placement of scene.characters) {
        if (seen.has(placement.characterId)) continue;
        const manifest = getManifest(placement.characterId);
        seen.set(placement.characterId, {
          id: manifest.id,
          kind: manifest.model.kind,
          identityHash: manifest.identityHash,
          assetHash: manifest.assetHash,
          assetPath: manifest.model.glbPath,
          clips: [
            ...Object.keys(manifest.model.embeddedClips ?? {}),
            ...(manifest.model.boneMap ? ['(shared humanoid clips retargeted)'] : [])
          ]
        });
      }
    }
    return [...seen.values()];
  }

  get elapsed(): number {
    return this.currentTime;
  }

  getFrameCount(): number {
    return this.timeline.frameCount(this.project.fps);
  }

  getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.sceneRigs.forEach((rig) => {
      rig.characters.forEach((character) => {
        character.director.dispose();
        character.instance.root.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            const material = child.material as THREE.Material | THREE.Material[];
            if (Array.isArray(material)) material.forEach((m) => m.dispose());
            else material.dispose();
          }
        });
      });
    });
    this.renderer.dispose();
  }
}

export const DEFAULT_QUALITY: Record<'preview' | 'standard' | 'high', QualitySettings> = {
  preview: { shadows: true, antialias: false, pixelRatio: 1, shadowMapSize: 512 },
  standard: { shadows: true, antialias: true, pixelRatio: 1, shadowMapSize: 1024 },
  high: { shadows: true, antialias: true, pixelRatio: 1, shadowMapSize: 2048 }
};

export const RESOLUTIONS: Record<'preview' | 'standard' | 'high', { width: number; height: number }> = {
  preview: { width: 640, height: 360 },
  standard: { width: 1280, height: 720 },
  high: { width: 1920, height: 1080 }
};

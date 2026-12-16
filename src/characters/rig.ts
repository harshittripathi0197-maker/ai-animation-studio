import * as THREE from 'three';
import type { CharacterManifest } from './dna';
import type { VisemeWeights } from '../animation/visemes';

/**
 * Procedural character rig.
 *
 * Every character is built from the same joint naming convention, so authored
 * clips are reusable across characters:
 *
 *   root → pelvis (rest height) → hips (animated) → spine → chest → neck → head
 *                                             ├→ armL_upper → armL_fore → handL
 *                                             ├→ armR_upper → armR_fore → handR
 *                                             ├→ legL_upper → legL_lower → footL
 *                                             └→ legR_upper → legR_lower → footR
 *
 * Faces are morph-target driven: the mouth carries jawOpen / smile / pucker /
 * press shapes, eyelids carry close, brows carry raise / furrow. Viseme weights
 * from the dialogue track drive those morph influences directly.
 */

export type Emotion = 'neutral' | 'happy' | 'surprised' | 'sad';

export interface CharacterInstance {
  manifest: CharacterManifest;
  kind: 'procedural' | 'glb';
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  joints: Record<string, THREE.Object3D>;
  /** Facial rig (procedural characters). GLB assets may have none. */
  face?: FaceRig;
  /** Clips shipped with the character, keyed by project clip id (GLB characters). */
  embeddedClips?: Record<string, THREE.AnimationClip>;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  /** World height after normalisation. */
  height: number;
  asset?: { path: string; sha256: string; bytes: number };
}

const geometryCache = new Map<string, THREE.BufferGeometry>();

function cached<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
  const existing = geometryCache.get(key);
  if (existing) return existing as T;
  const geometry = factory();
  geometryCache.set(key, geometry);
  return geometry;
}

function mat(color: string, roughness = 0.72, metalness = 0.02): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness, metalness });
}

function prepareMesh(mesh: THREE.Mesh, material: THREE.Material, castShadow = true): THREE.Mesh {
  mesh.material = material;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

interface MorphSpec {
  name: string;
  map: (x: number, y: number, z: number) => [number, number, number];
}

/**
 * Build absolute morph targets from a base geometry.
 * Morph normals are recomputed per target so lighting follows the deformation.
 */
function withMorphTargets(
  base: THREE.BufferGeometry,
  specs: MorphSpec[]
): { geometry: THREE.BufferGeometry; dictionary: Record<string, number> } {
  const geometry = base.clone();
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const positionMorphs: THREE.BufferAttribute[] = [];
  const normalMorphs: THREE.BufferAttribute[] = [];

  for (const spec of specs) {
    const array = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      const [x, y, z] = spec.map(positions.getX(i), positions.getY(i), positions.getZ(i));
      array[i * 3] = x;
      array[i * 3 + 1] = y;
      array[i * 3 + 2] = z;
    }
    const attribute = new THREE.Float32BufferAttribute(array, 3);
    positionMorphs.push(attribute);

    const normalGeometry = new THREE.BufferGeometry();
    normalGeometry.setAttribute('position', attribute.clone());
    if (geometry.index) normalGeometry.setIndex(geometry.index.clone());
    normalGeometry.computeVertexNormals();
    normalMorphs.push(normalGeometry.attributes.normal as THREE.BufferAttribute);
  }

  geometry.morphAttributes.position = positionMorphs;
  geometry.morphAttributes.normal = normalMorphs;
  geometry.morphTargetsRelative = false;

  const dictionary: Record<string, number> = {};
  specs.forEach((spec, index) => (dictionary[spec.name] = index));
  return { geometry, dictionary };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export class FaceRig {
  private readonly eyelids: THREE.Mesh[];
  private readonly brows: THREE.Mesh[];
  private readonly mouth: THREE.Mesh;
  private readonly mouthInner: THREE.Mesh;
  private readonly eyes: THREE.Group[];
  private readonly blinkOffset: number;
  private readonly browBaseY: number[];

  constructor(parts: {
    eyelids: THREE.Mesh[];
    brows: THREE.Mesh[];
    mouth: THREE.Mesh;
    mouthInner: THREE.Mesh;
    eyes: THREE.Group[];
    blinkOffset: number;
  }) {
    this.eyelids = parts.eyelids;
    this.brows = parts.brows;
    this.mouth = parts.mouth;
    this.mouthInner = parts.mouthInner;
    this.eyes = parts.eyes;
    this.blinkOffset = parts.blinkOffset;
    this.browBaseY = parts.brows.map((brow) => brow.position.y);
  }

  private influence(mesh: THREE.Mesh, name: string, value: number): void {
    const index = mesh.morphTargetDictionary?.[name];
    if (index === undefined || !mesh.morphTargetInfluences) return;
    mesh.morphTargetInfluences[index] = clamp01(value);
  }

  /**
   * Fully deterministic, timestamp-driven face state.
   *
   * `visemes` (from the dialogue track) wins when present; otherwise emotion and
   * the legacy `talking` window drive the same morph targets.
   */
  seek(
    t: number,
    options: {
      emotion: Emotion;
      talking: boolean;
      visemes?: VisemeWeights;
      lookAt?: THREE.Vector3;
      head: THREE.Object3D;
    }
  ): void {
    // Blink every ~4.2s for ~0.12s, with a per-character phase offset.
    const period = 4.2;
    const phase = (((t + this.blinkOffset) % period) + period) % period;
    const closed = phase < 0.12;
    this.eyelids.forEach((lid) => {
      this.influence(lid, 'close', closed ? 1 : 0);
    });

    this.brows.forEach((brow, index) => {
      this.influence(brow, 'raise', options.emotion === 'surprised' ? 1 : options.emotion === 'happy' ? 0.3 : 0);
      this.influence(brow, 'furrow', options.emotion === 'sad' ? 1 : 0);
      brow.position.y = this.browBaseY[index];
      brow.rotation.z = options.emotion === 'sad' ? (index === 0 ? 0.22 : -0.22) : 0;
    });

    let jawOpen = 0;
    let smile = 0;
    let pucker = 0;
    let press = 0;

    const v = options.visemes;
    if (v && Object.keys(v).length > 0) {
      jawOpen = clamp01(
        (v.AA ?? 0) * 0.95 +
          (v.EE ?? 0) * 0.3 +
          (v.IH ?? 0) * 0.25 +
          (v.OH ?? 0) * 0.7 +
          (v.OO ?? 0) * 0.15 +
          (v.UH ?? 0) * 0.2 +
          (v.L ?? 0) * 0.15
      );
      smile = clamp01((v.EE ?? 0) * 0.8 + (v.IH ?? 0) * 0.4 + (v.AA ?? 0) * 0.2);
      pucker = clamp01((v.OO ?? 0) * 0.95 + (v.WQ ?? 0) * 0.9 + (v.OH ?? 0) * 0.3);
      press = clamp01((v.MM ?? 0) * 1 + (v.FV ?? 0) * 0.5 + (v.TH ?? 0) * 0.25);
    } else {
      const talk = options.talking ? (0.5 + 0.5 * Math.sin(t * 13.2)) * 0.8 : 0;
      jawOpen = options.emotion === 'surprised' ? 0.8 : talk;
      smile = options.emotion === 'happy' ? 0.85 : 0;
      press = options.emotion === 'sad' ? 0.55 : 0;
    }

    this.influence(this.mouth, 'jawOpen', jawOpen);
    this.influence(this.mouth, 'smile', smile);
    this.influence(this.mouth, 'pucker', pucker);
    this.influence(this.mouth, 'press', press);

    this.mouthInner.visible = jawOpen > 0.12;
    this.mouthInner.scale.copy(this.mouth.scale).multiplyScalar(0.62 + jawOpen * 0.45);
    this.mouthInner.position.copy(this.mouth.position);
    this.mouthInner.position.y -= jawOpen * 0.012;

    if (options.lookAt) {
      const local = options.head.worldToLocal(options.lookAt.clone());
      const yaw = THREE.MathUtils.clamp(Math.atan2(local.x, local.z), -0.55, 0.55);
      const pitch = THREE.MathUtils.clamp(-Math.atan2(local.y, Math.max(0.1, local.z)), -0.4, 0.4);
      this.eyes.forEach((eye) => {
        eye.rotation.y = yaw * 0.8;
        eye.rotation.x = pitch * 0.6;
      });
    } else {
      this.eyes.forEach((eye) => {
        eye.rotation.y = Math.sin(t * 0.7) * 0.12;
        eye.rotation.x = 0;
      });
    }
  }
}

export function buildCharacter(manifest: CharacterManifest): CharacterInstance {
  const { proportions: p, appearance: a } = manifest;

  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const skin = mat(a.skin, 0.75);
  const hair = mat(a.hair, 0.62);
  const shirt = mat(a.shirt, 0.78);
  const pants = mat(a.pants, 0.8);
  const shoes = mat(a.shoes, 0.55);
  const accent = mat(a.accent, 0.5, 0.1);
  const eyeWhite = mat('#ffffff', 0.35);
  const eyeDark = mat(a.eye, 0.3);
  const blushMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ff8a8a'),
    roughness: 0.9,
    transparent: true,
    opacity: 0.5
  });
  const mouthMaterial = mat('#8c3a44', 0.6);
  materials.push(skin, hair, shirt, pants, shoes, accent, eyeWhite, eyeDark, blushMaterial, mouthMaterial);

  const root = new THREE.Group();
  root.name = `character:${manifest.id}`;

  const pelvis = new THREE.Object3D();
  pelvis.name = 'pelvis';
  pelvis.position.y = p.legLength;
  root.add(pelvis);

  const hips = new THREE.Object3D();
  hips.name = 'hips';
  pelvis.add(hips);

  const torsoHeight = Math.max(0.26, p.height - p.legLength - p.headRadius * 2);

  const spine = new THREE.Object3D();
  spine.name = 'spine';
  spine.position.y = 0.02;
  hips.add(spine);

  const torsoGeo = cached(`torso:${p.torsoWidth}:${torsoHeight}:${p.torsoDepth}`, () => {
    const geometry = new THREE.SphereGeometry(1, 24, 18);
    geometry.scale(p.torsoWidth / 2, torsoHeight / 2 + 0.03, p.torsoDepth / 2);
    return geometry;
  });
  geometries.push(torsoGeo);
  const torso = new THREE.Mesh(torsoGeo, shirt);
  torso.position.y = torsoHeight / 2;
  spine.add(prepareMesh(torso, shirt));

  // Dungaree / dress lower panel adds a readable silhouette.
  const skirtGeo = cached(`skirt:${p.torsoWidth}:${p.torsoDepth}`, () => {
    const geometry = new THREE.CylinderGeometry(p.torsoWidth * 0.42, p.torsoWidth * 0.62, 0.16, 20, 1, true);
    return geometry;
  });
  geometries.push(skirtGeo);
  const skirt = new THREE.Mesh(skirtGeo, pants);
  skirt.position.y = torsoHeight * 0.16;
  spine.add(prepareMesh(skirt, pants));

  const chest = new THREE.Object3D();
  chest.name = 'chest';
  chest.position.y = torsoHeight * 0.62;
  spine.add(chest);

  const neck = new THREE.Object3D();
  neck.name = 'neck';
  neck.position.y = torsoHeight * 0.38;
  chest.add(neck);

  const head = new THREE.Object3D();
  head.name = 'head';
  head.position.y = p.headRadius * 0.82;
  neck.add(head);

  const headGeo = cached(`head:${p.headRadius}`, () => new THREE.SphereGeometry(p.headRadius, 32, 24));
  geometries.push(headGeo);
  const headMesh = new THREE.Mesh(headGeo, skin);
  head.add(prepareMesh(headMesh, skin));

  // Ears
  const earGeo = cached(`ear:${p.headRadius}`, () => new THREE.SphereGeometry(p.headRadius * 0.26, 14, 10));
  geometries.push(earGeo);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, skin);
    ear.scale.set(0.7, 1, 0.6);
    ear.position.set(side * p.headRadius * 0.94, -0.01, 0);
    head.add(prepareMesh(ear, skin));
  }

  const face = buildFace(head, p.headRadius, manifest, { eyeWhite, eyeDark, skin, blushMaterial, mouthMaterial, accent });

  buildHair(head, p.headRadius, manifest, hair, accent);

  // Torso collar / accessory
  if (a.accessory === 'scarf') {
    const scarfGeo = cached('scarf', () => new THREE.TorusGeometry(p.torsoWidth * 0.19, 0.045, 10, 22));
    geometries.push(scarfGeo);
    const scarf = new THREE.Mesh(scarfGeo, accent);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = torsoHeight * 0.86;
    spine.add(prepareMesh(scarf, accent));
  }

  // Arms
  const armSpan = p.torsoWidth / 2 + p.limbRadius * 0.35;
  const upperArmGeo = cached(`upperArm:${p.limbRadius}:${p.armLength}`, () =>
    new THREE.CapsuleGeometry(p.limbRadius, p.armLength * 0.52, 6, 12)
  );
  const foreArmGeo = cached(`foreArm:${p.limbRadius}:${p.armLength}`, () =>
    new THREE.CapsuleGeometry(p.limbRadius * 0.92, p.armLength * 0.5, 6, 12)
  );
  const handGeo = cached(`hand:${p.limbRadius}`, () => new THREE.SphereGeometry(p.limbRadius * 1.08, 14, 12));
  geometries.push(upperArmGeo, foreArmGeo, handGeo);

  const joints: Record<string, THREE.Object3D> = { pelvis, hips, spine, chest, neck, head };

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const upper = new THREE.Object3D();
    upper.name = `arm${side}_upper`;
    upper.position.set(sign * armSpan, torsoHeight * 0.52, 0);
    upper.rotation.z = sign * 0.12;
    chest.add(upper);

    const upperMesh = new THREE.Mesh(upperArmGeo, skin);
    upperMesh.position.y = -p.armLength * 0.26;
    upper.add(prepareMesh(upperMesh, skin));

    // Sleeve cap
    const sleeveGeo = cached(`sleeve:${p.limbRadius}`, () => new THREE.SphereGeometry(p.limbRadius * 1.28, 14, 10));
    geometries.push(sleeveGeo);
    const sleeve = new THREE.Mesh(sleeveGeo, shirt);
    sleeve.position.y = -p.armLength * 0.04;
    upper.add(prepareMesh(sleeve, shirt));

    const fore = new THREE.Object3D();
    fore.name = `arm${side}_fore`;
    fore.position.y = -p.armLength * 0.52;
    upper.add(fore);

    const foreMesh = new THREE.Mesh(foreArmGeo, skin);
    foreMesh.position.y = -p.armLength * 0.25;
    fore.add(prepareMesh(foreMesh, skin));

    const hand = new THREE.Object3D();
    hand.name = `hand${side}`;
    hand.position.y = -p.armLength * 0.5;
    fore.add(hand);

    const handMesh = new THREE.Mesh(handGeo, skin);
    hand.add(prepareMesh(handMesh, skin));

    joints[upper.name] = upper;
    joints[fore.name] = fore;
    joints[hand.name] = hand;
  }

  // Legs
  const thighGeo = cached(`thigh:${p.limbRadius}:${p.legLength}`, () =>
    new THREE.CapsuleGeometry(p.limbRadius * 1.12, p.legLength * 0.5, 6, 12)
  );
  const shinGeo = cached(`shin:${p.limbRadius}:${p.legLength}`, () =>
    new THREE.CapsuleGeometry(p.limbRadius, p.legLength * 0.5, 6, 12)
  );
  const footGeo = cached(`foot:${p.limbRadius}`, () => {
    const geometry = new THREE.BoxGeometry(p.limbRadius * 2.3, p.limbRadius * 1.1, p.limbRadius * 3.1);
    geometry.translate(0, -p.limbRadius * 0.5, p.limbRadius * 0.4);
    return geometry;
  });
  geometries.push(thighGeo, shinGeo, footGeo);

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const upper = new THREE.Object3D();
    upper.name = `leg${side}_upper`;
    upper.position.set(sign * p.torsoWidth * 0.26, -0.02, 0);
    hips.add(upper);

    const thigh = new THREE.Mesh(thighGeo, pants);
    thigh.position.y = -p.legLength * 0.26;
    upper.add(prepareMesh(thigh, pants));

    const lower = new THREE.Object3D();
    lower.name = `leg${side}_lower`;
    lower.position.y = -p.legLength * 0.52;
    upper.add(lower);

    const shin = new THREE.Mesh(shinGeo, skin);
    shin.position.y = -p.legLength * 0.26;
    lower.add(prepareMesh(shin, skin));

    const foot = new THREE.Object3D();
    foot.name = `foot${side}`;
    foot.position.y = -p.legLength * 0.5;
    lower.add(foot);

    const shoe = new THREE.Mesh(footGeo, shoes);
    foot.add(prepareMesh(shoe, shoes));

    joints[upper.name] = upper;
    joints[lower.name] = lower;
    joints[foot.name] = foot;
  }

  const mixer = new THREE.AnimationMixer(root);

  return {
    manifest,
    kind: 'procedural',
    root,
    mixer,
    joints,
    face: face.rig,
    materials,
    geometries,
    height: p.height
  };
}

function buildFace(
  head: THREE.Object3D,
  headRadius: number,
  manifest: CharacterManifest,
  materials: {
    eyeWhite: THREE.Material;
    eyeDark: THREE.Material;
    skin: THREE.Material;
    blushMaterial: THREE.Material;
    mouthMaterial: THREE.Material;
    accent: THREE.Material;
  }
): { rig: FaceRig } {
  const eyeGroupNodes: THREE.Group[] = [];
  const eyelids: THREE.Mesh[] = [];
  const brows: THREE.Mesh[] = [];

  const eyeRadius = headRadius * 0.24;
  const eyeGeo = cached(`eyeWhite:${eyeRadius}`, () => new THREE.SphereGeometry(eyeRadius, 18, 14));
  const irisGeo = cached(`iris:${eyeRadius}`, () => new THREE.SphereGeometry(eyeRadius * 0.52, 16, 12));
  const glintGeo = cached(`glint:${eyeRadius}`, () => new THREE.SphereGeometry(eyeRadius * 0.16, 8, 8));

  // Eyelid morph: at influence 1 the lid expands to cover the eye sphere.
  const lidBase = new THREE.SphereGeometry(eyeRadius * 1.06, 20, 14);
  const lidMorph = withMorphTargets(lidBase, [{ name: 'close', map: (x, y, z) => [x, y * 44, z] }]);

  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * headRadius * 0.34, headRadius * 0.04, headRadius * 0.84);
    eye.scale.set(1, 1.12, 0.62);
    head.add(eye);

    const white = new THREE.Mesh(eyeGeo, materials.eyeWhite);
    eye.add(prepareMesh(white, materials.eyeWhite, false));

    const iris = new THREE.Mesh(irisGeo, materials.eyeDark);
    iris.position.z = eyeRadius * 0.72;
    eye.add(prepareMesh(iris, materials.eyeDark, false));

    const glint = new THREE.Mesh(glintGeo, materials.eyeWhite);
    glint.position.set(eyeRadius * 0.24, eyeRadius * 0.26, eyeRadius * 1.02);
    eye.add(prepareMesh(glint, materials.eyeWhite, false));

    // Eyelid is a flattened sphere; the `close` morph expands it over the eye.
    const lid = new THREE.Mesh(lidMorph.geometry, materials.skin);
    lid.position.z = eyeRadius * 0.05;
    lid.scale.y = 0.03;
    lid.morphTargetDictionary = lidMorph.dictionary;
    lid.morphTargetInfluences = [0];
    eye.add(prepareMesh(lid, materials.skin, false));
    eyelids.push(lid);
    eyeGroupNodes.push(eye);

    const browBase = new THREE.BoxGeometry(headRadius * 0.24, headRadius * 0.055, headRadius * 0.06);
    const browMorph = withMorphTargets(browBase, [
      { name: 'raise', map: (x, y, z) => [x, y + headRadius * 0.07, z] },
      { name: 'furrow', map: (x, y, z) => [x, y + (x < 0 ? -headRadius * 0.055 : headRadius * 0.02), z] }
    ]);
    const brow = new THREE.Mesh(browMorph.geometry, materials.eyeDark);
    brow.position.set(side * headRadius * 0.34, headRadius * 0.26, headRadius * 0.9);
    brow.morphTargetDictionary = browMorph.dictionary;
    brow.morphTargetInfluences = [0, 0];
    brow.rotation.z = side * -0.08;
    head.add(prepareMesh(brow, materials.eyeDark, false));
    brows.push(brow);
  }

  const noseGeo = cached(`nose:${headRadius}`, () => new THREE.SphereGeometry(headRadius * 0.1, 12, 10));
  const nose = new THREE.Mesh(noseGeo, materials.skin);
  nose.position.set(0, -headRadius * 0.08, headRadius * 0.95);
  head.add(prepareMesh(nose, materials.skin, false));

  // Mouth morphs: jawOpen, smile, pucker, press.
  const mouthBase = new THREE.SphereGeometry(headRadius * 0.2, 24, 16);
  const mouthMorph = withMorphTargets(mouthBase, [
    {
      name: 'jawOpen',
      map: (x, y, z) => [x * 1.02, y < 0 ? y * 2.6 : y * 1.02, z + (y < 0 ? headRadius * 0.03 : 0)]
    },
    { name: 'smile', map: (x, y, z) => [x * 1.35, y * 0.75 + 0.008, z * 1.03] },
    { name: 'pucker', map: (x, y, z) => [x * 0.5, y * 1.05, z * 1.35] },
    { name: 'press', map: (x, y, z) => [x * 1.05, y * 0.28, z * 1.05] }
  ]);
  const mouth = new THREE.Mesh(mouthMorph.geometry, materials.mouthMaterial);
  mouth.position.set(0, -headRadius * 0.33, headRadius * 0.86);
  mouth.scale.set(0.9, 0.3, 0.35);
  mouth.morphTargetDictionary = mouthMorph.dictionary;
  mouth.morphTargetInfluences = [0, 0, 0, 0];
  head.add(prepareMesh(mouth, materials.mouthMaterial, false));

  const mouthInner = new THREE.Mesh(
    mouthMorph.geometry,
    new THREE.MeshStandardMaterial({ color: 0x4a1f26, roughness: 0.9 })
  );
  mouthInner.position.copy(mouth.position);
  mouthInner.visible = false;
  head.add(prepareMesh(mouthInner, mouthInner.material as THREE.Material, false));

  const blushGeo = cached(`blush:${headRadius}`, () => new THREE.SphereGeometry(headRadius * 0.15, 12, 10));
  for (const side of [-1, 1]) {
    const blush = new THREE.Mesh(blushGeo, materials.blushMaterial);
    blush.position.set(side * headRadius * 0.55, -headRadius * 0.22, headRadius * 0.76);
    blush.scale.set(1.1, 0.7, 0.4);
    head.add(prepareMesh(blush, materials.blushMaterial, false));
  }

  const rig = new FaceRig({
    eyelids,
    brows,
    mouth,
    mouthInner,
    eyes: eyeGroupNodes,
    blinkOffset: (manifest.identityHash.charCodeAt(0) % 100) / 25
  });

  return { rig };
}

function buildHair(
  head: THREE.Object3D,
  headRadius: number,
  manifest: CharacterManifest,
  hairMaterial: THREE.Material,
  accentMaterial: THREE.Material
): void {
  const style = manifest.appearance.hairStyle;

  const capGeo = cached(`hairCap:${headRadius}:${style}`, () => {
    const geometry = new THREE.SphereGeometry(headRadius * 1.045, 32, 20, 0, Math.PI * 2, 0, Math.PI * (style === 'bob' ? 0.6 : 0.52));
    return geometry;
  });
  const cap = new THREE.Mesh(capGeo, hairMaterial);
  cap.position.y = headRadius * 0.02;
  cap.rotation.x = -0.06;
  head.add(prepareMesh(cap, hairMaterial));

  if (style === 'bob') {
    const lockGeo = cached(`hairLock:${headRadius}`, () => new THREE.CapsuleGeometry(headRadius * 0.14, headRadius * 0.5, 6, 10));
    for (const side of [-1, 1]) {
      const lock = new THREE.Mesh(lockGeo, hairMaterial);
      lock.position.set(side * headRadius * 0.86, -headRadius * 0.12, headRadius * 0.16);
      lock.rotation.z = side * 0.08;
      head.add(prepareMesh(lock, hairMaterial));
    }
    const fringeGeo = cached(`fringe:${headRadius}`, () => new THREE.SphereGeometry(headRadius * 0.5, 18, 12));
    const fringe = new THREE.Mesh(fringeGeo, hairMaterial);
    fringe.position.set(0, headRadius * 0.5, headRadius * 0.7);
    fringe.scale.set(1.4, 0.42, 0.38);
    head.add(prepareMesh(fringe, hairMaterial));
  }

  if (style === 'pigtails') {
    const tailGeo = cached(`pigtail:${headRadius}`, () => new THREE.SphereGeometry(headRadius * 0.34, 16, 12));
    for (const side of [-1, 1]) {
      const tail = new THREE.Mesh(tailGeo, hairMaterial);
      tail.position.set(side * headRadius * 1.02, -headRadius * 0.05, -headRadius * 0.12);
      tail.scale.set(0.8, 1.15, 0.8);
      head.add(prepareMesh(tail, hairMaterial));
    }
  }

  if (style === 'bun') {
    const bunGeo = cached(`bun:${headRadius}`, () => new THREE.SphereGeometry(headRadius * 0.32, 16, 12));
    const bun = new THREE.Mesh(bunGeo, hairMaterial);
    bun.position.set(0, headRadius * 0.72, -headRadius * 0.78);
    head.add(prepareMesh(bun, hairMaterial));
  }

  const accessory = manifest.appearance.accessory;
  if (accessory === 'bow') {
    const bowGeo = cached('bow', () => new THREE.ConeGeometry(0.055, 0.09, 12));
    for (const side of [-1, 1]) {
      const bow = new THREE.Mesh(bowGeo, accentMaterial);
      bow.position.set(headRadius * 0.72 + side * 0.035, headRadius * 0.62, headRadius * 0.1);
      bow.rotation.z = side * Math.PI * 0.5;
      bow.scale.set(1, 1, 0.5);
      head.add(prepareMesh(bow, accentMaterial, false));
    }
  }

  if (accessory === 'hat') {
    const brimGeo = cached('hatBrim', () => new THREE.CylinderGeometry(headRadius * 1.05, headRadius * 1.05, 0.02, 24));
    const topGeo = cached('hatTop', () => new THREE.CylinderGeometry(headRadius * 0.6, headRadius * 0.66, headRadius * 0.5, 20));
    const brim = new THREE.Mesh(brimGeo, accentMaterial);
    brim.position.y = headRadius * 0.68;
    head.add(prepareMesh(brim, accentMaterial));
    const top = new THREE.Mesh(topGeo, accentMaterial);
    top.position.y = headRadius * 0.9;
    head.add(prepareMesh(top, accentMaterial));
  }
}

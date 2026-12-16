import * as THREE from 'three';
import type { CharacterManifest } from './dna';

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
 * The rig is intentionally stylised (toy-like proportions) and not a replacement
 * for a sculpted/rigged GLB character. GLB loading is a Phase 2 addition.
 */

export type Emotion = 'neutral' | 'happy' | 'surprised' | 'sad';

export interface CharacterInstance {
  manifest: CharacterManifest;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  joints: Record<string, THREE.Object3D>;
  face: FaceRig;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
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

  /**
   * Fully deterministic, timestamp-driven face state.
   * `talking` drives mouth open/close; `emotion` changes brow + mouth shape.
   */
  seek(t: number, options: { emotion: Emotion; talking: boolean; lookAt?: THREE.Vector3; head: THREE.Object3D }): void {
    // Blink every ~4.2s for ~0.12s, with a per-character phase offset.
    const period = 4.2;
    const phase = ((t + this.blinkOffset) % period + period) % period;
    const closed = phase < 0.12;
    const lidScale = closed ? 1.02 : 0.03;
    this.eyelids.forEach((lid) => {
      lid.scale.y = lidScale;
      lid.visible = lidScale > 0.05;
    });

    const browLift = options.emotion === 'surprised' ? 0.022 : options.emotion === 'sad' ? -0.012 : 0;
    this.brows.forEach((brow, index) => {
      brow.position.y = this.browBaseY[index] + browLift;
      brow.rotation.z = options.emotion === 'sad' ? (index === 0 ? 0.22 : -0.22) : 0;
    });

    const talk = options.talking ? 0.5 + 0.5 * Math.sin(t * 13.2) : 0;
    const smile = options.emotion === 'happy' ? 1 : options.emotion === 'sad' ? -1 : 0;
    const open = options.emotion === 'surprised' ? 0.75 : talk * 0.8;
    this.mouth.scale.set(1 + Math.abs(smile) * 0.25, 0.32 + open * 1.5, 1);
    this.mouth.position.y = -0.135 + smile * 0.006;
    this.mouth.rotation.z = smile * 0.02;
    this.mouthInner.scale.copy(this.mouth.scale).multiplyScalar(0.62);
    this.mouthInner.position.copy(this.mouth.position);
    this.mouthInner.visible = open > 0.05;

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

  return { manifest, root, mixer, joints, face: face.rig, materials, geometries };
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
  const lidGeo = cached(`lid:${eyeRadius}`, () => new THREE.SphereGeometry(eyeRadius * 1.05, 16, 12));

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

    // Eyelid only becomes visible while blinking.
    const lid = new THREE.Mesh(lidGeo, materials.skin);
    lid.position.z = eyeRadius * 0.05;
    lid.visible = false;
    eye.add(prepareMesh(lid, materials.skin, false));
    eyelids.push(lid);
    eyeGroupNodes.push(eye);

    const browGeo = cached(`brow:${headRadius}`, () => new THREE.BoxGeometry(headRadius * 0.24, headRadius * 0.055, headRadius * 0.06));
    const brow = new THREE.Mesh(browGeo, materials.eyeDark);
    brow.position.set(side * headRadius * 0.34, headRadius * 0.34, headRadius * 0.82);
    brow.rotation.z = side * -0.08;
    head.add(prepareMesh(brow, materials.eyeDark, false));
    brows.push(brow);
  }

  const noseGeo = cached(`nose:${headRadius}`, () => new THREE.SphereGeometry(headRadius * 0.1, 12, 10));
  const nose = new THREE.Mesh(noseGeo, materials.skin);
  nose.position.set(0, -headRadius * 0.08, headRadius * 0.95);
  head.add(prepareMesh(nose, materials.skin, false));

  const mouthGeo = cached(`mouth:${headRadius}`, () => new THREE.SphereGeometry(headRadius * 0.2, 18, 12));
  const mouth = new THREE.Mesh(mouthGeo, materials.mouthMaterial);
  mouth.position.set(0, -headRadius * 0.4, headRadius * 0.86);
  mouth.scale.set(0.9, 0.3, 0.35);
  head.add(prepareMesh(mouth, materials.mouthMaterial, false));

  const mouthInner = new THREE.Mesh(mouthGeo, new THREE.MeshStandardMaterial({ color: 0x4a1f26, roughness: 0.9 }));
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
    fringe.position.set(0, headRadius * 0.44, headRadius * 0.72);
    fringe.scale.set(1.5, 0.5, 0.5);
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

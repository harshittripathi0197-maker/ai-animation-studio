import * as THREE from 'three';
import { RandomStream } from '../utils/rng';

export interface EnvironmentInstance {
  group: THREE.Group;
  /** Deterministic animation (drifting clouds, flickering lanterns) driven by scene time. */
  update?: (time: number) => void;
}

function standard(color: string | number, roughness = 0.8): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness, metalness: 0.02 });
}

function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number] = [0, 0, 0]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function buildClouds(seed: string, parent: THREE.Group): THREE.Object3D[] {
  const random = new RandomStream(`clouds:${seed}`);
  const cloudMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.92
  });
  const clouds: THREE.Object3D[] = [];
  for (let i = 0; i < 6; i++) {
    const cloud = new THREE.Group();
    const puffs = random.int(3, 5);
    for (let p = 0; p < puffs; p++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(random.range(0.7, 1.3), 14, 10), cloudMaterial);
      puff.position.set(random.range(-1.4, 1.4), random.range(-0.2, 0.35), random.range(-0.6, 0.6));
      puff.scale.y = random.range(0.55, 0.8);
      puff.castShadow = false;
      cloud.add(puff);
    }
    cloud.position.set(random.range(-24, 24), random.range(6.6, 8.4), random.range(-40, -26));
    cloud.scale.setScalar(random.range(1.2, 1.8));
    cloud.userData.speed = random.range(0.12, 0.3);
    cloud.userData.startX = cloud.position.x;
    parent.add(cloud);
    clouds.push(cloud);
  }
  return clouds;
}

function buildTrees(seed: string, parent: THREE.Group, count = 7): void {
  const random = new RandomStream(`trees:${seed}`);
  const trunkMaterial = standard('#8a5a3b', 0.9);
  const leafMaterials = [standard('#4f9d4a', 0.85), standard('#63b357', 0.85), standard('#3f8b45', 0.85)];
  const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.24, 1.5, 10);
  const canopyGeometry = new THREE.SphereGeometry(1, 18, 14);

  for (let i = 0; i < count; i++) {
    const tree = new THREE.Group();
    const scale = random.range(0.8, 1.35);
    const trunk = addMesh(tree, trunkGeometry, trunkMaterial, [0, 0.75, 0]);
    trunk.scale.set(scale, scale, scale);
    const canopies = random.int(2, 3);
    for (let c = 0; c < canopies; c++) {
      const canopy = addMesh(tree, canopyGeometry, random.pick(leafMaterials));
      canopy.position.set(random.range(-0.5, 0.5), 1.5 + c * 0.55, random.range(-0.4, 0.4));
      const size = random.range(0.8, 1.15) * scale;
      canopy.scale.set(size, size * 0.9, size);
    }
    const angle = (i / count) * Math.PI * 2 + random.range(-0.2, 0.2);
    const radius = random.range(8, 15);
    tree.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius - 2);
    tree.rotation.y = random.range(0, Math.PI * 2);
    parent.add(tree);
  }
}

function buildFlowers(seed: string, parent: THREE.Group, count = 46): void {
  const random = new RandomStream(`flowers:${seed}`);
  const stemMaterial = standard('#4c8f3f', 0.9);
  const petalMaterials = ['#ff9ec4', '#ffd24d', '#ff7a6b', '#c9a6ff', '#ffffff'].map((color) => standard(color, 0.7));
  const stemGeometry = new THREE.CylinderGeometry(0.012, 0.012, 0.24, 5);
  const petalGeometry = new THREE.SphereGeometry(0.05, 8, 6);

  for (let i = 0; i < count; i++) {
    const flower = new THREE.Group();
    const stem = addMesh(flower, stemGeometry, stemMaterial, [0, 0.12, 0]);
    stem.castShadow = false;
    const petalMaterial = random.pick(petalMaterials);
    for (let p = 0; p < 5; p++) {
      const angle = (p / 5) * Math.PI * 2;
      const petal = addMesh(flower, petalGeometry, petalMaterial, [Math.cos(angle) * 0.05, 0.26, Math.sin(angle) * 0.05]);
      petal.castShadow = false;
      petal.scale.set(1, 0.6, 1);
    }
    const angle = random.range(0, Math.PI * 2);
    const radius = random.range(2.4, 11);
    flower.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius - 1.5);
    flower.scale.setScalar(random.range(0.7, 1.3));
    parent.add(flower);
  }
}

function buildGarden(seed: string): EnvironmentInstance {
  const group = new THREE.Group();
  group.name = 'environment:garden';
  const random = new RandomStream(`garden:${seed}`);

  const groundMaterial = standard('#7cc06a', 0.95);
  const ground = addMesh(group, new THREE.CircleGeometry(28, 48), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;

  // Soft colour patches break up the flat lawn.
  const patchMaterial = standard('#8fd07a', 0.95);
  for (let i = 0; i < 16; i++) {
    const patch = addMesh(group, new THREE.CircleGeometry(random.range(1.4, 3.6), 24), patchMaterial);
    patch.rotation.x = -Math.PI / 2;
    const angle = random.range(0, Math.PI * 2);
    const radius = random.range(2, 20);
    patch.position.set(Math.cos(angle) * radius, 0.005, Math.sin(angle) * radius);
    patch.castShadow = false;
  }

  // Stepping-stone path towards the camera.
  const stoneMaterial = standard('#cfc8b8', 0.9);
  for (let i = 0; i < 7; i++) {
    const stone = addMesh(group, new THREE.CylinderGeometry(0.42, 0.44, 0.06, 14), stoneMaterial);
    stone.position.set(Math.sin(i * 0.6) * 0.5, 0.03, 4.4 - i * 0.9);
    stone.scale.z = 0.8;
    stone.castShadow = false;
  }

  // Rolling hills behind the play area.
  const hillMaterial = standard('#6bb35f', 0.95);
  const hills = [
    { position: [-12, -1.5, -16] as [number, number, number], scale: [10, 3.4, 9] as [number, number, number] },
    { position: [9, -1.8, -19] as [number, number, number], scale: [12, 3.0, 10] as [number, number, number] },
    { position: [0, -2.2, -25] as [number, number, number], scale: [16, 4.0, 12] as [number, number, number] }
  ];
  hills.forEach((hill) => {
    const mesh = addMesh(group, new THREE.SphereGeometry(1, 28, 18), hillMaterial, hill.position);
    mesh.scale.set(...hill.scale);
    mesh.castShadow = false;
  });

  // Fence.
  const fenceMaterial = standard('#f2e4c6', 0.9);
  for (let i = -6; i <= 6; i++) {
    addMesh(group, new THREE.BoxGeometry(0.1, 0.7, 0.1), fenceMaterial, [i * 0.62, 0.35, -6.4]);
  }
  const rail = addMesh(group, new THREE.BoxGeometry(7.6, 0.09, 0.07), fenceMaterial, [0, 0.5, -6.4]);
  rail.castShadow = true;

  buildTrees(seed, group, 7);
  buildFlowers(seed, group, 48);

  // Sun disc (emissive so it stays bright regardless of exposure).
  const sunMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3b0') });
  const sun = new THREE.Mesh(new THREE.SphereGeometry(2.1, 20, 16), sunMaterial);
  sun.position.set(-13, 7.6, -32);
  group.add(sun);

  const clouds = buildClouds(seed, group);

  const update = (time: number) => {
    clouds.forEach((cloud) => {
      const speed = cloud.userData.speed as number;
      const startX = cloud.userData.startX as number;
      cloud.position.x = ((startX + time * speed + 26) % 52) - 26;
    });
  };

  return { group, update };
}

function buildMeadow(seed: string): EnvironmentInstance {
  const garden = buildGarden(seed);
  garden.group.name = 'environment:meadow';
  // Meadow = garden with softer hills and more flowers, reusing the same builders.
  const extra = new THREE.Group();
  buildFlowers(`extra:${seed}`, extra, 60);
  garden.group.add(extra);
  const tint = new THREE.MeshStandardMaterial({ color: new THREE.Color('#a8d96b'), roughness: 0.95 });
  const rise = addMesh(extra, new THREE.SphereGeometry(1, 24, 16), tint, [0, -1.2, -8]);
  rise.scale.set(9, 2.2, 6);
  rise.castShadow = false;
  return garden;
}

function buildRoom(seed: string): EnvironmentInstance {
  const group = new THREE.Group();
  group.name = 'environment:room';
  const random = new RandomStream(`room:${seed}`);

  const floorMaterial = standard('#d8b98f', 0.9);
  const floor = addMesh(group, new THREE.BoxGeometry(12, 0.2, 10), floorMaterial, [0, -0.1, 0]);
  floor.castShadow = false;

  const wallMaterial = standard('#f4e3cd', 0.95);
  const backWall = addMesh(group, new THREE.BoxGeometry(12, 5, 0.2), wallMaterial, [0, 2.5, -5]);
  backWall.castShadow = false;
  for (const side of [-1, 1]) {
    addMesh(group, new THREE.BoxGeometry(0.2, 5, 10), wallMaterial, [side * 6, 2.5, 0]).castShadow = false;
  }

  // Window with a bright sky panel.
  const frameMaterial = standard('#ffffff', 0.7);
  addMesh(group, new THREE.BoxGeometry(3.2, 2.2, 0.1), frameMaterial, [-2.4, 2.6, -4.85]);
  const skyPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 1.9),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#9ed7ff') })
  );
  skyPanel.position.set(-2.4, 2.6, -4.78);
  group.add(skyPanel);
  addMesh(group, new THREE.BoxGeometry(0.08, 1.9, 0.08), frameMaterial, [-2.4, 2.6, -4.75]);
  addMesh(group, new THREE.BoxGeometry(2.9, 0.08, 0.08), frameMaterial, [-2.4, 2.6, -4.75]);

  // Rug.
  const rugMaterial = standard('#e08a7a', 0.95);
  const rug = addMesh(group, new THREE.BoxGeometry(4.6, 0.04, 3.4), rugMaterial, [0, 0.02, 0.6]);
  rug.castShadow = false;

  // Wall shelf + picture.
  addMesh(group, new THREE.BoxGeometry(2.6, 0.12, 0.4), frameMaterial, [2.4, 2.7, -4.8]);
  const picture = addMesh(group, new THREE.BoxGeometry(1.3, 0.9, 0.06), standard('#8ec3e8', 0.8), [2.4, 3.3, -4.8]);
  picture.castShadow = false;

  // Toy chest.
  addMesh(group, new THREE.BoxGeometry(1.2, 0.7, 0.8), standard('#c97b4b', 0.85), [3.6, 0.35, -3.2]);
  addMesh(group, new THREE.BoxGeometry(1.26, 0.1, 0.86), standard('#eab24f', 0.8), [3.6, 0.74, -3.2]);

  // Twinkling ceiling lamp (deterministic update).
  const lamp = addMesh(group, new THREE.SphereGeometry(0.34, 16, 12), new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffe9b0'),
    emissive: new THREE.Color('#ffd27a'),
    emissiveIntensity: 1.2,
    roughness: 0.5
  }), [0, 4.2, 0.5]);
  lamp.castShadow = false;

  // A few scattered toys.
  for (let i = 0; i < 5; i++) {
    const block = addMesh(group, new THREE.BoxGeometry(0.18, 0.18, 0.18), standard(random.pick(['#ff6b6b', '#2fb3a3', '#ffcf4d'])), [
      random.range(0.4, 2.2),
      0.09,
      random.range(-1.6, 2.4)
    ]);
    block.rotation.y = random.range(0, Math.PI);
  }

  const update = (time: number) => {
    const flicker = 1 + Math.sin(time * 2.3) * 0.04;
    lamp.scale.setScalar(flicker);
  };

  return { group, update };
}

export function buildEnvironment(id: string, seed: string): EnvironmentInstance {
  switch (id) {
    case 'garden':
      return buildGarden(seed);
    case 'meadow':
      return buildMeadow(seed);
    case 'room':
      return buildRoom(seed);
    case 'forest':
      return buildForest(seed);
    case 'beach':
      return buildBeach(seed);
    case 'city':
      return buildCity(seed);
    default:
      throw new Error(`Unknown environment "${id}"`);
  }
}
function buildForest(seed: string): EnvironmentInstance {
  const group = new THREE.Group();
  group.name = 'environment:forest';
  const random = new RandomStream(`forest:${seed}`);

  const groundMaterial = standard('#2c3e50', 0.9);
  const ground = addMesh(group, new THREE.CircleGeometry(30, 50), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;

  // Ferns.
  const fernMaterial = standard('#2ecc71', 0.95);
  for (let i = 0; i < 40; i++) {
    const fern = new THREE.Group();
    const trunk = addMesh(fern, new THREE.CylinderGeometry(0.08, 0.16, 0.8, 8), fernMaterial, [0, 0.4, 0]);
    trunk.scale.y = random.range(0.7, 1.3);
    const canopy = addMesh(fern, new THREE.SphereGeometry(random.range(0.5, 1), 12, 10), fernMaterial);
    canopy.position.set(0, 0.8 + random.range(-0.1, 0.1), 0);
    fern.position.set(random.range(-20, 20), 0, random.range(-20, 20));
    fern.rotation.y = random.range(0, Math.PI * 2);
    group.add(fern);
  }

  // Mossy stones.
  const stoneMaterial = standard('#7f8c8d', 0.85);
  for (let i = 0; i < 15; i++) {
    const stone = addMesh(group, new THREE.SphereGeometry(random.range(0.5, 1.2), 16, 12), stoneMaterial);
    stone.position.set(random.range(-15, 15), 0.05, random.range(-15, 15));
    stone.rotation.x = random.range(-0.3, 0.3);
    stone.rotation.z = random.range(-0.3, 0.3);
  }

  // Pine trees.
  const pineTrunkMaterial = standard('#6b5b3a', 0.9);
  const pineCanopyMaterial = standard('#1e5f35', 0.8);
  for (let i = 0; i < 12; i++) {
    const tree = new THREE.Group();
    const trunk = addMesh(tree, new THREE.CylinderGeometry(0.15, 0.25, 2 + random.range(0, 3), 6, 8), pineTrunkMaterial);
    trunk.position.y = 1;
    const canopy = addMesh(tree, new THREE.SphereGeometry(0.6 + random.range(0, 0.5), 14, 12), pineCanopyMaterial);
    canopy.position.set(0, 1.8 + random.range(-0.1, 0.1), 0);
    const angle = (i / 12) * Math.PI * 2;
    const radius = random.range(6, 18);
    tree.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius - 5);
    tree.rotation.y = random.range(0, Math.PI * 2);
    group.add(tree);
  }

  // Sun filter (soft orange tint).
  const tint = new THREE.MeshStandardMaterial({ color: new THREE.Color('#ffeaa7'), roughness: 0.95 });
  const sunFilter = addMesh(group, new THREE.SphereGeometry(1, 24, 16), tint, [0, 2, -10]);
  sunFilter.scale.set(12, 4, 8);
  sunFilter.castShadow = false;

  const update = () => {
    // Slow drifting clouds or mist could go here
  };

  return { group, update };
}

function buildBeach(seed: string): EnvironmentInstance {
  const group = new THREE.Group();
  group.name = 'environment:beach';
  const random = new RandomStream(`beach:${seed}`);

  // Sand.
  const sandMaterial = standard('#f5f0e1', 0.95);
  const sand = addMesh(group, new THREE.PlaneGeometry(40, 30), sandMaterial);
  sand.position.y = -0.01;
  sand.rotation.x = -Math.PI / 2;
  sand.castShadow = false;

  // Waves.
  const waveMaterial = standard('#5d6d7e', 0.9);
  for (let i = 0; i < 8; i++) {
    const waveHeight = random.range(0.1, 0.4);
    const wave = addMesh(group, new THREE.BoxGeometry(random.range(3, 8), waveHeight, random.range(0.5, 2)), waveMaterial);
    wave.position.set(random.range(-15, 15), waveHeight / 2, -12 + i * 2);
    wave.rotation.z = random.range(-0.3, 0.3);
  }

  // Palm trees (simplified).
  const palmTrunkMaterial = standard('#8b5a2b', 0.9);
  const palmCanopyMaterial = standard('#2ecc71', 0.7);
  for (let i = 0; i < 6; i++) {
    const tree = new THREE.Group();
    const trunk = addMesh(tree, new THREE.CylinderGeometry(0.1, 0.2, 3 + random.range(0, 2), 8, 6), palmTrunkMaterial);
    trunk.position.y = 1.5;
    const canopy = addMesh(tree, new THREE.SphereGeometry(0.8, 12, 10), palmCanopyMaterial);
    canopy.position.set(0, 2.2, 0);
    const angle = (i / 6) * Math.PI * 2;
    const radius = random.range(5, 15);
    tree.position.set(Math.cos(angle) * radius + random.range(-2, 2), 0, Math.sin(angle) * radius + random.range(-2, 2) - 8);
    tree.rotation.y = random.range(0, Math.PI * 2);
    group.add(tree);
  }

  // Driftwood.
  const driftwoodMaterial = standard('#bdc3c7', 0.9);
  for (let i = 0; i < 5; i++) {
    const dw = addMesh(group, new THREE.BoxGeometry(random.range(0.5, 1.5), random.range(0.1, 0.3), random.range(0.5, 1.5)), driftwoodMaterial);
    dw.position.set(random.range(-12, 12), 0.05, -8 + i * 1.5);
    dw.rotation.z = random.range(-0.5, 0.5);
  }

  // Sun - bright and low.
  const sunMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f96969') });
  const sun = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 16), sunMaterial);
  sun.position.set(-10, 4, -15);
  group.add(sun);

  const update = () => {
    // Ocean gently lapping
  };

  return { group, update };
}

function buildCity(seed: string): EnvironmentInstance {
  const group = new THREE.Group();
  group.name = 'environment:city';
  const random = new RandomStream(`city:${seed}`);

  // Road.
  const roadMaterial = standard('#2c3e50', 0.9);
  const road = addMesh(group, new THREE.PlaneGeometry(40, 8), roadMaterial);
  road.position.y = -0.02;
  road.rotation.x = -Math.PI / 2;
  road.castShadow = false;

  // Buildings.
  const wallMaterials = [
    standard('#34495e', 0.9),
    standard('#2c3e50', 0.85),
    standard('#5d6d7e', 0.9),
    standard('#9b59b6', 0.85)
  ];
  for (let i = 0; i < 20; i++) {
    const width = random.range(4, 10);
    const height = random.range(8, 20);
    const depth = random.range(3, 6);
    const wallMat = random.pick(wallMaterials);
    const building = addMesh(group, new THREE.BoxGeometry(width, height, depth), wallMat);
    const x = random.range(-15, 15);
    const z = random.range(-15, 15) - 12;
    building.position.set(x, height / 2, z);
    building.rotation.y = random.range(-Math.PI / 4, Math.PI / 4);
  }

  // Windows (as decorative meshes).
  const windowMat = standard('#ecf0f1', 0.9);
  for (let i = 0; i < 60; i++) {
    const wx = random.range(-14, 14);
    const wz = random.range(-14, 14) - 12;
    const window = addMesh(group, new THREE.BoxGeometry(0.3, 0.5, 0.05), windowMat);
    window.position.set(wx, 0.75, wz);
  }

  // Street lamp.
  const lampBaseMaterial = standard('#c0392b', 0.9);
  const lampShadeMaterial = standard('#f1c40f', 0.5);
  const lamp = addMesh(group, new THREE.SphereGeometry(0.2, 12, 12), lampBaseMaterial, [0, 0, -12]);
  lamp.position.y = 6;
  const shade = addMesh(group, new THREE.SphereGeometry(0.4, 12, 12), lampShadeMaterial, [0, 5.5, -12]);
  shade.scale.y = 0.4;

  const update = () => {
    // City lights could pulse here
  };

  return { group, update };
}

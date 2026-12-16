import * as THREE from 'three';
import type { PropPlacement } from '../types';

type PropId = 'toyBall' | 'chair' | 'table' | 'bookStack' | 'flowerPot' | 'kite' | 'bench' | 'lantern';

function material(color: string | THREE.Color, roughness = 0.7): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: color instanceof THREE.Color ? color : new THREE.Color(color),
    roughness,
    metalness: 0.03
  });
}

function mesh(geometry: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const result = new THREE.Mesh(geometry, mat);
  result.castShadow = true;
  result.receiveShadow = true;
  return result;
}

const builders: Record<PropId, (tint?: string) => THREE.Group> = {
  toyBall: (tint) => {
    const group = new THREE.Group();
    const base = material(tint ?? '#ff6b6b', 0.45);
    const band = material('#ffffff', 0.5);
    const ball = mesh(new THREE.SphereGeometry(0.16, 20, 16), base);
    ball.position.y = 0.16;
    group.add(ball);
    const stripe = mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 24), band);
    stripe.position.y = 0.16;
    stripe.rotation.x = Math.PI / 2.4;
    group.add(stripe);
    return group;
  },
  chair: (tint) => {
    const group = new THREE.Group();
    const wood = material(tint ?? '#c98b57');
    const seat = mesh(new THREE.BoxGeometry(0.34, 0.05, 0.34), wood);
    seat.position.y = 0.24;
    group.add(seat);
    const back = mesh(new THREE.BoxGeometry(0.34, 0.3, 0.05), wood);
    back.position.set(0, 0.4, -0.14);
    group.add(back);
    const legGeo = new THREE.BoxGeometry(0.045, 0.24, 0.045);
    for (const x of [-0.13, 0.13]) {
      for (const z of [-0.13, 0.13]) {
        const leg = mesh(legGeo, wood);
        leg.position.set(x, 0.12, z);
        group.add(leg);
      }
    }
    return group;
  },
  table: (tint) => {
    const group = new THREE.Group();
    const wood = material(tint ?? '#b5794a');
    const top = mesh(new THREE.BoxGeometry(0.62, 0.05, 0.42), wood);
    top.position.y = 0.34;
    group.add(top);
    const legGeo = new THREE.BoxGeometry(0.05, 0.34, 0.05);
    for (const x of [-0.26, 0.26]) {
      for (const z of [-0.16, 0.16]) {
        const leg = mesh(legGeo, wood);
        leg.position.set(x, 0.17, z);
        group.add(leg);
      }
    }
    return group;
  },
  bookStack: (tint) => {
    const group = new THREE.Group();
    const colors = [tint ?? '#e05a4a', '#2fb3a3', '#ffcf4d'];
    colors.forEach((color, index) => {
      const book = mesh(new THREE.BoxGeometry(0.26, 0.05, 0.18), material(color, 0.8));
      book.position.set(0, 0.025 + index * 0.055, 0);
      book.rotation.y = index * 0.12;
      group.add(book);
    });
    return group;
  },
  flowerPot: (tint) => {
    const group = new THREE.Group();
    const pot = mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.16, 16), material(tint ?? '#d9774b'));
    pot.position.y = 0.08;
    group.add(pot);
    const stem = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 8), material('#4f8f4a'));
    stem.position.y = 0.27;
    group.add(stem);
    const petalGeo = new THREE.SphereGeometry(0.045, 10, 8);
    const petalMat = material('#ff9ec4', 0.6);
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const petal = mesh(petalGeo, petalMat);
      petal.position.set(Math.cos(angle) * 0.05, 0.4, Math.sin(angle) * 0.05);
      group.add(petal);
    }
    const center = mesh(new THREE.SphereGeometry(0.03, 10, 8), material('#ffcf4d', 0.6));
    center.position.y = 0.41;
    group.add(center);
    return group;
  },
  kite: (tint) => {
    const group = new THREE.Group();
    const sail = mesh(new THREE.ConeGeometry(0.26, 0.5, 4), material(tint ?? '#ff6b6b', 0.6));
    sail.position.y = 0.28;
    sail.rotation.y = Math.PI / 4;
    group.add(sail);
    const string = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.6, 4), material('#e8e8e8'));
    string.position.y = 0.02;
    group.add(string);
    return group;
  },
  bench: (tint) => {
    const group = new THREE.Group();
    const wood = material(tint ?? '#7f8c8d');
    const seat = mesh(new THREE.BoxGeometry(0.4, 0.05, 0.3), wood);
    seat.position.y = 0.3;
    group.add(seat);
    const legGeo = new THREE.BoxGeometry(0.05, 0.24, 0.05);
    for (const x of [-0.18, 0.18]) {
      for (const z of [-0.18, 0.18]) {
        const leg = mesh(legGeo, wood);
        leg.position.set(x, 0.12, z);
        group.add(leg);
      }
    }
    return group;
  },
  lantern: (tint) => {
    const group = new THREE.Group();
    const torchMaterial = material(tint ?? '#f39c12', 0.7);
    const torch = mesh(new THREE.SphereGeometry(0.15, 12, 12), torchMaterial);
    torch.position.y = 0.3;
    group.add(torch);
    const pole = mesh(new THREE.CylinderGeometry(0.02, 0.04, 1.5, 8), torchMaterial);
    pole.position.y = 0.75;
    group.add(pole);
    return group;
  }
};

export function createProp(propId: string, tint?: string): THREE.Group {
  const builder = builders[propId as PropId];
  if (!builder) {
    throw new Error(`Unknown prop "${propId}". Available: ${Object.keys(builders).join(', ')}`);
  }
  const group = builder(tint);
  group.name = `prop:${propId}`;
  return group;
}

export function placeProp(placement: PropPlacement): THREE.Group {
  const group = createProp(placement.propId, placement.tint);
  group.position.set(...placement.position);
  group.rotation.y = placement.rotationY ?? 0;
  if (placement.scale) group.scale.setScalar(placement.scale);
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return group;
}

export const PROP_LIBRARY = Object.keys(builders);

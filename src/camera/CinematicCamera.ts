import * as THREE from 'three';
import type { CameraMove, CameraShot, EasingName, Vec3 } from '../types';

export interface CameraState {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

const easings: Record<EasingName, (x: number) => number> = {
  linear: (x) => x,
  smooth: (x) => x * x * (3 - 2 * x),
  easeIn: (x) => x * x,
  easeOut: (x) => 1 - (1 - x) * (1 - x)
};

function lerpVec(a: Vec3, b: Vec3, t: number): THREE.Vector3 {
  return new THREE.Vector3(
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  );
}

/**
 * Camera choreography is a pure function of time: the same move list and the
 * same timestamp always produce the same camera transform.
 */
export function evaluateCamera(moves: CameraMove[], time: number, fallback: CameraShot): CameraState {
  if (moves.length === 0) {
    return {
      position: new THREE.Vector3(...fallback.position),
      target: new THREE.Vector3(...fallback.target),
      fov: fallback.fov ?? 42
    };
  }

  const move = moves.find((candidate) => time >= candidate.start && time < candidate.start + candidate.duration);

  if (!move) {
    const last = moves[moves.length - 1];
    const shot = last.to ?? last.from;
    return {
      position: new THREE.Vector3(...shot.position),
      target: new THREE.Vector3(...shot.target),
      fov: shot.fov ?? fallback.fov ?? 42
    };
  }

  const raw = THREE.MathUtils.clamp((time - move.start) / Math.max(0.0001, move.duration), 0, 1);
  const eased = easings[move.easing ?? 'smooth'](raw);

  if (!move.to && (move.kind === 'orbit' || move.kind === 'pan' || move.kind === 'tilt' || move.kind === 'zoom')) {
    return proceduralMove(move, eased, fallback);
  }

  const to = move.to ?? move.from;
  return {
    position: lerpVec(move.from.position, to.position, eased),
    target: lerpVec(move.from.target, to.target, eased),
    fov: THREE.MathUtils.lerp(move.from.fov ?? fallback.fov ?? 42, to.fov ?? fallback.fov ?? 42, eased)
  };
}

function proceduralMove(move: CameraMove, eased: number, fallback: CameraShot): CameraState {
  const shot = move.to ?? move.from;
  const target = new THREE.Vector3(...(move.from.target ?? fallback.target));
  const position = new THREE.Vector3(...shot.position);
  const angle = move.angle ?? Math.PI / 3;

  if (move.kind === 'orbit') {
    const offset = position.clone().sub(target);
    const radius = offset.length();
    const baseAngle = Math.atan2(offset.z, offset.x);
    const next = baseAngle + angle * eased;
    position.set(
      target.x + Math.cos(next) * radius,
      shot.position[1],
      target.z + Math.sin(next) * radius
    );
  }

  if (move.kind === 'pan' || move.kind === 'tilt') {
    const delta = angle * eased;
    const look = move.kind === 'pan' ? new THREE.Vector3(Math.sin(delta), 0, 0) : new THREE.Vector3(0, Math.sin(delta), 0);
    target.add(look.multiplyScalar(4));
  }

  if (move.kind === 'zoom') {
    const offset = position.clone().sub(target);
    const distance = offset.length() * (1 - 0.45 * eased);
    position.copy(target).add(offset.normalize().multiplyScalar(distance));
  }

  if (move.kind === 'track') {
    // Camera follows the shot's position, leading slightly
    const lead = eased * 0.3;
    const leadPos = new THREE.Vector3(
      shot.position[0] + (move.from?.position?.[0] ?? 0) * lead,
      shot.position[1],
      shot.position[2] + (move.from?.position?.[2] ?? 0) * lead
    );
    position.copy(leadPos);
  }

  if (move.kind === 'whipPan') {
    // Rapid swing from one side to the other
    const swingTotal = Math.PI / 2;
    const t = eased; // 0 to 1 over the clip duration
    const swing = swingTotal * Math.sin(t * Math.PI); // sine curve for smooth whip
    const offset = position.clone().sub(target);
    const horizontalOffset = offset.x * Math.cos(swing) + offset.z * Math.sin(swing);
    const depthOffset = -offset.x * Math.sin(swing) + offset.z * Math.cos(swing);
    position.set(
      target.x + horizontalOffset,
      target.y,
      target.z + depthOffset
    );
  }

  return {
    position,
    target,
    fov: THREE.MathUtils.lerp(shot.fov ?? fallback.fov ?? 42, (shot.fov ?? 42) - 8 * eased, 1)
  };
}

export const SHOT_LIBRARY: Record<string, CameraShot> = {
  establishing: { position: [0, 3.4, 13], target: [0, 1.0, 0], fov: 46 },
  wide: { position: [0, 2.2, 8.5], target: [0, 1.0, 0], fov: 42 },
  medium: { position: [0, 1.6, 5.2], target: [0, 1.05, 0], fov: 38 },
  close: { position: [0, 1.55, 2.9], target: [0, 1.15, 0], fov: 34 },
  'two-shot': { position: [1.2, 1.8, 6.4], target: [0, 1.05, 0], fov: 40 }
};

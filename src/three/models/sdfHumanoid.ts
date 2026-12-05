import * as THREE from 'three';
import { BODY_TEMPLATES, BodyType } from '../spec/rigSpec';

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

function sdTaperedCapsule(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ra: number,
  rb: number
): number {
  const pax = px - ax;
  const pay = py - ay;
  const paz = pz - az;
  const bax = bx - ax;
  const bay = by - ay;
  const baz = bz - az;
  const dotBA = bax * bax + bay * bay + baz * baz;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / dotBA));
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  const dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h);
}

function sdEllipsoid(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): number {
  const x = (px - cx) / rx;
  const y = (py - cy) / ry;
  const z = (pz - cz) / rz;
  const k0 = Math.sqrt(x * x + y * y + z * z);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const x2 = x / rx;
  const y2 = y / ry;
  const z2 = z / rz;
  const k1 = Math.sqrt(x2 * x2 + y2 * y2 + z2 * z2);
  return (k0 * (k0 - 1.0)) / k1;
}

/**
 * Evaluates the continuous adult humanoid Signed Distance Field for 'male' or 'female'.
 * Shared calm featureless stardust face/head, distinct collarbone -> shoulder cap -> upper arm
 * articulation with natural underarm clearance, and clear adult sexual dimorphism purely via form.
 * Units: meters, +Y up, +Z forward, ground origin (0,0,0), total height 1.68m.
 */
export function evaluateHumanoidSDF(
  x: number,
  y: number,
  z: number,
  bodyType: BodyType = 'male'
): number {
  const ax = Math.abs(x);
  const joints = BODY_TEMPLATES[bodyType].joints;
  const isMale = bodyType === 'male';

  // 1. Head & Jawline (featureless stardust cranium; subtle jaw structure only)
  const cranium = sdEllipsoid(x, y, z, 0, 1.562, 0.004, 0.076, 0.116, 0.091);
  const lowerFace = isMale
    ? sdEllipsoid(x, y, z, 0, 1.486, 0.015, 0.058, 0.071, 0.073)
    : sdEllipsoid(x, y, z, 0, 1.488, 0.014, 0.052, 0.071, 0.071);
  let head = smin(cranium, lowerFace, 0.036);

  const ear = sdEllipsoid(ax, y, z, 0.073, 1.525, -0.004, 0.01, 0.021, 0.015);
  head = smin(head, ear, 0.01);

  // 2. Neck (clean column ending clearly at clavicle base y = 1.352)
  const neck = isMale
    ? sdTaperedCapsule(x, y, z, 0, 1.462, 0.005, 0, 1.348, 0.002, 0.047, 0.055)
    : sdTaperedCapsule(x, y, z, 0, 1.462, 0.005, 0, 1.348, 0.002, 0.038, 0.044);
  let d = smin(head, neck, 0.022);

  // 3. Torso: Collarbone Shelf + Ribcage/Chest/Back + Waist + Pelvis/Glutes
  if (isMale) {
    // Athletic male torso: broad chest & upper back thickness, narrow lean waist, compact hips (no ab blocks)
    const upperChest = sdEllipsoid(x, y, z, 0, 1.225, 0.004, 0.146, 0.118, 0.088);
    const chestPec = sdEllipsoid(ax, y, z, 0.058, 1.216, 0.044, 0.072, 0.048, 0.044);
    const upperBack = sdEllipsoid(ax, y, z, 0.060, 1.222, -0.040, 0.070, 0.074, 0.046);
    const midWaist = sdEllipsoid(x, y, z, 0, 1.038, 0.001, 0.116, 0.142, 0.080);
    const pelvis = sdEllipsoid(x, y, z, 0, 0.880, 0.002, 0.114, 0.110, 0.080);
    const glute = sdEllipsoid(ax, y, z, 0.048, 0.868, -0.034, 0.052, 0.064, 0.044);

    let torso = smin(upperChest, chestPec, 0.028);
    torso = smin(torso, upperBack, 0.028);
    torso = smin(torso, midWaist, 0.054);
    torso = smin(torso, pelvis, 0.046);
    torso = smin(torso, glute, 0.026);

    // Subtle collarbone/trap shelf (~10 deg drop from neck out to shoulder cap)
    const clavicle = sdTaperedCapsule(ax, y, z, 0.02, 1.340, 0.002, 0.156, 1.312, 0.002, 0.038, 0.030);
    d = smin(d, clavicle, 0.018);
    d = smin(d, torso, 0.022);
  } else {
    // Graceful adult female torso: clear collarbone/shoulder, natural bust, defined waist, expanding hips & glutes
    const ribcage = sdEllipsoid(x, y, z, 0, 1.225, 0.002, 0.113, 0.112, 0.072);
    const upperBack = sdEllipsoid(x, y, z, 0, 1.225, -0.026, 0.095, 0.074, 0.044);
    const bust = sdEllipsoid(ax, y, z, 0.052, 1.196, 0.044, 0.048, 0.045, 0.048);
    const midWaist = sdEllipsoid(x, y, z, 0, 1.050, 0.001, 0.096, 0.124, 0.066);
    const pelvis = sdEllipsoid(x, y, z, 0, 0.872, 0.000, 0.136, 0.112, 0.080);
    const hipCurve = sdEllipsoid(ax, y, z, 0.068, 0.885, 0.000, 0.074, 0.084, 0.072);
    const glute = sdEllipsoid(ax, y, z, 0.056, 0.860, -0.044, 0.064, 0.076, 0.056);

    let torso = smin(ribcage, upperBack, 0.024);
    torso = smin(torso, bust, 0.032);
    torso = smin(torso, midWaist, 0.050);
    torso = smin(torso, pelvis, 0.052);
    torso = smin(torso, hipCurve, 0.034);
    torso = smin(torso, glute, 0.032);

    // Clear horizontal-gently-angled clavicle shelf (no exaggerated droopy slope)
    const clavicle = sdTaperedCapsule(ax, y, z, 0.018, 1.338, 0.002, 0.136, 1.308, 0.002, 0.031, 0.025);
    d = smin(d, clavicle, 0.016);
    d = smin(d, torso, 0.020);
  }

  // 4. Distinct Shoulder Cap -> Upper Arm -> Forearm (clear armpit fold & underarm air gap)
  const sh = joints.Shoulder_L;
  const el = joints.Elbow_L;
  const wr = joints.Wrist_L;

  const deltoidCap = isMale
    ? sdEllipsoid(ax, y, z, sh.x - 0.002, sh.y, sh.z, 0.040, 0.042, 0.042)
    : sdEllipsoid(ax, y, z, sh.x - 0.002, sh.y, sh.z, 0.032, 0.036, 0.035);

  const upperArm = sdTaperedCapsule(
    ax,
    y,
    z,
    sh.x + 0.002,
    sh.y - 0.018,
    sh.z + 0.001,
    el.x,
    el.y,
    el.z,
    isMale ? 0.043 : 0.034,
    isMale ? 0.035 : 0.027
  );
  const forearm = sdTaperedCapsule(
    ax,
    y,
    z,
    el.x,
    el.y,
    el.z,
    wr.x,
    wr.y,
    wr.z,
    isMale ? 0.035 : 0.027,
    isMale ? 0.024 : 0.020
  );

  // Crisp k=0.015..0.017 blend preserves a genuine shoulder cap turn & visible armpit clearance
  const shoulderUnit = smin(deltoidCap, upperArm, 0.016);
  const fullArm = smin(shoulderUnit, forearm, 0.018);
  d = smin(d, fullArm, isMale ? 0.016 : 0.014);

  // 5. Relaxed Hand (palm + fingers + thumb) aligned with Wrist_L & HandCenter_L
  const hc = joints.HandCenter_L;
  const handScale = isMale ? 1.0 : 0.9;
  const palm = sdEllipsoid(
    ax,
    y,
    z,
    hc.x + 0.001,
    hc.y + 0.022,
    hc.z - 0.002,
    0.016 * handScale,
    0.052 * handScale,
    0.026 * handScale
  );
  const fingers = sdTaperedCapsule(
    ax,
    y,
    z,
    hc.x + 0.001,
    hc.y,
    hc.z - 0.001,
    hc.x - 0.007,
    hc.y - 0.066 * handScale,
    hc.z + 0.006,
    0.020 * handScale,
    0.010 * handScale
  );
  const thumb = sdTaperedCapsule(
    ax,
    y,
    z,
    hc.x - 0.008,
    hc.y + 0.044,
    hc.z + 0.009,
    hc.x - 0.020,
    hc.y,
    hc.z + 0.022,
    0.010 * handScale,
    0.007 * handScale
  );
  let hand = smin(palm, fingers, 0.018);
  hand = smin(hand, thumb, 0.011);
  d = smin(d, hand, 0.013);

  // 6. Legs & Grounded Feet
  const th = joints.Thigh_L;
  const kn = joints.Knee_L;
  const ak = joints.Ankle_L;

  const thigh = sdTaperedCapsule(
    ax,
    y,
    z,
    th.x,
    th.y,
    th.z,
    kn.x,
    kn.y,
    kn.z,
    isMale ? 0.057 : 0.064,
    isMale ? 0.044 : 0.042
  );
  const calf = sdTaperedCapsule(
    ax,
    y,
    z,
    kn.x,
    kn.y,
    kn.z,
    ak.x,
    ak.y,
    ak.z,
    isMale ? 0.046 : 0.043,
    isMale ? 0.029 : 0.026
  );
  const leg = smin(thigh, calf, 0.024);
  d = smin(d, leg, isMale ? 0.028 : 0.040);

  const foot = sdTaperedCapsule(
    ax,
    y,
    z,
    ak.x,
    0.036,
    -0.018,
    ak.x + 0.002,
    0.022,
    0.078,
    isMale ? 0.034 : 0.030,
    isMale ? 0.026 : 0.023
  );
  const ankleBridge = smin(d, foot, 0.019);
  d = smax(ankleBridge, -y, 0.006);

  return d;
}

/** Backward-compatible default evaluator alias */
export function evaluateNeutralHumanoidSDF(x: number, y: number, z: number): number {
  return evaluateHumanoidSDF(x, y, z, 'male');
}

function computeGradientNormal(
  x: number,
  y: number,
  z: number,
  bodyType: BodyType,
  out: THREE.Vector3
): THREE.Vector3 {
  const eps = 0.004;
  const gx =
    evaluateHumanoidSDF(x + eps, y, z, bodyType) -
    evaluateHumanoidSDF(x - eps, y, z, bodyType);
  const gy =
    evaluateHumanoidSDF(x, y + eps, z, bodyType) -
    evaluateHumanoidSDF(x, y - eps, z, bodyType);
  const gz =
    evaluateHumanoidSDF(x, y, z + eps, bodyType) -
    evaluateHumanoidSDF(x, y, z - eps, bodyType);
  out.set(gx, gy, gz);
  if (out.lengthSq() > 1e-12) out.normalize();
  else out.set(0, 1, 0);
  return out;
}

const CUBE_EDGES: ReadonlyArray<[number, number]> = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const CORNER_OFFSETS: ReadonlyArray<[number, number, number]> = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
];

/**
 * Extracts a clean, watertight, smooth BufferGeometry from the selected adult SDF body template
 * using Naive Surface Nets + neighbor relaxation + analytical gradient normals.
 */
export function buildHumanoidSDFGeometry(
  bodyType: BodyType = 'male',
  step = 0.0125
): THREE.BufferGeometry {
  const minX = -0.32;
  const maxX = 0.32;
  const minY = -0.025;
  const maxY = 1.71;
  const minZ = -0.15;
  const maxZ = 0.17;

  const nx = Math.ceil((maxX - minX) / step) + 1;
  const ny = Math.ceil((maxY - minY) / step) + 1;
  const nz = Math.ceil((maxZ - minZ) / step) + 1;

  const gridIdx = (ix: number, iy: number, iz: number) => (iz * ny + iy) * nx + ix;
  const field = new Float32Array(nx * ny * nz);

  for (let iz = 0; iz < nz; iz++) {
    const z = minZ + iz * step;
    for (let iy = 0; iy < ny; iy++) {
      const y = minY + iy * step;
      const rowBase = (iz * ny + iy) * nx;
      for (let ix = 0; ix < nx; ix++) {
        const x = minX + ix * step;
        field[rowBase + ix] = evaluateHumanoidSDF(x, y, z, bodyType);
      }
    }
  }

  const cxMax = nx - 1;
  const cyMax = ny - 1;
  const czMax = nz - 1;
  const cellVertex = new Int32Array(cxMax * cyMax * czMax);
  cellVertex.fill(-1);

  const positions: number[] = [];
  const cornerVals = new Float32Array(8);

  for (let iz = 0; iz < czMax; iz++) {
    for (let iy = 0; iy < cyMax; iy++) {
      for (let ix = 0; ix < cxMax; ix++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [ox, oy, oz] = CORNER_OFFSETS[c];
          const val = field[gridIdx(ix + ox, iy + oy, iz + oz)];
          cornerVals[c] = val;
          if (val < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sumX = 0;
        let sumY = 0;
        let sumZ = 0;
        let crossings = 0;

        for (let e = 0; e < 12; e++) {
          const [c0, c1] = CUBE_EDGES[e];
          const v0 = cornerVals[c0];
          const v1 = cornerVals[c1];
          if ((v0 < 0) === (v1 < 0)) continue;

          const denom = v0 - v1;
          const t = Math.abs(denom) > 1e-7 ? v0 / denom : 0.5;
          const [x0, y0, z0] = CORNER_OFFSETS[c0];
          const [x1, y1, z1] = CORNER_OFFSETS[c1];
          sumX += x0 + (x1 - x0) * t;
          sumY += y0 + (y1 - y0) * t;
          sumZ += z0 + (z1 - z0) * t;
          crossings++;
        }

        if (crossings === 0) continue;
        const vIdx = positions.length / 3;
        positions.push(
          minX + (ix + sumX / crossings) * step,
          minY + (iy + sumY / crossings) * step,
          minZ + (iz + sumZ / crossings) * step
        );
        cellVertex[(iz * cyMax + iy) * cxMax + ix] = vIdx;
      }
    }
  }

  const getCellVert = (ix: number, iy: number, iz: number) => {
    if (ix < 0 || iy < 0 || iz < 0 || ix >= cxMax || iy >= cyMax || iz >= czMax) return -1;
    return cellVertex[(iz * cyMax + iy) * cxMax + ix];
  };

  const indices: number[] = [];
  const addQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) {
      indices.push(a, b, d);
      indices.push(b, c, d);
    } else {
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  };

  for (let iz = 1; iz < czMax; iz++) {
    for (let iy = 1; iy < cyMax; iy++) {
      for (let ix = 1; ix < cxMax; ix++) {
        const v0 = field[gridIdx(ix, iy, iz)] < 0;

        if (ix < cxMax) {
          const vx = field[gridIdx(ix + 1, iy, iz)] < 0;
          if (v0 !== vx) {
            addQuad(
              getCellVert(ix, iy - 1, iz - 1),
              getCellVert(ix, iy, iz - 1),
              getCellVert(ix, iy, iz),
              getCellVert(ix, iy - 1, iz),
              v0
            );
          }
        }

        if (iy < cyMax) {
          const vy = field[gridIdx(ix, iy + 1, iz)] < 0;
          if (v0 !== vy) {
            addQuad(
              getCellVert(ix - 1, iy, iz - 1),
              getCellVert(ix - 1, iy, iz),
              getCellVert(ix, iy, iz),
              getCellVert(ix, iy, iz - 1),
              v0
            );
          }
        }

        if (iz < czMax) {
          const vz = field[gridIdx(ix, iy, iz + 1)] < 0;
          if (v0 !== vz) {
            addQuad(
              getCellVert(ix - 1, iy - 1, iz),
              getCellVert(ix, iy - 1, iz),
              getCellVert(ix, iy, iz),
              getCellVert(ix - 1, iy, iz),
              v0
            );
          }
        }
      }
    }
  }

  // 2 passes of neighbor relaxation + SDF zero-level projection
  const vertCount = positions.length / 3;
  const neighbors: number[][] = Array.from({ length: vertCount }, () => []);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    neighbors[a].push(b, c);
    neighbors[b].push(a, c);
    neighbors[c].push(a, b);
  }

  const smoothed = new Float32Array(positions);
  const tmpN = new THREE.Vector3();

  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(smoothed);
    for (let v = 0; v < vertCount; v++) {
      const nb = neighbors[v];
      if (nb.length === 0) continue;
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (let j = 0; j < nb.length; j++) {
        const k = nb[j] * 3;
        ax += smoothed[k];
        ay += smoothed[k + 1];
        az += smoothed[k + 2];
      }
      const inv = 1 / nb.length;
      let px = smoothed[v * 3] * 0.5 + ax * inv * 0.5;
      let py = smoothed[v * 3 + 1] * 0.5 + ay * inv * 0.5;
      let pz = smoothed[v * 3 + 2] * 0.5 + az * inv * 0.5;

      const sd = evaluateHumanoidSDF(px, py, pz, bodyType);
      computeGradientNormal(px, py, pz, bodyType, tmpN);
      px -= tmpN.x * sd * 0.85;
      py -= tmpN.y * sd * 0.85;
      pz -= tmpN.z * sd * 0.85;

      next[v * 3] = px;
      next[v * 3 + 1] = py;
      next[v * 3 + 2] = pz;
    }
    smoothed.set(next);
  }

  const normals = new Float32Array(vertCount * 3);
  for (let v = 0; v < vertCount; v++) {
    computeGradientNormal(
      smoothed[v * 3],
      smoothed[v * 3 + 1],
      smoothed[v * 3 + 2],
      bodyType,
      tmpN
    );
    normals[v * 3] = tmpN.x;
    normals[v * 3 + 1] = tmpN.y;
    normals[v * 3 + 2] = tmpN.z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(smoothed, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

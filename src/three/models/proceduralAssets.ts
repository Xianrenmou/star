import * as THREE from 'three';
import {
  BODY_TEMPLATES,
  BodyType,
  BONE_NAMES,
  HairAccessoryId,
  TopAccessoryId,
  TouchZoneId,
} from '../spec/rigSpec';
import { buildHumanoidSDFGeometry } from './sdfHumanoid';

export interface LoftSlice {
  x?: number;
  y: number;
  z?: number;
  rx: number;
  rz: number;
  superPower?: number;
  frontFlatten?: number;
}

/**
 * Builds a smooth closed lofted BufferGeometry from horizontal cross-section slices.
 */
function buildLoftedGeometry(
  slices: LoftSlice[],
  radialSegments = 28,
  capBottom = true,
  capTop = true
): THREE.BufferGeometry {
  const ringStride = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    const v = i / Math.max(1, slices.length - 1);
    const cx = s.x ?? 0;
    const cz = s.z ?? 0;
    const p = s.superPower ?? 2.0;
    const frontFlatten = s.frontFlatten ?? 0;

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const sx = Math.sign(cosT) * Math.pow(Math.abs(cosT), 2 / p);
      let sz = Math.sign(sinT) * Math.pow(Math.abs(sinT), 2 / p);

      if (frontFlatten > 0 && sz > 0) {
        sz *= 1 - frontFlatten * Math.pow(sz, 1.5);
      }

      positions.push(cx + sx * s.rx, s.y, cz + sz * s.rz);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < slices.length - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = a + 1;
      const c = (i + 1) * ringStride + j;
      const d = c + 1;

      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  if (capBottom && slices.length > 0) {
    const bottom = slices[0];
    const centerIdx = positions.length / 3;
    positions.push(bottom.x ?? 0, bottom.y, bottom.z ?? 0);
    uvs.push(0.5, 0);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(centerIdx, j, j + 1);
    }
  }

  if (capTop && slices.length > 0) {
    const top = slices[slices.length - 1];
    const topRingStart = (slices.length - 1) * ringStride;
    const centerIdx = positions.length / 3;
    positions.push(top.x ?? 0, top.y, top.z ?? 0);
    uvs.push(0.5, 1);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(centerIdx, topRingStart + j + 1, topRingStart + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a limb/sleeve loft oriented cleanly along vector p0 -> p1 in local coordinates.
 */
function buildAlignedLimbGeometry(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  profile: Array<{ t: number; rx: number; rz: number; superPower?: number }>,
  radialSegments = 20,
  capStart = true,
  capEnd = true
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const unitDir = dir.clone().normalize();

  const slices: LoftSlice[] = profile.map((p) => ({
    y: p.t * len,
    rx: p.rx,
    rz: p.rz,
    superPower: p.superPower ?? 2.0,
  }));

  const geo = buildLoftedGeometry(slices, radialSegments, capStart, capEnd);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    unitDir
  );
  const mat = new THREE.Matrix4().compose(p0, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  geo.computeVertexNormals();
  return geo;
}

function createPlaceholderMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xd0dae8,
    roughness: 0.55,
    metalness: 0.1,
  });
}

function tagMesh(
  mesh: THREE.Mesh,
  name: string,
  zoneHint: TouchZoneId,
  slot: 'body' | 'hair' | 'top'
): THREE.Mesh {
  mesh.name = name;
  mesh.userData.zoneHint = zoneHint;
  mesh.userData.accessorySlot = slot;
  return mesh;
}

/**
 * Builds the canonical adult male or female 3D humanoid base body + full bone & socket hierarchy.
 */
export function buildBaseBodyGroup(bodyType: BodyType = 'male'): THREE.Group {
  const mat = createPlaceholderMaterial();
  const joints = BODY_TEMPLATES[bodyType].joints;

  const root = new THREE.Group();
  root.name = BONE_NAMES.ROOT;
  root.userData.bodyType = bodyType;

  // ── Skeleton / Transform Hierarchy ──
  const hips = new THREE.Group();
  hips.name = BONE_NAMES.HIPS;
  hips.position.copy(joints.Hips);
  root.add(hips);

  const spine = new THREE.Group();
  spine.name = BONE_NAMES.SPINE;
  spine.position.copy(joints.Spine).sub(joints.Hips);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.name = BONE_NAMES.CHEST;
  chest.position.copy(joints.Chest).sub(joints.Spine);
  spine.add(chest);

  const socketTop = new THREE.Group();
  socketTop.name = BONE_NAMES.SOCKET_TOP;
  socketTop.position.set(0, 0, 0);
  chest.add(socketTop);

  const neck = new THREE.Group();
  neck.name = BONE_NAMES.NECK;
  neck.position.copy(joints.Neck).sub(joints.Chest);
  chest.add(neck);

  const head = new THREE.Group();
  head.name = BONE_NAMES.HEAD;
  head.position.copy(joints.Head).sub(joints.Neck);
  neck.add(head);

  const socketHair = new THREE.Group();
  socketHair.name = BONE_NAMES.SOCKET_HAIR;
  socketHair.position.copy(joints.Socket_Hair).sub(joints.Head);
  head.add(socketHair);

  for (const side of ['L', 'R'] as const) {
    const shoulderWorld = side === 'L' ? joints.Shoulder_L : joints.Shoulder_R;
    const elbowWorld = side === 'L' ? joints.Elbow_L : joints.Elbow_R;
    const wristWorld = side === 'L' ? joints.Wrist_L : joints.Wrist_R;

    const shoulderNode = new THREE.Group();
    shoulderNode.name = side === 'L' ? BONE_NAMES.SHOULDER_L : BONE_NAMES.SHOULDER_R;
    shoulderNode.position.copy(shoulderWorld).sub(joints.Chest);
    chest.add(shoulderNode);

    const upperArmNode = new THREE.Group();
    upperArmNode.name = side === 'L' ? BONE_NAMES.UPPER_ARM_L : BONE_NAMES.UPPER_ARM_R;
    shoulderNode.add(upperArmNode);

    const elbowLocal = elbowWorld.clone().sub(shoulderWorld);
    const forearmNode = new THREE.Group();
    forearmNode.name = side === 'L' ? BONE_NAMES.FOREARM_L : BONE_NAMES.FOREARM_R;
    forearmNode.position.copy(elbowLocal);
    upperArmNode.add(forearmNode);

    const wristLocal = wristWorld.clone().sub(elbowWorld);
    const handNode = new THREE.Group();
    handNode.name = side === 'L' ? BONE_NAMES.HAND_L : BONE_NAMES.HAND_R;
    handNode.position.copy(wristLocal);
    forearmNode.add(handNode);
  }

  for (const side of ['L', 'R'] as const) {
    const thighWorld = side === 'L' ? joints.Thigh_L : joints.Thigh_R;
    const kneeWorld = side === 'L' ? joints.Knee_L : joints.Knee_R;
    const ankleWorld = side === 'L' ? joints.Ankle_L : joints.Ankle_R;

    const thighNode = new THREE.Group();
    thighNode.name = side === 'L' ? BONE_NAMES.THIGH_L : BONE_NAMES.THIGH_R;
    thighNode.position.copy(thighWorld).sub(joints.Hips);
    hips.add(thighNode);

    const calfNode = new THREE.Group();
    calfNode.name = side === 'L' ? BONE_NAMES.CALF_L : BONE_NAMES.CALF_R;
    calfNode.position.copy(kneeWorld).sub(thighWorld);
    thighNode.add(calfNode);

    const footNode = new THREE.Group();
    footNode.name = side === 'L' ? BONE_NAMES.FOOT_L : BONE_NAMES.FOOT_R;
    footNode.position.copy(ankleWorld).sub(kneeWorld);
    calfNode.add(footNode);
  }

  // ── Seamless Continuous Adult SDF Silhouette ──
  const bodyGeo = buildHumanoidSDFGeometry(bodyType, 0.0125);
  const bodyMesh = new THREE.Mesh(bodyGeo, mat);
  bodyMesh.name = 'Mesh_BaseBody';
  bodyMesh.userData.accessorySlot = 'body';
  bodyMesh.userData.bodyType = bodyType;
  root.add(bodyMesh);

  return root;
}

/**
 * Builds Hairstyle A: Sculpted Architectural Bob (齐耳短发)
 * Local origin matches Socket_Hair (Head center).
 */
export function buildHairBobGroup(): THREE.Group {
  const mat = createPlaceholderMaterial();
  const group = new THREE.Group();
  group.name = 'Accessory_Hair_Bob';

  const crownGeo = buildLoftedGeometry(
    [
      { y: -0.095, rx: 0.094, rz: 0.1, z: -0.02 },
      { y: -0.045, rx: 0.1, rz: 0.106, z: -0.016 },
      { y: 0.015, rx: 0.102, rz: 0.11, z: -0.01 },
      { y: 0.075, rx: 0.096, rz: 0.112, z: -0.006 },
      { y: 0.125, rx: 0.08, rz: 0.096, z: -0.004 },
      { y: 0.156, rx: 0.044, rz: 0.055, z: -0.005 },
    ],
    32
  );
  group.add(tagMesh(new THREE.Mesh(crownGeo, mat), 'HairBob_Crown', 'crown', 'hair'));

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const curtainGeo = buildLoftedGeometry(
      [
        { y: -0.102, x: sign * 0.08, z: 0.014, rx: 0.021, rz: 0.046, superPower: 2.3 },
        { y: -0.035, x: sign * 0.087, z: 0.013, rx: 0.023, rz: 0.052, superPower: 2.3 },
        { y: 0.04, x: sign * 0.089, z: 0.009, rx: 0.022, rz: 0.052 },
        { y: 0.1, x: sign * 0.072, z: 0.007, rx: 0.021, rz: 0.042 },
      ],
      18
    );
    group.add(tagMesh(new THREE.Mesh(curtainGeo, mat), `HairBob_Side_${side}`, 'head_back', 'hair'));
  }

  const bangCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.082, 0.048, 0.042),
    new THREE.Vector3(-0.041, 0.068, 0.086),
    new THREE.Vector3(0.0, 0.064, 0.094),
    new THREE.Vector3(0.044, 0.056, 0.084),
    new THREE.Vector3(0.082, 0.042, 0.042),
  ]);
  const bangGeo = new THREE.TubeGeometry(bangCurve, 24, 0.027, 14, false);
  bangGeo.scale(1.0, 1.35, 0.78);
  group.add(tagMesh(new THREE.Mesh(bangGeo, mat), 'HairBob_Fringe', 'forehead', 'hair'));

  return group;
}

/**
 * Builds Hairstyle B: Layered Swept Spiky Cut (利落短刺)
 * Local origin matches Socket_Hair (Head center).
 */
export function buildHairSpikesGroup(): THREE.Group {
  const mat = createPlaceholderMaterial();
  const group = new THREE.Group();
  group.name = 'Accessory_Hair_Spikes';

  const capGeo = buildLoftedGeometry(
    [
      { y: 0.01, rx: 0.086, rz: 0.094, z: -0.016 },
      { y: 0.058, rx: 0.09, rz: 0.102, z: -0.011 },
      { y: 0.105, rx: 0.082, rz: 0.096, z: -0.007 },
      { y: 0.145, rx: 0.054, rz: 0.065, z: -0.007 },
    ],
    28
  );
  group.add(tagMesh(new THREE.Mesh(capGeo, mat), 'HairSpikes_BaseCap', 'crown', 'hair'));

  const locks: Array<{
    p0: [number, number, number];
    p1: [number, number, number];
    r0: number;
    r1: number;
  }> = [
    { p0: [-0.045, 0.085, 0.064], p1: [-0.084, 0.052, 0.112], r0: 0.023, r1: 0.004 },
    { p0: [0.0, 0.098, 0.067], p1: [-0.015, 0.072, 0.128], r0: 0.025, r1: 0.004 },
    { p0: [0.048, 0.088, 0.061], p1: [0.084, 0.058, 0.11], r0: 0.022, r1: 0.004 },
    { p0: [-0.032, 0.115, 0.015], p1: [-0.066, 0.212, -0.018], r0: 0.027, r1: 0.005 },
    { p0: [0.015, 0.125, 0.02], p1: [0.024, 0.228, -0.012], r0: 0.029, r1: 0.005 },
    { p0: [0.052, 0.108, 0.005], p1: [0.096, 0.192, -0.034], r0: 0.025, r1: 0.005 },
    { p0: [-0.01, 0.11, -0.035], p1: [-0.022, 0.195, -0.102], r0: 0.029, r1: 0.005 },
    { p0: [0.076, 0.055, -0.01], p1: [0.124, 0.078, -0.06], r0: 0.023, r1: 0.004 },
    { p0: [-0.076, 0.055, -0.01], p1: [-0.124, 0.078, -0.06], r0: 0.023, r1: 0.004 },
    { p0: [0.042, 0.035, -0.076], p1: [0.074, 0.032, -0.142], r0: 0.025, r1: 0.005 },
    { p0: [-0.042, 0.035, -0.076], p1: [-0.074, 0.032, -0.142], r0: 0.025, r1: 0.005 },
    { p0: [0.0, 0.005, -0.086], p1: [0.0, -0.035, -0.132], r0: 0.025, r1: 0.004 },
  ];

  locks.forEach((lk, idx) => {
    const geo = buildAlignedLimbGeometry(
      new THREE.Vector3(...lk.p0),
      new THREE.Vector3(...lk.p1),
      [
        { t: 0, rx: lk.r0, rz: lk.r0 * 0.85 },
        { t: 0.45, rx: lk.r0 * 0.68, rz: lk.r0 * 0.58 },
        { t: 1.0, rx: lk.r1, rz: lk.r1 },
      ],
      14
    );
    group.add(tagMesh(new THREE.Mesh(geo, mat), `HairSpikes_Lock_${idx}`, 'crown', 'hair'));
  });

  return group;
}

/**
 * Builds Top A: Relaxed Crew-Neck Tee (宽松短袖) fitted to the selected adult body template.
 * Local origin matches Socket_Top (Chest at BODY_TEMPLATES[bodyType].joints.Chest).
 */
export function buildTopTeeGroup(bodyType: BodyType = 'male'): THREE.Group {
  const mat = createPlaceholderMaterial();
  const group = new THREE.Group();
  group.name = `Accessory_Top_Tee_${bodyType}`;

  const joints = BODY_TEMPLATES[bodyType].joints;
  const chestY = joints.Chest.y;
  const isMale = bodyType === 'male';

  const bodyGeo = buildLoftedGeometry(
    isMale
      ? [
          { y: 0.89 - chestY, rx: 0.132, rz: 0.100, z: 0.0, superPower: 2.2 },
          { y: 1.02 - chestY, rx: 0.132, rz: 0.098, z: 0.0, superPower: 2.2 },
          { y: 1.13 - chestY, rx: 0.152, rz: 0.108, z: 0.002, superPower: 2.25 },
          { y: 1.22 - chestY, rx: 0.164, rz: 0.114, z: 0.004, superPower: 2.25 },
          { y: 1.30 - chestY, rx: 0.158, rz: 0.098, z: 0.002, superPower: 2.15 },
          { y: 1.345 - chestY, rx: 0.114, rz: 0.078, z: 0.001, superPower: 2.1 },
          { y: 1.362 - chestY, rx: 0.072, rz: 0.068, z: 0.002 },
        ]
      : [
          { y: 0.89 - chestY, rx: 0.150, rz: 0.104, z: -0.004, superPower: 2.2 },
          { y: 1.04 - chestY, rx: 0.114, rz: 0.084, z: 0.0, superPower: 2.2 },
          { y: 1.14 - chestY, rx: 0.128, rz: 0.098, z: 0.004, superPower: 2.25 },
          { y: 1.205 - chestY, rx: 0.136, rz: 0.108, z: 0.008, superPower: 2.25 },
          { y: 1.295 - chestY, rx: 0.136, rz: 0.088, z: 0.002, superPower: 2.15 },
          { y: 1.340 - chestY, rx: 0.098, rz: 0.070, z: 0.001, superPower: 2.1 },
          { y: 1.360 - chestY, rx: 0.062, rz: 0.060, z: 0.002 },
        ],
    32
  );
  group.add(tagMesh(new THREE.Mesh(bodyGeo, mat), 'TopTee_Torso', 'chest', 'top'));

  const collarGeo = new THREE.TorusGeometry(isMale ? 0.068 : 0.058, 0.01, 12, 28);
  collarGeo.rotateX(Math.PI / 2 + 0.06);
  collarGeo.translate(0, 1.356 - chestY, 0.002);
  group.add(tagMesh(new THREE.Mesh(collarGeo, mat), 'TopTee_Collar', 'chest', 'top'));

  const sleeveR = isMale ? 0.058 : 0.048;
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const shoulderLocal = (side === 'L' ? joints.Shoulder_L : joints.Shoulder_R)
      .clone()
      .sub(joints.Chest);
    const elbowLocal = (side === 'L' ? joints.Elbow_L : joints.Elbow_R)
      .clone()
      .sub(joints.Chest);
    const sleeveEnd = shoulderLocal.clone().lerp(elbowLocal, 0.54);
    const sleeveZone: TouchZoneId = side === 'L' ? 'shoulder_l' : 'shoulder_r';

    const sleeveGeo = buildAlignedLimbGeometry(
      shoulderLocal.clone().add(new THREE.Vector3(sign * -0.014, 0.008, 0)),
      sleeveEnd,
      [
        { t: 0.0, rx: sleeveR, rz: sleeveR - 0.001 },
        { t: 0.4, rx: sleeveR - 0.002, rz: sleeveR - 0.003 },
        { t: 0.9, rx: sleeveR - 0.004, rz: sleeveR - 0.005 },
        { t: 1.0, rx: sleeveR - 0.003, rz: sleeveR - 0.004 },
      ],
      22
    );
    group.add(tagMesh(new THREE.Mesh(sleeveGeo, mat), `TopTee_Sleeve_${side}`, sleeveZone, 'top'));
  }

  return group;
}

/**
 * Builds Top B: Structured Stand-Collar Cropped Jacket (立领夹克) fitted to the selected adult body template.
 * Local origin matches Socket_Top (Chest at BODY_TEMPLATES[bodyType].joints.Chest).
 */
export function buildTopJacketGroup(bodyType: BodyType = 'male'): THREE.Group {
  const mat = createPlaceholderMaterial();
  const group = new THREE.Group();
  group.name = `Accessory_Top_Jacket_${bodyType}`;

  const joints = BODY_TEMPLATES[bodyType].joints;
  const chestY = joints.Chest.y;
  const isMale = bodyType === 'male';

  const jacketGeo = buildLoftedGeometry(
    isMale
      ? [
          { y: 0.935 - chestY, rx: 0.136, rz: 0.104, z: 0.0, superPower: 2.4 },
          { y: 1.00 - chestY, rx: 0.140, rz: 0.108, z: 0.001, superPower: 2.45 },
          { y: 1.12 - chestY, rx: 0.160, rz: 0.116, z: 0.003, superPower: 2.5 },
          { y: 1.22 - chestY, rx: 0.172, rz: 0.122, z: 0.004, superPower: 2.5 },
          { y: 1.30 - chestY, rx: 0.168, rz: 0.106, z: 0.002, superPower: 2.45 },
          { y: 1.345 - chestY, rx: 0.122, rz: 0.084, z: 0.001, superPower: 2.3 },
          { y: 1.365 - chestY, rx: 0.075, rz: 0.072, z: 0.002 },
        ]
      : [
          { y: 0.935 - chestY, rx: 0.144, rz: 0.102, z: -0.002, superPower: 2.4 },
          { y: 1.04 - chestY, rx: 0.120, rz: 0.090, z: 0.001, superPower: 2.45 },
          { y: 1.14 - chestY, rx: 0.136, rz: 0.104, z: 0.005, superPower: 2.5 },
          { y: 1.205 - chestY, rx: 0.144, rz: 0.114, z: 0.008, superPower: 2.5 },
          { y: 1.295 - chestY, rx: 0.144, rz: 0.094, z: 0.002, superPower: 2.45 },
          { y: 1.342 - chestY, rx: 0.104, rz: 0.075, z: 0.001, superPower: 2.3 },
          { y: 1.362 - chestY, rx: 0.066, rz: 0.064, z: 0.002 },
        ],
    32
  );
  group.add(tagMesh(new THREE.Mesh(jacketGeo, mat), 'TopJacket_Body', 'chest', 'top'));

  const collarR = isMale ? 0.074 : 0.064;
  const collarGeo = buildLoftedGeometry(
    [
      { y: 1.340 - chestY, rx: collarR, rz: collarR, z: 0.002, superPower: 2.2 },
      { y: 1.375 - chestY, rx: collarR - 0.001, rz: collarR - 0.001, z: 0.002, superPower: 2.2 },
      { y: 1.406 - chestY, rx: collarR - 0.003, rz: collarR - 0.003, z: 0.002, superPower: 2.2 },
    ],
    28
  );
  group.add(tagMesh(new THREE.Mesh(collarGeo, mat), 'TopJacket_StandCollar', 'chest', 'top'));

  const placketGeo = new THREE.BoxGeometry(0.022, 0.42, 0.02);
  placketGeo.translate(0, 1.155 - chestY, isMale ? 0.118 : 0.110);
  group.add(tagMesh(new THREE.Mesh(placketGeo, mat), 'TopJacket_Placket', 'chest', 'top'));

  const hemGeo = new THREE.TorusGeometry(isMale ? 0.128 : 0.134, 0.015, 10, 30);
  hemGeo.rotateX(Math.PI / 2);
  hemGeo.scale(1.06, 1.0, 0.82);
  hemGeo.translate(0, 0.942 - chestY, 0.0);
  group.add(tagMesh(new THREE.Mesh(hemGeo, mat), 'TopJacket_HemBand', 'chest', 'top'));

  const upperR = isMale ? 0.064 : 0.054;
  const midR = isMale ? 0.055 : 0.046;
  const cuffR = isMale ? 0.041 : 0.036;

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const shoulderLocal = (side === 'L' ? joints.Shoulder_L : joints.Shoulder_R)
      .clone()
      .sub(joints.Chest);
    const elbowLocal = (side === 'L' ? joints.Elbow_L : joints.Elbow_R)
      .clone()
      .sub(joints.Chest);
    const wristLocal = (side === 'L' ? joints.Wrist_L : joints.Wrist_R)
      .clone()
      .sub(joints.Chest);

    const sleeveZone: TouchZoneId = side === 'L' ? 'shoulder_l' : 'shoulder_r';

    const upperSleeveGeo = buildAlignedLimbGeometry(
      shoulderLocal.clone().add(new THREE.Vector3(sign * -0.012, 0.012, 0)),
      elbowLocal,
      [
        { t: 0.0, rx: upperR, rz: upperR - 0.001, superPower: 2.4 },
        { t: 0.35, rx: upperR - 0.004, rz: upperR - 0.005, superPower: 2.3 },
        { t: 0.8, rx: midR + 0.003, rz: midR + 0.002 },
        { t: 1.0, rx: midR, rz: midR - 0.001 },
      ],
      22
    );
    group.add(
      tagMesh(new THREE.Mesh(upperSleeveGeo, mat), `TopJacket_UpperSleeve_${side}`, sleeveZone, 'top')
    );

    const cuffEnd = elbowLocal.clone().lerp(wristLocal, 0.45);
    const lowerSleeveGeo = buildAlignedLimbGeometry(
      elbowLocal.clone().add(new THREE.Vector3(0, 0.01, 0)),
      cuffEnd,
      [
        { t: 0.0, rx: midR, rz: midR - 0.001 },
        { t: 0.65, rx: midR - 0.004, rz: midR - 0.005 },
        { t: 0.85, rx: cuffR, rz: cuffR - 0.001 },
        { t: 1.0, rx: cuffR - 0.001, rz: cuffR - 0.002 },
      ],
      20
    );
    group.add(
      tagMesh(
        new THREE.Mesh(lowerSleeveGeo, mat),
        `TopJacket_LowerSleeve_${side}`,
        side === 'L' ? 'forearm_l' : 'forearm_r',
        'top'
      )
    );
  }

  return group;
}

export function buildHairAccessory(id: HairAccessoryId): THREE.Group | null {
  switch (id) {
    case 'hair_bob':
      return buildHairBobGroup();
    case 'hair_spikes':
      return buildHairSpikesGroup();
    case 'none':
    default:
      return null;
  }
}

export function buildTopAccessory(
  id: TopAccessoryId,
  bodyType: BodyType = 'male'
): THREE.Group | null {
  switch (id) {
    case 'top_tee':
      return buildTopTeeGroup(bodyType);
    case 'top_jacket':
      return buildTopJacketGroup(bodyType);
    case 'none':
    default:
      return null;
  }
}

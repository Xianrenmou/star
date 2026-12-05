import * as THREE from 'three';
import { ArmSide } from '../actions/characterActionParser';
import {
  ArmRigAdapter,
  ArmSideCapability,
} from '../interaction/handActionCoordinator';
import {
  ArmMetricsSpec,
  BodyCollisionSpec,
  ModelProfileConfig,
  PlaceholderSkinProfileConfig,
} from '../models/modelRegistry';

export type { ArmSide } from '../actions/characterActionParser';

export const TOTAL_BONE_SLOTS = 12;

export interface ArmBoneSlotIndices {
  shoulder: number;
  upperArm: number;
  forearm: number;
  hand: number;
}

export interface ArmChainRig {
  side: ArmSide;
  sign: 1 | -1;
  slots: ArmBoneSlotIndices;
  metrics: ArmMetricsSpec;
  claviclePivot: THREE.Vector3;
  shoulderRest: THREE.Vector3;
  elbowRest: THREE.Vector3;
  wristRest: THREE.Vector3;
  handCenterRest: THREE.Vector3;
  handTipDirRest: THREE.Vector3;
  upperLength: number;
  foreLength: number;
  totalLength: number;
  upperRestDir: THREE.Vector3;
  foreRestDir: THREE.Vector3;
  clavicleRestDir: THREE.Vector3;
  shoulderBone: THREE.Bone;
  upperArmBone: THREE.Bone;
  forearmBone: THREE.Bone;
  handBone: THREE.Bone;
  /** Initial bind-pose world quaternions of the controlled nodes (needed for native GLB skeletons) */
  shoulderBindQuatInv: THREE.Quaternion;
  upperBindQuatInv: THREE.Quaternion;
  foreBindQuatInv: THREE.Quaternion;
  handBindQuatInv: THREE.Quaternion;
  currentWristTarget: THREE.Vector3;
}

export interface CharacterArmRig extends ArmRigAdapter {
  profile: ModelProfileConfig;
  characterRoot: THREE.Group;
  rootBone: THREE.Bone;
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
  chains: Partial<Record<ArmSide, ArmChainRig>>;
  /** Maps skeleton/mesh bone indices to uBoneMatrices uniform slot indices (0..TOTAL_BONE_SLOTS-1) */
  boneToUniformSlot: Map<number, number>;
  /** Slot index assigned to Torso/Root (always 0) */
  torsoSlot: number;
  getChain: (side: ArmSide) => ArmChainRig | null;
  getBoneSlotForRole: (role: 'torso' | 'upper_arm_l' | 'upper_arm_r' | 'hand_l' | 'hand_r') => number;
  /** Recomputes bone matrices + uBoneMatrices array */
  syncSkeletonUniforms: (boneMatricesOut: THREE.Matrix4[]) => void;
  /** Binds an equipped garment mesh (e.g. top_tee / top_jacket) to this rig's active arms */
  bindGarmentMesh: (mesh: THREE.Mesh, bindOffsetInCharSpace: THREE.Vector3) => THREE.SkinnedMesh;
  /** Returns rest wrist position in characterRoot local space */
  getRestWristLocal: (side: ArmSide) => THREE.Vector3 | null;
  /** Returns shoulder pivot position in characterRoot local space */
  getShoulderOriginLocal: (side: ArmSide) => THREE.Vector3 | null;
  /** Returns live joint positions in characterRoot local space (for fallback segments / drag anchors) */
  getLiveArmJointsLocal: (side: ArmSide) => {
    shoulder: THREE.Vector3;
    elbow: THREE.Vector3;
    wrist: THREE.Vector3;
    handTip: THREE.Vector3;
  } | null;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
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
  const h = dotBA > 1e-10 ? clamp((pax * bax + pay * bay + paz * baz) / dotBA, 0, 1) : 0;
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  const dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h);
}

function evalPlaceholderTorsoDistance(
  x: number,
  y: number,
  z: number,
  skinCfg: PlaceholderSkinProfileConfig,
  collision: BodyCollisionSpec
): number {
  const ax = Math.abs(x);
  const neck = sdTaperedCapsule(
    x,
    y,
    z,
    0,
    1.462,
    0.005,
    0,
    1.348,
    0.002,
    skinCfg.neckRadiusTop,
    skinCfg.neckRadiusBot
  );

  const uc = skinCfg.upperChest;
  const upperChest = sdEllipsoid(x, y, z, 0, uc.cy, 0.004, uc.rx, uc.ry, uc.rz);
  const chestPec = uc.pec
    ? sdEllipsoid(ax, y, z, uc.pec.cx, uc.pec.cy, uc.pec.cz, uc.pec.rx, uc.pec.ry, uc.pec.rz)
    : Infinity;
  const ub = skinCfg.upperBack;
  const upperBack = sdEllipsoid(
    ub.cx > 0 ? ax : x,
    y,
    z,
    ub.cx,
    ub.cy,
    ub.cz,
    ub.rx,
    ub.ry,
    ub.rz
  );
  const mw = skinCfg.midWaist;
  const midWaist = sdEllipsoid(x, y, z, 0, mw.cy, 0.001, mw.rx, mw.ry, mw.rz);
  const pv = skinCfg.pelvis;
  const pelvis = sdEllipsoid(x, y, z, 0, pv.cy, 0.001, pv.rx, pv.ry, pv.rz);
  const hipSide = pv.hipSide
    ? sdEllipsoid(ax, y, z, pv.hipSide.cx, pv.hipSide.cy, 0.0, pv.hipSide.rx, pv.hipSide.ry, pv.hipSide.rz)
    : Infinity;

  let thighDist = Infinity;
  for (const cap of collision.thighCapsules) {
    thighDist = Math.min(
      thighDist,
      sdTaperedCapsule(
        x,
        y,
        z,
        cap.a.x,
        cap.a.y,
        cap.a.z,
        cap.b.x,
        cap.b.y,
        cap.b.z,
        skinCfg.thighRadiusTop,
        skinCfg.thighRadiusBot
      )
    );
  }

  return Math.min(neck, upperChest, chestPec, upperBack, midWaist, pelvis, hipSide, thighDist);
}

function evalPlaceholderArmDistance(
  px: number,
  py: number,
  pz: number,
  chain: ArmChainRig,
  skinCfg: PlaceholderSkinProfileConfig
): number {
  const sh = chain.shoulderRest;
  const el = chain.elbowRest;
  const wr = chain.wristRest;
  const hc = chain.handCenterRest;
  const sign = chain.sign;
  const r = skinCfg.armRadii;

  const deltoid = sdEllipsoid(
    px,
    py,
    pz,
    sh.x - sign * 0.002,
    sh.y,
    sh.z,
    r.deltoid.rx,
    r.deltoid.ry,
    r.deltoid.rz
  );
  const upperArm = sdTaperedCapsule(
    px,
    py,
    pz,
    sh.x + sign * 0.002,
    sh.y - 0.018,
    sh.z + 0.001,
    el.x,
    el.y,
    el.z,
    r.upperStart,
    r.elbow
  );
  const forearm = sdTaperedCapsule(
    px,
    py,
    pz,
    el.x,
    el.y,
    el.z,
    wr.x,
    wr.y,
    wr.z,
    r.elbow,
    r.wrist
  );
  const hand = sdTaperedCapsule(
    px,
    py,
    pz,
    wr.x,
    wr.y,
    wr.z,
    hc.x - sign * 0.007,
    hc.y - 0.068 * r.handScale,
    hc.z + 0.008,
    0.026 * r.handScale,
    0.014 * r.handScale
  );

  return Math.min(deltoid, upperArm, forearm, hand);
}

/**
 * Evaluates procedural placeholder LBS vertex weights ONLY for supported arm chains,
 * driven entirely by the active model's ModelProfileConfig (never hardcoded body constants).
 */
function computePlaceholderSkinWeights(
  charPos: THREE.Vector3,
  profile: ModelProfileConfig,
  chains: Partial<Record<ArmSide, ArmChainRig>>,
  torsoSlot: number,
  outIndices: [number, number, number, number],
  outWeights: [number, number, number, number],
  meshName = ''
): void {
  const skinCfg = profile.placeholderSkin;
  if (!skinCfg) {
    outIndices[0] = torsoSlot;
    outIndices[1] = 0;
    outIndices[2] = 0;
    outIndices[3] = 0;
    outWeights[0] = 1;
    outWeights[1] = 0;
    outWeights[2] = 0;
    outWeights[3] = 0;
    return;
  }

  const x = charPos.x;
  const y = charPos.y;
  const z = charPos.z;
  const ax = Math.abs(x);

  const side: ArmSide = x >= 0 ? 'left' : 'right';
  const chain = chains[side];

  // If this side lacks an active arm chain (single-hand sample), leave it rigidly attached to Torso!
  if (!chain || ax < skinCfg.midlineStopX || y > skinCfg.headCutoffY || y < skinCfg.pelvisCutoffY) {
    outIndices[0] = torsoSlot;
    outIndices[1] = 0;
    outIndices[2] = 0;
    outIndices[3] = 0;
    outWeights[0] = 1;
    outWeights[1] = 0;
    outWeights[2] = 0;
    outWeights[3] = 0;
    return;
  }

  const gBind = profile.garmentBinding;
  const isStationaryGarment =
    meshName.length > 0 &&
    !meshName.includes('BaseBody') &&
    gBind.stationaryMeshPatterns.some((pat) => meshName.includes(pat));

  if (isStationaryGarment) {
    const armHoleBlend =
      y > gBind.armHoleMinY && ax > gBind.armHoleStartX
        ? smoothstep(gBind.armHoleStartX, gBind.armHoleEndX, ax) * 0.45
        : 0;
    if (armHoleBlend <= 0.001) {
      outIndices[0] = torsoSlot;
      outIndices[1] = 0;
      outIndices[2] = 0;
      outIndices[3] = 0;
      outWeights[0] = 1;
      outWeights[1] = 0;
      outWeights[2] = 0;
      outWeights[3] = 0;
      return;
    }
    outIndices[0] = torsoSlot;
    outIndices[1] = chain.slots.shoulder;
    outIndices[2] = 0;
    outIndices[3] = 0;
    outWeights[0] = 1 - armHoleBlend;
    outWeights[1] = armHoleBlend;
    outWeights[2] = 0;
    outWeights[3] = 0;
    return;
  }

  const sh = chain.shoulderRest;
  const el = chain.elbowRest;
  const wr = chain.wristRest;
  const sign = chain.sign;

  const dTorso = evalPlaceholderTorsoDistance(x, y, z, skinCfg, profile.bodyCollision);
  const dArm = evalPlaceholderArmDistance(x, y, z, chain, skinCfg);

  const armpitClear = y < skinCfg.armpitCutoffY && ax < skinCfg.armpitInnerX;
  let armInfluence: number;
  if (armpitClear && dTorso < dArm) {
    armInfluence = 0;
  } else {
    armInfluence = smoothstep(-0.022, 0.022, dTorso - dArm);
  }

  const isSleeve = gBind.sleeveMeshPatterns.some((pat) => meshName.includes(pat));
  if (isSleeve) {
    armInfluence = Math.max(armInfluence, smoothstep(Math.abs(sh.x) * 0.72, Math.abs(sh.x) * 0.94, ax));
  }

  const clavicleFactor =
    y > skinCfg.armpitCutoffY && ax < skinCfg.clavicleShelfOuterX
      ? smoothstep(0.058, Math.abs(sh.x) - 0.01, ax) * smoothstep(1.245, 1.31, y) * 0.65
      : 0;

  if (armInfluence <= 0.002 && clavicleFactor <= 0.002) {
    outIndices[0] = torsoSlot;
    outIndices[1] = 0;
    outIndices[2] = 0;
    outIndices[3] = 0;
    outWeights[0] = 1;
    outWeights[1] = 0;
    outWeights[2] = 0;
    outWeights[3] = 0;
    return;
  }

  const upperAxis = chain.upperRestDir;
  const foreAxis = chain.foreRestDir;

  const pRelSh = new THREE.Vector3(x - sh.x, y - sh.y, z - sh.z);
  const sUpper = pRelSh.dot(upperAxis);
  const pRelEl = new THREE.Vector3(x - el.x, y - el.y, z - el.z);
  const sFore = pRelEl.dot(foreAxis);

  const elbowT = smoothstep(-0.038, 0.038, sUpper - chain.upperLength);
  const wristT = smoothstep(-0.024, 0.024, sFore - chain.foreLength);

  const medialDist = sign * (x - sh.x);
  const deltoidUpperBlend =
    smoothstep(-0.034, 0.018, medialDist) * smoothstep(-0.025, 0.025, sUpper + 0.015);
  const wUpperBase = (1 - elbowT) * deltoidUpperBlend;
  const wShoulderFromArm = (1 - elbowT) * (1 - deltoidUpperBlend);
  const wFore = elbowT * (1 - wristT);
  const wHand = elbowT * wristT;

  const torsoW = clamp((1 - armInfluence) * (1 - clavicleFactor), 0, 1);
  const clavicleW = clamp((1 - armInfluence) * clavicleFactor + armInfluence * wShoulderFromArm, 0, 1);
  const upperW = armInfluence * wUpperBase;
  const foreW = armInfluence * wFore;
  const handW = armInfluence * wHand;

  const candidates: Array<[number, number]> = [
    [torsoSlot, torsoW],
    [chain.slots.shoulder, clavicleW],
    [chain.slots.upperArm, upperW],
    [chain.slots.forearm, foreW],
    [chain.slots.hand, handW],
  ];
  candidates.sort((a, b) => b[1] - a[1]);

  let sum = 0;
  for (let i = 0; i < 4; i++) {
    outIndices[i] = candidates[i][0];
    outWeights[i] = candidates[i][1];
    sum += candidates[i][1];
  }

  if (sum <= 1e-6) {
    outIndices[0] = torsoSlot;
    outWeights[0] = 1;
    outWeights[1] = 0;
    outWeights[2] = 0;
    outWeights[3] = 0;
  } else {
    const inv = 1 / sum;
    for (let i = 0; i < 4; i++) {
      outWeights[i] *= inv;
    }
  }
}

function attachSkinAttributesAndUpgradeMesh(
  mesh: THREE.Mesh,
  profile: ModelProfileConfig,
  chains: Partial<Record<ArmSide, ArmChainRig>>,
  skeleton: THREE.Skeleton,
  torsoSlot: number,
  bindOffsetInCharSpace = new THREE.Vector3(0, 0, 0)
): THREE.SkinnedMesh {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const count = posAttr.count;

  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  const tmpCharPos = new THREE.Vector3();
  const idxTuple: [number, number, number, number] = [0, 0, 0, 0];
  const wgtTuple: [number, number, number, number] = [1, 0, 0, 0];

  for (let i = 0; i < count; i++) {
    tmpCharPos.fromBufferAttribute(posAttr, i).add(bindOffsetInCharSpace);
    computePlaceholderSkinWeights(
      tmpCharPos,
      profile,
      chains,
      torsoSlot,
      idxTuple,
      wgtTuple,
      mesh.name
    );
    const base = i * 4;
    skinIndices[base] = idxTuple[0];
    skinIndices[base + 1] = idxTuple[1];
    skinIndices[base + 2] = idxTuple[2];
    skinIndices[base + 3] = idxTuple[3];
    skinWeights[base] = wgtTuple[0];
    skinWeights[base + 1] = wgtTuple[1];
    skinWeights[base + 2] = wgtTuple[2];
    skinWeights[base + 3] = wgtTuple[3];
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(-bindOffsetInCharSpace.x, 0.9 - bindOffsetInCharSpace.y, -bindOffsetInCharSpace.z),
    1.35
  );

  let skinned: THREE.SkinnedMesh;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    skinned = mesh as THREE.SkinnedMesh;
  } else {
    skinned = new THREE.SkinnedMesh(geo, mesh.material);
    skinned.name = mesh.name;
    skinned.position.copy(mesh.position);
    skinned.quaternion.copy(mesh.quaternion);
    skinned.scale.copy(mesh.scale);
    skinned.userData = { ...mesh.userData };
    skinned.castShadow = mesh.castShadow;
    skinned.receiveShadow = mesh.receiveShadow;

    const parent = mesh.parent;
    if (parent) {
      const idx = parent.children.indexOf(mesh);
      parent.remove(mesh);
      parent.add(skinned);
      if (idx >= 0 && idx < parent.children.length - 1) {
        parent.children.splice(idx, 0, parent.children.pop()!);
      }
    }
  }

  skinned.frustumCulled = false;
  skinned.bindMode = THREE.AttachedBindMode;
  const bindMatrix = new THREE.Matrix4().makeTranslation(
    bindOffsetInCharSpace.x,
    bindOffsetInCharSpace.y,
    bindOffsetInCharSpace.z
  );
  skinned.bind(skeleton, bindMatrix);
  return skinned;
}

/**
 * Clamps desired wrist position against the model profile's configured collision envelope
 * and spherical arm reach limit.
 */
function clampWristTargetAgainstCollision(
  target: THREE.Vector3,
  shoulderPivot: THREE.Vector3,
  maxReach: number,
  minReach: number,
  collision: BodyCollisionSpec,
  side: ArmSide
): THREE.Vector3 {
  const sign = side === 'left' ? 1 : -1;
  const out = target.clone();
  const diff = new THREE.Vector3();
  const seg = new THREE.Vector3();
  const closest = new THREE.Vector3();

  for (let iter = 0; iter < 4; iter++) {
    for (const el of collision.ellipsoids) {
      const dx = (out.x - el.cx) / el.rx;
      const dy = (out.y - el.cy) / el.ry;
      const dz = (out.z - el.cz) / el.rz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < 1.0) {
        if (dSq < 1e-6) {
          out.x += sign * el.rx;
          out.z += el.rz * 0.5;
        } else {
          const invD = 1.0 / Math.sqrt(dSq);
          out.x = el.cx + dx * invD * el.rx;
          out.y = el.cy + dy * invD * el.ry;
          out.z = el.cz + dz * invD * el.rz;
        }
      }
    }

    for (const cap of collision.thighCapsules) {
      seg.subVectors(cap.b, cap.a);
      const segLenSq = Math.max(1e-8, seg.lengthSq());
      const t = clamp(diff.subVectors(out, cap.a).dot(seg) / segLenSq, 0, 1);
      closest.copy(cap.a).addScaledVector(seg, t);
      diff.subVectors(out, closest);
      const dist = diff.length();
      if (dist < cap.minRadius) {
        if (dist < 1e-5) out.x += sign * cap.minRadius;
        else out.copy(closest).addScaledVector(diff.divideScalar(dist), cap.minRadius);
      }
    }

    if (out.z < -0.10 && out.x * sign < shoulderPivot.x * sign * collision.backCrossGuardRatio) {
      out.x = sign * Math.max(Math.abs(out.x), Math.abs(shoulderPivot.x) * collision.backCrossGuardRatio);
    }

    if (out.y < collision.minHeightY) {
      out.y = collision.minHeightY;
    }

    diff.subVectors(out, shoulderPivot);
    const len = diff.length();
    if (len < 1e-5) {
      out.copy(shoulderPivot).add(new THREE.Vector3(sign * 0.06, -minReach, 0.04));
    } else if (len > maxReach) {
      out.copy(shoulderPivot).addScaledVector(diff, maxReach / len);
    } else if (len < minReach) {
      out.copy(shoulderPivot).addScaledVector(diff, minReach / len);
    }
  }

  return out;
}

function getWorldPosInCharRoot(
  obj: THREE.Object3D,
  invCharRootMatrix: THREE.Matrix4
): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld).applyMatrix4(invCharRootMatrix);
}

/**
 * Inspects a loaded GLB scene strictly against `profile.boneMap` & `profile.armSpecs`,
 * activating both hands when available or degrading cleanly to a single-hand sample
 * when one side lacks usable bones.
 */
export function buildArmRigFromProfile(
  characterRoot: THREE.Group,
  profile: ModelProfileConfig
): CharacterArmRig {
  const savedRotY = characterRoot.rotation.y;
  characterRoot.rotation.y = 0;
  characterRoot.updateMatrixWorld(true);
  const invRootMat = new THREE.Matrix4().copy(characterRoot.matrixWorld).invert();

  // Check if model already contains native SkinnedMesh(es) when configured for glb_native
  const nativeSkinnedMeshes: THREE.SkinnedMesh[] = [];
  characterRoot.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      nativeSkinnedMeshes.push(obj as THREE.SkinnedMesh);
    }
  });

  const supportedHands: ArmSide[] = [];
  const unavailableHands: Array<{ side: ArmSide; reason: string }> = [];
  const chains: Partial<Record<ArmSide, ArmChainRig>> = {};

  const torsoSlot = 0;
  let nextSlot = 1;
  const bones: THREE.Bone[] = [];
  const boneToUniformSlot = new Map<number, number>();

  let rootBone: THREE.Bone;
  let skeleton: THREE.Skeleton;

  if (profile.skinningStrategy === 'glb_native' && nativeSkinnedMeshes.length > 0) {
    // ── Native Rigged GLB Mode: drive existing GLB skeleton bones directly via profile.boneMap ──
    const primarySkinned = nativeSkinnedMeshes[0];
    skeleton = primarySkinned.skeleton;
    const skelBones = skeleton.bones;
    const boneByName = new Map<string, { bone: THREE.Bone; index: number }>();
    skelBones.forEach((b, idx) => {
      if (b.name) boneByName.set(b.name, { bone: b, index: idx });
    });

    rootBone =
      boneByName.get(profile.boneMap.root)?.bone ??
      (skelBones[0] || new THREE.Bone());

    // Default all native skeleton bones to torso slot 0 unless explicitly bound to an arm chain
    for (let i = 0; i < skelBones.length; i++) {
      boneToUniformSlot.set(i, torsoSlot);
    }
    bones.push(...skelBones);

    for (const side of ['left', 'right'] as const) {
      const sign: 1 | -1 = side === 'left' ? 1 : -1;
      const bMap = profile.boneMap.arms[side];
      const metrics = profile.armSpecs[side];
      if (!bMap || !metrics) {
        unavailableHands.push({ side, reason: 'disabled_in_profile' });
        continue;
      }

      const upEntry = boneByName.get(bMap.upperArm);
      const foEntry = boneByName.get(bMap.forearm);
      const haEntry = boneByName.get(bMap.hand);
      if (!upEntry || !foEntry || !haEntry) {
        unavailableHands.push({ side, reason: 'missing_usable_bones_in_glb' });
        continue;
      }

      const shEntry = bMap.shoulder ? boneByName.get(bMap.shoulder) : undefined;
      const shSlot = shEntry ? nextSlot++ : torsoSlot;
      const upSlot = nextSlot++;
      const foSlot = nextSlot++;
      const haSlot = nextSlot++;

      if (shEntry) boneToUniformSlot.set(shEntry.index, shSlot);
      boneToUniformSlot.set(upEntry.index, upSlot);
      boneToUniformSlot.set(foEntry.index, foSlot);
      boneToUniformSlot.set(haEntry.index, haSlot);

      const shoulderPos = getWorldPosInCharRoot(upEntry.bone, invRootMat);
      const elbowPos = getWorldPosInCharRoot(foEntry.bone, invRootMat);
      const wristPos = getWorldPosInCharRoot(haEntry.bone, invRootMat);
      const clavPos = shEntry
        ? getWorldPosInCharRoot(shEntry.bone, invRootMat)
        : shoulderPos.clone().add(new THREE.Vector3(-sign * 0.08, 0.02, 0));

      const upperVec = elbowPos.clone().sub(shoulderPos);
      const foreVec = wristPos.clone().sub(elbowPos);
      const upperLen = metrics.upperArmLength ?? upperVec.length();
      const foreLen = metrics.forearmLength ?? foreVec.length();
      const totalLen = metrics.totalArmLength ?? upperLen + foreLen;
      const tipDir = (bMap.handTipOffsetLocal ?? new THREE.Vector3(0, -1, 0.08)).clone().normalize();

      const chain: ArmChainRig = {
        side,
        sign,
        slots: {
          shoulder: shSlot,
          upperArm: upSlot,
          forearm: foSlot,
          hand: haSlot,
        },
        metrics,
        claviclePivot: clavPos,
        shoulderRest: shoulderPos,
        elbowRest: elbowPos,
        wristRest: wristPos,
        handCenterRest: wristPos.clone().addScaledVector(tipDir, 0.068),
        handTipDirRest: tipDir,
        upperLength: upperLen,
        foreLength: foreLen,
        totalLength: totalLen,
        upperRestDir: upperVec.clone().normalize(),
        foreRestDir: foreVec.clone().normalize(),
        clavicleRestDir: shoulderPos.clone().sub(clavPos).normalize(),
        shoulderBone: shEntry?.bone ?? upEntry.bone,
        upperArmBone: upEntry.bone,
        forearmBone: foEntry.bone,
        handBone: haEntry.bone,
        shoulderBindQuatInv: new THREE.Quaternion(),
        upperBindQuatInv: new THREE.Quaternion(),
        foreBindQuatInv: new THREE.Quaternion(),
        handBindQuatInv: new THREE.Quaternion(),
        currentWristTarget: wristPos.clone(),
      };
      chains[side] = chain;
      supportedHands.push(side);
    }
  } else {
    // ── Placeholder SDF / Non-Skinned GLB Adapter Mode ──
    // Resolves bone nodes strictly via profile.boneMap to confirm which sides exist in the GLB
    rootBone = new THREE.Bone();
    rootBone.name = `${profile.boneMap.root}_Skel`;
    rootBone.position.set(0, 0, 0);
    bones[torsoSlot] = rootBone;
    boneToUniformSlot.set(torsoSlot, torsoSlot);

    for (const side of ['left', 'right'] as const) {
      const sign: 1 | -1 = side === 'left' ? 1 : -1;
      const bMap = profile.boneMap.arms[side];
      const metrics = profile.armSpecs[side];

      if (!bMap || !metrics) {
        unavailableHands.push({ side, reason: 'disabled_in_profile' });
        continue;
      }

      // Inspect loaded GLB scene graph using configured bone names (missing bones => skip this side cleanly)
      const glbUpper = characterRoot.getObjectByName(bMap.upperArm);
      const glbFore = characterRoot.getObjectByName(bMap.forearm);
      const glbHand = characterRoot.getObjectByName(bMap.hand);
      if (!glbUpper || !glbFore || !glbHand) {
        unavailableHands.push({ side, reason: 'missing_usable_bones_in_glb' });
        continue;
      }

      const glbShoulder = bMap.shoulder ? characterRoot.getObjectByName(bMap.shoulder) : null;
      const shoulderRest = (metrics.shoulderRest ?? getWorldPosInCharRoot(glbUpper, invRootMat)).clone();
      const elbowRest = (metrics.elbowRest ?? getWorldPosInCharRoot(glbFore, invRootMat)).clone();
      const wristRest = (metrics.wristRest ?? getWorldPosInCharRoot(glbHand, invRootMat)).clone();
      const claviclePivot = (
        metrics.claviclePivot ??
        (glbShoulder
          ? getWorldPosInCharRoot(glbShoulder, invRootMat)
          : new THREE.Vector3(sign * 0.045, shoulderRest.y + 0.026, shoulderRest.z))
      ).clone();
      const handCenterRest = (
        metrics.handCenterRest ??
        wristRest.clone().add(new THREE.Vector3(sign * 0.002, -0.072, 0.007))
      ).clone();

      const shoulderBone = new THREE.Bone();
      shoulderBone.name = bMap.shoulder ?? `${bMap.upperArm}_Clav`;
      shoulderBone.position.copy(claviclePivot);
      rootBone.add(shoulderBone);

      const upperArmBone = new THREE.Bone();
      upperArmBone.name = bMap.upperArm;
      upperArmBone.position.copy(shoulderRest).sub(claviclePivot);
      shoulderBone.add(upperArmBone);

      const forearmBone = new THREE.Bone();
      forearmBone.name = bMap.forearm;
      forearmBone.position.copy(elbowRest).sub(shoulderRest);
      upperArmBone.add(forearmBone);

      const handBone = new THREE.Bone();
      handBone.name = bMap.hand;
      handBone.position.copy(wristRest).sub(elbowRest);
      forearmBone.add(handBone);

      const shSlot = nextSlot++;
      const upSlot = nextSlot++;
      const foSlot = nextSlot++;
      const haSlot = nextSlot++;

      bones[shSlot] = shoulderBone;
      bones[upSlot] = upperArmBone;
      bones[foSlot] = forearmBone;
      bones[haSlot] = handBone;

      boneToUniformSlot.set(shSlot, shSlot);
      boneToUniformSlot.set(upSlot, upSlot);
      boneToUniformSlot.set(foSlot, foSlot);
      boneToUniformSlot.set(haSlot, haSlot);

      const upperVec = elbowRest.clone().sub(shoulderRest);
      const foreVec = wristRest.clone().sub(elbowRest);
      const clavVec = shoulderRest.clone().sub(claviclePivot);
      const upperLen = metrics.upperArmLength ?? upperVec.length();
      const foreLen = metrics.forearmLength ?? foreVec.length();
      const totalLen = metrics.totalArmLength ?? upperLen + foreLen;
      const tipDir = (
        bMap.handTipOffsetLocal ?? new THREE.Vector3(0, -1, 0.08)
      )
        .clone()
        .normalize();

      const chain: ArmChainRig = {
        side,
        sign,
        slots: {
          shoulder: shSlot,
          upperArm: upSlot,
          forearm: foSlot,
          hand: haSlot,
        },
        metrics,
        claviclePivot,
        shoulderRest,
        elbowRest,
        wristRest,
        handCenterRest,
        handTipDirRest: tipDir,
        upperLength: upperLen,
        foreLength: foreLen,
        totalLength: totalLen,
        upperRestDir: upperVec.clone().normalize(),
        foreRestDir: foreVec.clone().normalize(),
        clavicleRestDir: clavVec.lengthSq() > 1e-8 ? clavVec.clone().normalize() : new THREE.Vector3(sign, 0, 0),
        shoulderBone,
        upperArmBone,
        forearmBone,
        handBone,
        shoulderBindQuatInv: new THREE.Quaternion(),
        upperBindQuatInv: new THREE.Quaternion(),
        foreBindQuatInv: new THREE.Quaternion(),
        handBindQuatInv: new THREE.Quaternion(),
        currentWristTarget: wristRest.clone(),
      };
      chains[side] = chain;
      supportedHands.push(side);
    }

    characterRoot.add(rootBone);
    characterRoot.updateMatrixWorld(true);

    skeleton = new THREE.Skeleton(bones);
    skeleton.calculateInverses();

    // Bind unskinned meshes inside characterRoot cleanly onto active arm chains
    const baseMeshes: THREE.Mesh[] = [];
    characterRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.name !== 'DotMatrixOverlay') {
        baseMeshes.push(obj as THREE.Mesh);
      }
    });
    for (const m of baseMeshes) {
      attachSkinAttributesAndUpgradeMesh(m, profile, chains, skeleton, torsoSlot);
    }
  }

  characterRoot.rotation.y = savedRotY;
  characterRoot.updateMatrixWorld(true);

  const tmpRootInv = new THREE.Matrix4();
  const tmpWorldBone = new THREE.Matrix4();

  const syncSkeletonUniforms = (boneMatricesOut: THREE.Matrix4[]) => {
    characterRoot.updateMatrixWorld(true);
    skeleton.update();
    tmpRootInv.copy(characterRoot.matrixWorld).invert();
    for (let i = 0; i < boneMatricesOut.length; i++) {
      boneMatricesOut[i].identity();
    }
    boneToUniformSlot.forEach((uniformSlot, skelIdx) => {
      const bone = skeleton.bones[skelIdx];
      const inv = skeleton.boneInverses[skelIdx];
      if (bone && inv && uniformSlot >= 0 && uniformSlot < boneMatricesOut.length) {
        tmpWorldBone.multiplyMatrices(bone.matrixWorld, inv);
        boneMatricesOut[uniformSlot].multiplyMatrices(tmpRootInv, tmpWorldBone);
      }
    });
  };

  // Scratch vectors reused across IK calls
  const _relTarget = new THREE.Vector3();
  const _newShoulder = new THREE.Vector3();
  const _clavDir = new THREE.Vector3();
  const _qClav = new THREE.Quaternion();
  const _dir = new THREE.Vector3();
  const _pole = new THREE.Vector3();
  const _ortho = new THREE.Vector3();
  const _elbowPos = new THREE.Vector3();
  const _upperDir = new THREE.Vector3();
  const _foreDir = new THREE.Vector3();
  const _qUpperWorld = new THREE.Quaternion();
  const _qForeWorld = new THREE.Quaternion();
  const _qParentInv = new THREE.Quaternion();
  const _handTwist = new THREE.Quaternion();
  const _hingeAxis = new THREE.Vector3();
  const _restHinge = new THREE.Vector3();
  const _hingeAlign = new THREE.Quaternion();

  const solveArmToTarget = (
    side: ArmSide,
    desiredWristCharLocal: THREE.Vector3
  ): THREE.Vector3 | null => {
    const chain = chains[side];
    if (!chain) return null;

    const sign = chain.sign;
    const hasClavicle = chain.shoulderBone !== chain.upperArmBone;

    _relTarget.subVectors(desiredWristCharLocal, chain.shoulderRest);
    const upFollow = clamp((_relTarget.y + 0.08) * 0.065, -0.005, 0.022);
    const fwdFollow = clamp(_relTarget.z * 0.055, -0.006, 0.020);
    const crossInFollow = clamp(-sign * _relTarget.x * 0.04, 0, 0.012);

    if (hasClavicle) {
      _newShoulder
        .copy(chain.shoulderRest)
        .add(new THREE.Vector3(-sign * crossInFollow, upFollow, fwdFollow));
      _clavDir.subVectors(_newShoulder, chain.claviclePivot).normalize();
      _qClav.setFromUnitVectors(chain.clavicleRestDir, _clavDir);
      chain.shoulderBone.quaternion.copy(_qClav);
    } else {
      _qClav.identity();
    }

    const liveShoulder = hasClavicle
      ? chain.claviclePivot.clone().add(chain.upperArmBone.position.clone().applyQuaternion(_qClav))
      : chain.shoulderRest.clone();

    const clampedWrist = clampWristTargetAgainstCollision(
      desiredWristCharLocal,
      liveShoulder,
      chain.totalLength * chain.metrics.maxReachRatio,
      chain.metrics.minReach,
      profile.bodyCollision,
      side
    );
    chain.currentWristTarget.copy(clampedWrist);

    _dir.subVectors(clampedWrist, liveShoulder);
    let d = _dir.length();
    if (d < 1e-5) {
      _dir.copy(chain.upperRestDir);
      d = chain.metrics.minReach;
    } else {
      _dir.divideScalar(d);
    }

    const L1 = chain.upperLength;
    const L2 = chain.foreLength;
    const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

    const overheadBlend = smoothstep(0.05, 0.35, _dir.y);
    const poleBase = chain.metrics.elbowPoleBase;
    _pole
      .set(
        sign * (Math.abs(poleBase.x) + overheadBlend * 0.15),
        poleBase.y - overheadBlend * 0.15,
        poleBase.z + overheadBlend * 0.25
      )
      .normalize();

    _ortho.copy(_pole).addScaledVector(_dir, -_pole.dot(_dir));
    if (_ortho.lengthSq() < 1e-5) {
      _pole.set(sign * 0.55, 0.0, -0.84).normalize();
      _ortho.copy(_pole).addScaledVector(_dir, -_pole.dot(_dir));
    }
    _ortho.normalize();

    _elbowPos
      .copy(liveShoulder)
      .addScaledVector(_dir, L1 * cosAlpha)
      .addScaledVector(_ortho, L1 * sinAlpha);

    const minElbowX = chain.metrics.elbowClearanceX;
    if (
      _elbowPos.y < chain.shoulderRest.y - 0.05 &&
      Math.abs(_elbowPos.x) < minElbowX &&
      _elbowPos.z < 0.08 &&
      _elbowPos.z > -0.09
    ) {
      _elbowPos.x = sign * minElbowX;
      _upperDir.subVectors(_elbowPos, liveShoulder).normalize();
      _elbowPos.copy(liveShoulder).addScaledVector(_upperDir, L1);
    }

    _upperDir.subVectors(_elbowPos, liveShoulder).normalize();
    _foreDir.subVectors(clampedWrist, _elbowPos).normalize();

    _qUpperWorld.setFromUnitVectors(chain.upperRestDir, _upperDir);

    _hingeAxis.crossVectors(_upperDir, _foreDir);
    if (_hingeAxis.lengthSq() > 1e-4 && sinAlpha > 0.08) {
      _hingeAxis.normalize();
      _restHinge.crossVectors(chain.upperRestDir, chain.foreRestDir);
      if (_restHinge.lengthSq() < 1e-5) {
        _restHinge.set(-sign, 0, 0);
      } else {
        _restHinge.normalize();
      }
      const rotatedRestHinge = _restHinge.clone().applyQuaternion(_qUpperWorld);
      const projHinge = rotatedRestHinge.addScaledVector(_upperDir, -rotatedRestHinge.dot(_upperDir));
      const projTarget = _hingeAxis.clone().addScaledVector(_upperDir, -_hingeAxis.dot(_upperDir));
      if (projHinge.lengthSq() > 1e-4 && projTarget.lengthSq() > 1e-4) {
        projHinge.normalize();
        projTarget.normalize();
        _hingeAlign.setFromUnitVectors(projHinge, projTarget);
        const alignedUpper = _hingeAlign.multiply(_qUpperWorld);
        const twistBlend = smoothstep(0.08, 0.30, sinAlpha);
        _qUpperWorld.slerp(alignedUpper, twistBlend);
      }
    }

    _qParentInv.copy(_qClav).invert();
    chain.upperArmBone.quaternion.copy(_qParentInv).multiply(_qUpperWorld);

    const foreStartAfterUpper = chain.foreRestDir.clone().applyQuaternion(_qUpperWorld);
    _qForeWorld.setFromUnitVectors(foreStartAfterUpper, _foreDir).multiply(_qUpperWorld);
    _qParentInv.copy(_qUpperWorld).invert();
    chain.forearmBone.quaternion.copy(_qParentInv).multiply(_qForeWorld);

    const liftRatio = clamp((clampedWrist.y - chain.wristRest.y) / 0.45, 0, 1);
    _handTwist.setFromAxisAngle(new THREE.Vector3(sign, 0, 0), -0.06 * liftRatio);
    chain.handBone.quaternion.copy(_handTwist);

    return clampedWrist;
  };

  const hasCapability = (side: ArmSide): boolean => Boolean(chains[side]);

  const getCapability = (side: ArmSide): ArmSideCapability | null => {
    const chain = chains[side];
    if (!chain) return null;
    return {
      side,
      armLength: chain.totalLength,
      shoulderOriginLocal: chain.shoulderRest.clone(),
      restWristLocal: chain.wristRest.clone(),
    };
  };

  const getLiveWristLocal = (side: ArmSide): THREE.Vector3 | null => {
    const chain = chains[side];
    if (!chain) return null;
    characterRoot.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(characterRoot.matrixWorld).invert();
    return new THREE.Vector3().setFromMatrixPosition(chain.handBone.matrixWorld).applyMatrix4(inv);
  };

  const getLiveArmJointsLocal = (side: ArmSide) => {
    const chain = chains[side];
    if (!chain) return null;
    characterRoot.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(characterRoot.matrixWorld).invert();
    const toRoot = (obj: THREE.Object3D) =>
      new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld).applyMatrix4(invRoot);

    const shoulder = toRoot(chain.upperArmBone);
    const elbow = toRoot(chain.forearmBone);
    const wrist = toRoot(chain.handBone);

    const worldHandQ = new THREE.Quaternion();
    chain.handBone.getWorldQuaternion(worldHandQ);
    const rootQ = new THREE.Quaternion();
    characterRoot.getWorldQuaternion(rootQ);
    const localHandQ = rootQ.invert().multiply(worldHandQ);
    const handTip = wrist
      .clone()
      .addScaledVector(chain.handTipDirRest.clone().applyQuaternion(localHandQ), chain.metrics.handTipLength);

    return { shoulder, elbow, wrist, handTip };
  };

  const getBoneSlotForRole = (
    role: 'torso' | 'upper_arm_l' | 'upper_arm_r' | 'hand_l' | 'hand_r'
  ): number => {
    if (role === 'upper_arm_l') return chains.left?.slots.upperArm ?? torsoSlot;
    if (role === 'upper_arm_r') return chains.right?.slots.upperArm ?? torsoSlot;
    if (role === 'hand_l') return chains.left?.slots.hand ?? torsoSlot;
    if (role === 'hand_r') return chains.right?.slots.hand ?? torsoSlot;
    return torsoSlot;
  };

  const bindGarmentMesh = (
    mesh: THREE.Mesh,
    bindOffsetInCharSpace: THREE.Vector3
  ): THREE.SkinnedMesh => {
    return attachSkinAttributesAndUpgradeMesh(
      mesh,
      profile,
      chains,
      skeleton,
      torsoSlot,
      bindOffsetInCharSpace
    );
  };

  return {
    modelId: profile.modelId,
    profile,
    characterRoot,
    rootBone,
    bones,
    skeleton,
    chains,
    boneToUniformSlot,
    torsoSlot,
    supportedHands,
    unavailableHands,
    hasCapability,
    getCapability,
    getLiveWristLocal,
    solveArmToTarget,
    syncSkeletonUniforms,
    bindGarmentMesh,
    getChain: (side) => chains[side] ?? null,
    getBoneSlotForRole,
    getRestWristLocal: (side) => chains[side]?.wristRest.clone() ?? null,
    getShoulderOriginLocal: (side) => chains[side]?.shoulderRest.clone() ?? null,
    getLiveArmJointsLocal,
  };
}

/**
 * Evaluates the blended inverse skin matrix at the specific triangle hit by Raycaster
 * so any hit point & normal on a moved arm/hand transforms cleanly back into bind-pose space.
 * Supports arbitrary SkinnedMesh vertex ordering and optional skeleton->uniform slot remapping.
 */
export function transformHitToBindPose(
  hit: THREE.Intersection,
  characterRoot: THREE.Group,
  boneMatrices: THREE.Matrix4[],
  localPointOut: THREE.Vector3,
  localNormalOut: THREE.Vector3,
  viewDirLocalOut: THREE.Vector3,
  boneToUniformSlot?: Map<number, number>
): boolean {
  const mesh = hit.object as THREE.SkinnedMesh;
  const face = hit.face;
  if (!mesh || !mesh.isSkinnedMesh || !face) return false;

  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const skinIdxAttr = geo.attributes.skinIndex;
  const skinWgtAttr = geo.attributes.skinWeight;
  if (!posAttr || !skinIdxAttr || !skinWgtAttr) return false;

  const vA = new THREE.Vector3().fromBufferAttribute(posAttr, face.a);
  const vB = new THREE.Vector3().fromBufferAttribute(posAttr, face.b);
  const vC = new THREE.Vector3().fromBufferAttribute(posAttr, face.c);

  mesh.applyBoneTransform(face.a, vA);
  mesh.applyBoneTransform(face.b, vB);
  mesh.applyBoneTransform(face.c, vC);

  vA.applyMatrix4(mesh.matrixWorld);
  vB.applyMatrix4(mesh.matrixWorld);
  vC.applyMatrix4(mesh.matrixWorld);

  const bary = new THREE.Vector3();
  THREE.Triangle.getBarycoord(hit.point, vA, vB, vC, bary);

  const weightsBySlot = new Map<number, number>();
  const vertList = [
    { idx: face.a, bw: bary.x },
    { idx: face.b, bw: bary.y },
    { idx: face.c, bw: bary.z },
  ];
  for (const { idx, bw } of vertList) {
    for (let k = 0; k < 4; k++) {
      const rawIdx = Math.round(skinIdxAttr.getComponent(idx, k));
      const slotIdx = boneToUniformSlot ? (boneToUniformSlot.get(rawIdx) ?? 0) : rawIdx;
      const w = skinWgtAttr.getComponent(idx, k) * bw;
      if (w > 1e-5) {
        weightsBySlot.set(slotIdx, (weightsBySlot.get(slotIdx) ?? 0) + w);
      }
    }
  }

  const blendedMat = new THREE.Matrix4().set(
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0
  );
  let wSum = 0;
  for (const [slotIdx, w] of weightsBySlot.entries()) {
    const bm = boneMatrices[slotIdx];
    if (!bm) continue;
    for (let m = 0; m < 16; m++) {
      blendedMat.elements[m] += bm.elements[m] * w;
    }
    wSum += w;
  }

  if (wSum <= 1e-5) return false;
  if (Math.abs(wSum - 1) > 1e-4) {
    const invW = 1 / wSum;
    for (let m = 0; m < 16; m++) blendedMat.elements[m] *= invW;
  }

  const charDeformedPt = characterRoot.worldToLocal(hit.point.clone());
  const invSkin = blendedMat.clone().invert();

  localPointOut.copy(charDeformedPt).applyMatrix4(invSkin);

  const rotMat3 = new THREE.Matrix3().setFromMatrix4(invSkin);
  localNormalOut.applyMatrix3(rotMat3).normalize();
  viewDirLocalOut.applyMatrix3(rotMat3).normalize();

  return true;
}

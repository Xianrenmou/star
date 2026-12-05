import * as THREE from 'three';
import { ArmSide } from '../actions/characterActionParser';
import {
  BODY_TEMPLATES,
  BodyType,
  BONE_NAMES,
  classifyTouchZone,
  TouchZoneId,
} from '../spec/rigSpec';
import { evaluateHumanoidSDF } from './sdfHumanoid';

export interface ArmBoneMap {
  /** Optional clavicle / shoulder-shelf bone driving gentle follow */
  shoulder?: string;
  /** Required upper arm bone name in this model's GLB */
  upperArm: string;
  /** Required forearm / elbow bone name in this model's GLB */
  forearm: string;
  /** Required hand / wrist bone name in this model's GLB */
  hand: string;
  /** Optional local direction + distance from wrist bone toward fingertips */
  handTipOffsetLocal?: THREE.Vector3;
}

export interface ModelBoneMap {
  root: string;
  hips?: string;
  spine?: string;
  chest?: string;
  neck?: string;
  head?: string;
  hairSocket?: string;
  topSocket?: string;
  arms: {
    left: ArmBoneMap | null;
    right: ArmBoneMap | null;
  };
}

export interface ArmMetricsSpec {
  claviclePivot?: THREE.Vector3;
  shoulderRest?: THREE.Vector3;
  elbowRest?: THREE.Vector3;
  wristRest?: THREE.Vector3;
  handCenterRest?: THREE.Vector3;
  /** Explicit upper-arm bone length in meters; measured from GLB bones if omitted */
  upperArmLength?: number;
  /** Explicit forearm bone length in meters; measured from GLB bones if omitted */
  forearmLength?: number;
  /** Explicit shoulder-to-wrist reach length used for AI normalized coords & IK */
  totalArmLength?: number;
  maxReachRatio: number;
  minReach: number;
  elbowPoleBase: THREE.Vector3;
  elbowClearanceX: number;
  handTipLength: number;
}

export interface BodyCollisionSpec {
  ellipsoids: Array<{
    cx: number;
    cy: number;
    cz: number;
    rx: number;
    ry: number;
    rz: number;
  }>;
  thighCapsules: Array<{
    a: THREE.Vector3;
    b: THREE.Vector3;
    minRadius: number;
  }>;
  minHeightY: number;
  backCrossGuardRatio: number;
}

export interface GarmentBindConfig {
  armHoleMinY: number;
  armHoleStartX: number;
  armHoleEndX: number;
  stationaryMeshPatterns: string[];
  sleeveMeshPatterns: string[];
}

export interface ModelTouchHitContext {
  restLocalPoint: THREE.Vector3;
  restLocalNormal?: THREE.Vector3;
  restViewDirLocal?: THREE.Vector3;
  hitZoneHint?: string;
  accessorySlot?: 'body' | 'hair' | 'top';
  meshName?: string;
}

export interface ModelFallbackSegmentSpec {
  id: string;
  kind: 'static' | 'arm_upper' | 'arm_hand';
  side?: ArmSide;
  p0?: THREE.Vector3;
  p1?: THREE.Vector3;
  radius: number;
}

export interface ModelTouchConfig {
  classifyHit: (ctx: ModelTouchHitContext) => TouchZoneId;
  /** Explicit mapping of touch zones that enter manual hand-holding when pressed & dragged */
  grabbableZones: Partial<Record<TouchZoneId, ArmSide>>;
  projectFallbackToSurface?: (insidePt: THREE.Vector3, rayPt: THREE.Vector3) => THREE.Vector3;
  computeFallbackNormal?: (surfacePt: THREE.Vector3) => THREE.Vector3;
  fallbackSegments: ModelFallbackSegmentSpec[];
}

export interface PlaceholderSkinProfileConfig {
  midlineStopX: number;
  headCutoffY: number;
  pelvisCutoffY: number;
  armpitCutoffY: number;
  armpitInnerX: number;
  clavicleShelfOuterX: number;
  upperChest: { cy: number; rx: number; ry: number; rz: number; pec?: { cx: number; cy: number; cz: number; rx: number; ry: number; rz: number } };
  upperBack: { cx: number; cy: number; cz: number; rx: number; ry: number; rz: number };
  midWaist: { cy: number; rx: number; ry: number; rz: number };
  pelvis: { cy: number; rx: number; ry: number; rz: number; hipSide?: { cx: number; cy: number; rx: number; ry: number; rz: number } };
  neckRadiusTop: number;
  neckRadiusBot: number;
  thighRadiusTop: number;
  thighRadiusBot: number;
  armRadii: {
    deltoid: { rx: number; ry: number; rz: number };
    upperStart: number;
    elbow: number;
    wrist: number;
    handScale: number;
  };
}

export interface ModelProfileConfig {
  modelId: string;
  label: string;
  bodyType: BodyType;
  glbPath: string;
  /**
   * 'placeholder_sdf_bind': attaches skeleton + procedural weights onto an unskinned placeholder GLB
   * 'glb_native': drives existing SkinnedMesh bones inside a rigged production GLB directly
   */
  skinningStrategy: 'placeholder_sdf_bind' | 'glb_native';
  boneMap: ModelBoneMap;
  armSpecs: {
    left: ArmMetricsSpec | null;
    right: ArmMetricsSpec | null;
  };
  bodyCollision: BodyCollisionSpec;
  garmentBinding: GarmentBindConfig;
  sockets: {
    hairOffsetInCharSpace: THREE.Vector3;
    topOffsetInCharSpace: THREE.Vector3;
  };
  touchConfig: ModelTouchConfig;
  placeholderSkin?: PlaceholderSkinProfileConfig;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function createPlaceholderSurfaceHelpers(bodyType: BodyType) {
  const projectFallbackToSurface = (
    insidePt: THREE.Vector3,
    rayPt: THREE.Vector3
  ): THREE.Vector3 => {
    let lo = insidePt.clone();
    let hi = rayPt.clone();

    if (evaluateHumanoidSDF(lo.x, lo.y, lo.z, bodyType) > 0) {
      return insidePt.clone();
    }

    const outDir = hi.clone().sub(lo);
    if (outDir.lengthSq() < 1e-8) {
      return lo;
    }
    outDir.normalize();

    if (evaluateHumanoidSDF(hi.x, hi.y, hi.z, bodyType) < 0) {
      for (let s = 1; s <= 6; s++) {
        const probe = lo.clone().addScaledVector(outDir, s * 0.015);
        if (evaluateHumanoidSDF(probe.x, probe.y, probe.z, bodyType) >= 0) {
          hi.copy(probe);
          break;
        }
      }
    }

    const mid = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      mid.addVectors(lo, hi).multiplyScalar(0.5);
      if (evaluateHumanoidSDF(mid.x, mid.y, mid.z, bodyType) <= 0) {
        lo.copy(mid);
      } else {
        hi.copy(mid);
      }
    }
    return lo;
  };

  const computeFallbackNormal = (p: THREE.Vector3): THREE.Vector3 => {
    const eps = 0.004;
    const gx =
      evaluateHumanoidSDF(p.x + eps, p.y, p.z, bodyType) -
      evaluateHumanoidSDF(p.x - eps, p.y, p.z, bodyType);
    const gy =
      evaluateHumanoidSDF(p.x, p.y + eps, p.z, bodyType) -
      evaluateHumanoidSDF(p.x, p.y - eps, p.z, bodyType);
    const gz =
      evaluateHumanoidSDF(p.x, p.y, p.z + eps, bodyType) -
      evaluateHumanoidSDF(p.x, p.y, p.z - eps, bodyType);
    const n = new THREE.Vector3(gx, gy, gz);
    return n.lengthSq() > 1e-12 ? n.normalize() : new THREE.Vector3(0, 0, 1);
  };

  return { projectFallbackToSurface, computeFallbackNormal };
}

function buildPlaceholderProfile(bodyType: BodyType): ModelProfileConfig {
  const tmpl = BODY_TEMPLATES[bodyType];
  const joints = tmpl.joints;
  const isMale = bodyType === 'male';
  const { projectFallbackToSurface, computeFallbackNormal } =
    createPlaceholderSurfaceHelpers(bodyType);

  const makeArmSpec = (side: ArmSide): ArmMetricsSpec => {
    const sign = side === 'left' ? 1 : -1;
    const sh = (side === 'left' ? joints.Shoulder_L : joints.Shoulder_R).clone();
    const el = (side === 'left' ? joints.Elbow_L : joints.Elbow_R).clone();
    const wr = (side === 'left' ? joints.Wrist_L : joints.Wrist_R).clone();
    const hc = (side === 'left' ? joints.HandCenter_L : joints.HandCenter_R).clone();
    const upperLen = sh.distanceTo(el);
    const foreLen = el.distanceTo(wr);
    return {
      claviclePivot: new THREE.Vector3(sign * 0.045, sh.y + 0.026, sh.z),
      shoulderRest: sh,
      elbowRest: el,
      wristRest: wr,
      handCenterRest: hc,
      upperArmLength: upperLen,
      forearmLength: foreLen,
      totalArmLength: upperLen + foreLen,
      maxReachRatio: 0.985,
      minReach: 0.135,
      elbowPoleBase: new THREE.Vector3(sign * 0.42, -0.84, -0.46).normalize(),
      elbowClearanceX: isMale ? 0.155 : 0.132,
      handTipLength: 0.135,
    };
  };

  return {
    modelId: isMale ? 'stardust_male_v1' : 'stardust_female_v1',
    label: tmpl.label,
    bodyType,
    glbPath: tmpl.glbPath,
    skinningStrategy: 'placeholder_sdf_bind',
    boneMap: {
      root: BONE_NAMES.ROOT,
      hips: BONE_NAMES.HIPS,
      spine: BONE_NAMES.SPINE,
      chest: BONE_NAMES.CHEST,
      neck: BONE_NAMES.NECK,
      head: BONE_NAMES.HEAD,
      hairSocket: BONE_NAMES.SOCKET_HAIR,
      topSocket: BONE_NAMES.SOCKET_TOP,
      arms: {
        left: {
          shoulder: BONE_NAMES.SHOULDER_L,
          upperArm: BONE_NAMES.UPPER_ARM_L,
          forearm: BONE_NAMES.FOREARM_L,
          hand: BONE_NAMES.HAND_L,
          handTipOffsetLocal: new THREE.Vector3(0, -1, 0.08).normalize(),
        },
        right: {
          shoulder: BONE_NAMES.SHOULDER_R,
          upperArm: BONE_NAMES.UPPER_ARM_R,
          forearm: BONE_NAMES.FOREARM_R,
          hand: BONE_NAMES.HAND_R,
          handTipOffsetLocal: new THREE.Vector3(0, -1, 0.08).normalize(),
        },
      },
    },
    armSpecs: {
      left: makeArmSpec('left'),
      right: makeArmSpec('right'),
    },
    bodyCollision: {
      ellipsoids: [
        { cx: 0, cy: 1.545, cz: 0.006, rx: 0.118, ry: 0.158, rz: 0.128 },
        { cx: 0, cy: 1.385, cz: 0.004, rx: 0.088, ry: 0.08, rz: 0.085 },
        {
          cx: 0,
          cy: 1.225,
          cz: 0.004,
          rx: (isMale ? 0.146 : 0.122) + 0.038,
          ry: 0.125 + 0.032,
          rz: (isMale ? 0.090 : 0.084) + 0.038,
        },
        {
          cx: 0,
          cy: 1.045,
          cz: 0.001,
          rx: (isMale ? 0.118 : 0.098) + 0.036,
          ry: 0.142 + 0.028,
          rz: (isMale ? 0.080 : 0.070) + 0.036,
        },
        {
          cx: 0,
          cy: 0.875,
          cz: 0.0,
          rx: (isMale ? 0.122 : 0.138) + 0.038,
          ry: 0.118 + 0.028,
          rz: (isMale ? 0.082 : 0.086) + 0.038,
        },
      ],
      thighCapsules: [
        {
          a: joints.Thigh_L.clone(),
          b: joints.Knee_L.clone(),
          minRadius: (isMale ? 0.060 : 0.066) + 0.034,
        },
        {
          a: joints.Thigh_R.clone(),
          b: joints.Knee_R.clone(),
          minRadius: (isMale ? 0.060 : 0.066) + 0.034,
        },
      ],
      minHeightY: 0.48,
      backCrossGuardRatio: 0.65,
    },
    garmentBinding: {
      armHoleMinY: 1.245,
      armHoleStartX: isMale ? 0.145 : 0.122,
      armHoleEndX: isMale ? 0.172 : 0.146,
      stationaryMeshPatterns: ['Torso', 'Collar', 'Placket', 'HemBand', 'TopJacket_Body'],
      sleeveMeshPatterns: ['Sleeve'],
    },
    sockets: {
      hairOffsetInCharSpace: joints.Socket_Hair.clone(),
      topOffsetInCharSpace: joints.Chest.clone(),
    },
    touchConfig: {
      classifyHit: (ctx) =>
        classifyTouchZone({
          localPoint: ctx.restLocalPoint,
          bodyType,
          localNormal: ctx.restLocalNormal,
          viewDirLocal: ctx.restViewDirLocal,
          hitZoneHint: ctx.hitZoneHint,
          accessorySlot: ctx.accessorySlot,
          meshName: ctx.meshName,
        }),
      grabbableZones: {
        palm_l: 'left',
        hand_back_l: 'left',
        palm_r: 'right',
        hand_back_r: 'right',
      },
      projectFallbackToSurface,
      computeFallbackNormal,
      fallbackSegments: [
        {
          id: 'head',
          kind: 'static',
          p0: new THREE.Vector3(0, 1.44, 0.008),
          p1: new THREE.Vector3(0, 1.635, 0.004),
          radius: 0.082,
        },
        {
          id: 'upper_arm_l',
          kind: 'arm_upper',
          side: 'left',
          radius: isMale ? 0.062 : 0.054,
        },
        {
          id: 'upper_arm_r',
          kind: 'arm_upper',
          side: 'right',
          radius: isMale ? 0.062 : 0.054,
        },
        {
          id: 'hand_l',
          kind: 'arm_hand',
          side: 'left',
          radius: 0.045,
        },
        {
          id: 'hand_r',
          kind: 'arm_hand',
          side: 'right',
          radius: 0.045,
        },
      ],
    },
    placeholderSkin: {
      midlineStopX: 0.045,
      headCutoffY: 1.385,
      pelvisCutoffY: 0.65,
      armpitCutoffY: 1.245,
      armpitInnerX: isMale ? 0.152 : 0.132,
      clavicleShelfOuterX: clamp(joints.Shoulder_L.x + 0.015, 0.12, 0.25),
      upperChest: isMale
        ? {
            cy: 1.225,
            rx: 0.146,
            ry: 0.118,
            rz: 0.088,
            pec: { cx: 0.058, cy: 1.216, cz: 0.044, rx: 0.072, ry: 0.048, rz: 0.044 },
          }
        : {
            cy: 1.225,
            rx: 0.113,
            ry: 0.112,
            rz: 0.072,
            pec: { cx: 0.052, cy: 1.196, cz: 0.044, rx: 0.048, ry: 0.045, rz: 0.048 },
          },
      upperBack: isMale
        ? { cx: 0.060, cy: 1.222, cz: -0.040, rx: 0.070, ry: 0.074, rz: 0.046 }
        : { cx: 0.0, cy: 1.225, cz: -0.026, rx: 0.095, ry: 0.074, rz: 0.044 },
      midWaist: isMale
        ? { cy: 1.038, rx: 0.116, ry: 0.142, rz: 0.080 }
        : { cy: 1.050, rx: 0.096, ry: 0.124, rz: 0.066 },
      pelvis: isMale
        ? { cy: 0.880, rx: 0.114, ry: 0.110, rz: 0.080 }
        : {
            cy: 0.872,
            rx: 0.136,
            ry: 0.112,
            rz: 0.080,
            hipSide: { cx: 0.068, cy: 0.885, rx: 0.074, ry: 0.084, rz: 0.072 },
          },
      neckRadiusTop: isMale ? 0.047 : 0.038,
      neckRadiusBot: isMale ? 0.055 : 0.044,
      thighRadiusTop: isMale ? 0.057 : 0.064,
      thighRadiusBot: isMale ? 0.044 : 0.042,
      armRadii: {
        deltoid: isMale
          ? { rx: 0.044, ry: 0.044, rz: 0.044 }
          : { rx: 0.036, ry: 0.038, rz: 0.038 },
        upperStart: isMale ? 0.045 : 0.036,
        elbow: isMale ? 0.036 : 0.028,
        wrist: isMale ? 0.025 : 0.021,
        handScale: isMale ? 1.0 : 0.9,
      },
    },
  };
}

/**
 * Explicit registry of supported character models.
 * Arbitrary unregistered GLBs are NOT guessed or assumed to work; each supported model
 * declares its own bone mapping, arm lengths, collision envelope, and touch zone mapping.
 */
export const MODEL_PROFILES: Record<string, ModelProfileConfig> = {
  stardust_male_v1: buildPlaceholderProfile('male'),
  stardust_female_v1: buildPlaceholderProfile('female'),
};

export function getModelIdForBodyType(bodyType: BodyType): string {
  return bodyType === 'female' ? 'stardust_female_v1' : 'stardust_male_v1';
}

export function getModelProfile(modelId: string): ModelProfileConfig | null {
  return MODEL_PROFILES[modelId] ?? null;
}

export function getModelProfileByBodyType(bodyType: BodyType): ModelProfileConfig {
  return MODEL_PROFILES[getModelIdForBodyType(bodyType)];
}

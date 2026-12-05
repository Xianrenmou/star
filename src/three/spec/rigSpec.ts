import * as THREE from 'three';

export type BodyType = 'male' | 'female';

/**
 * Canonical Rig & Accessory Specification
 * Unit: 1 Three.js unit = 1.0 meter
 * Up axis: +Y
 * Forward axis: +Z (character faces the viewer)
 * Origin: (0, 0, 0) at ground center between the feet
 * Total height: 1.68 m
 */
export const RIG_SPEC = {
  version: '2.0.0',
  unit: 'meter',
  upAxis: '+Y',
  forwardAxis: '+Z',
  totalHeight: 1.68,
  cameraTarget: new THREE.Vector3(0, 0.94, 0),
  defaultCameraPos: new THREE.Vector3(0.32, 1.12, 2.38),
} as const;

export const BONE_NAMES = {
  ROOT: 'Root',
  HIPS: 'Hips',
  SPINE: 'Spine',
  CHEST: 'Chest',
  NECK: 'Neck',
  HEAD: 'Head',
  SOCKET_HAIR: 'Socket_Hair',
  SOCKET_TOP: 'Socket_Top',
  SHOULDER_L: 'Shoulder_L',
  UPPER_ARM_L: 'UpperArm_L',
  FOREARM_L: 'Forearm_L',
  HAND_L: 'Hand_L',
  SHOULDER_R: 'Shoulder_R',
  UPPER_ARM_R: 'UpperArm_R',
  FOREARM_R: 'Forearm_R',
  HAND_R: 'Hand_R',
  THIGH_L: 'Thigh_L',
  CALF_L: 'Calf_L',
  FOOT_L: 'Foot_L',
  THIGH_R: 'Thigh_R',
  CALF_R: 'Calf_R',
  FOOT_R: 'Foot_R',
} as const;

export type BoneName = (typeof BONE_NAMES)[keyof typeof BONE_NAMES];

export interface BodyJointSet {
  Root: THREE.Vector3;
  Hips: THREE.Vector3;
  Spine: THREE.Vector3;
  Chest: THREE.Vector3;
  Neck: THREE.Vector3;
  Head: THREE.Vector3;
  HeadCenter: THREE.Vector3;
  Socket_Hair: THREE.Vector3;
  Socket_Top: THREE.Vector3;
  Shoulder_L: THREE.Vector3;
  Elbow_L: THREE.Vector3;
  Wrist_L: THREE.Vector3;
  HandCenter_L: THREE.Vector3;
  Shoulder_R: THREE.Vector3;
  Elbow_R: THREE.Vector3;
  Wrist_R: THREE.Vector3;
  HandCenter_R: THREE.Vector3;
  Thigh_L: THREE.Vector3;
  Knee_L: THREE.Vector3;
  Ankle_L: THREE.Vector3;
  Thigh_R: THREE.Vector3;
  Knee_R: THREE.Vector3;
  Ankle_R: THREE.Vector3;
}

export interface BodyTouchBounds {
  armThresholdX: number;
  wristThresholdX: number;
  shoulderThresholdX: number;
  waistFlankBoundary: number;
  waistFlankBoundaryClothed: number;
  mouthHalfWidth: number;
  mouthMinY: number;
  mouthMaxY: number;
  intimateHalfWidth: number;
}

export interface BodyTemplateSpec {
  id: BodyType;
  label: string;
  glbPath: string;
  joints: BodyJointSet;
  touchBounds: BodyTouchBounds;
}

export const BODY_TEMPLATES: Record<BodyType, BodyTemplateSpec> = {
  male: {
    id: 'male',
    label: '男素体',
    glbPath: '/models/base_body_male.glb',
    joints: {
      Root: new THREE.Vector3(0, 0, 0),
      Hips: new THREE.Vector3(0, 0.88, 0.002),
      Spine: new THREE.Vector3(0, 1.045, -0.001),
      Chest: new THREE.Vector3(0, 1.215, 0.004),
      Neck: new THREE.Vector3(0, 1.355, 0.004),
      Head: new THREE.Vector3(0, 1.442, 0.006),
      HeadCenter: new THREE.Vector3(0, 1.548, 0.008),
      Socket_Hair: new THREE.Vector3(0, 1.548, 0.008),
      Socket_Top: new THREE.Vector3(0, 1.215, 0.004),
      Shoulder_L: new THREE.Vector3(0.172, 1.298, 0.002),
      Elbow_L: new THREE.Vector3(0.214, 1.042, 0.01),
      Wrist_L: new THREE.Vector3(0.234, 0.84, 0.036),
      HandCenter_L: new THREE.Vector3(0.236, 0.768, 0.043),
      Shoulder_R: new THREE.Vector3(-0.172, 1.298, 0.002),
      Elbow_R: new THREE.Vector3(-0.214, 1.042, 0.01),
      Wrist_R: new THREE.Vector3(-0.234, 0.84, 0.036),
      HandCenter_R: new THREE.Vector3(-0.236, 0.768, 0.043),
      Thigh_L: new THREE.Vector3(0.072, 0.855, 0.001),
      Knee_L: new THREE.Vector3(0.08, 0.45, 0.01),
      Ankle_L: new THREE.Vector3(0.084, 0.065, -0.008),
      Thigh_R: new THREE.Vector3(-0.072, 0.855, 0.001),
      Knee_R: new THREE.Vector3(-0.08, 0.45, 0.01),
      Ankle_R: new THREE.Vector3(-0.084, 0.065, -0.008),
    },
    touchBounds: {
      armThresholdX: 0.168,
      wristThresholdX: 0.176,
      shoulderThresholdX: 0.112,
      waistFlankBoundary: 0.066,
      waistFlankBoundaryClothed: 0.076,
      mouthHalfWidth: 0.024,
      mouthMinY: 1.47,
      mouthMaxY: 1.512,
      intimateHalfWidth: 0.044,
    },
  },
  female: {
    id: 'female',
    label: '女素体',
    glbPath: '/models/base_body_female.glb',
    joints: {
      Root: new THREE.Vector3(0, 0, 0),
      Hips: new THREE.Vector3(0, 0.875, 0.0),
      Spine: new THREE.Vector3(0, 1.045, -0.001),
      Chest: new THREE.Vector3(0, 1.21, 0.004),
      Neck: new THREE.Vector3(0, 1.352, 0.004),
      Head: new THREE.Vector3(0, 1.442, 0.006),
      HeadCenter: new THREE.Vector3(0, 1.548, 0.008),
      Socket_Hair: new THREE.Vector3(0, 1.548, 0.008),
      Socket_Top: new THREE.Vector3(0, 1.21, 0.004),
      Shoulder_L: new THREE.Vector3(0.148, 1.294, 0.002),
      Elbow_L: new THREE.Vector3(0.194, 1.042, 0.01),
      Wrist_L: new THREE.Vector3(0.218, 0.84, 0.036),
      HandCenter_L: new THREE.Vector3(0.22, 0.768, 0.043),
      Shoulder_R: new THREE.Vector3(-0.148, 1.294, 0.002),
      Elbow_R: new THREE.Vector3(-0.194, 1.042, 0.01),
      Wrist_R: new THREE.Vector3(-0.218, 0.84, 0.036),
      HandCenter_R: new THREE.Vector3(-0.22, 0.768, 0.043),
      Thigh_L: new THREE.Vector3(0.078, 0.855, 0.001),
      Knee_L: new THREE.Vector3(0.078, 0.45, 0.01),
      Ankle_L: new THREE.Vector3(0.076, 0.065, -0.008),
      Thigh_R: new THREE.Vector3(-0.078, 0.855, 0.001),
      Knee_R: new THREE.Vector3(-0.078, 0.45, 0.01),
      Ankle_R: new THREE.Vector3(-0.076, 0.065, -0.008),
    },
    touchBounds: {
      armThresholdX: 0.148,
      wristThresholdX: 0.165,
      shoulderThresholdX: 0.094,
      waistFlankBoundary: 0.054,
      waistFlankBoundaryClothed: 0.064,
      mouthHalfWidth: 0.022,
      mouthMinY: 1.472,
      mouthMaxY: 1.512,
      intimateHalfWidth: 0.042,
    },
  },
};

export const BODY_TYPE_LIST: readonly BodyTemplateSpec[] = [
  BODY_TEMPLATES.male,
  BODY_TEMPLATES.female,
];

/** Default canonical joints reference (male baseline for backward compatibility) */
export const CANONICAL_JOINTS = BODY_TEMPLATES.male.joints;

export type TouchZoneId =
  | 'crown'
  | 'forehead'
  | 'cheek_l'
  | 'cheek_r'
  | 'mouth'
  | 'chin'
  | 'nape'
  | 'neck'
  | 'head_back'
  | 'shoulder_l'
  | 'shoulder_r'
  | 'chest'
  | 'abdomen'
  | 'waist_l'
  | 'waist_r'
  | 'back'
  | 'buttocks'
  | 'intimate'
  | 'upper_arm_l'
  | 'upper_arm_r'
  | 'forearm_l'
  | 'forearm_r'
  | 'wrist_l'
  | 'wrist_r'
  | 'palm_l'
  | 'palm_r'
  | 'hand_back_l'
  | 'hand_back_r'
  | 'thigh_l'
  | 'thigh_r'
  | 'calf_l'
  | 'calf_r';

export interface TouchZoneMeta {
  id: TouchZoneId;
  label: string;
  accentHex: string;
  rippleScale: number;
}

export const TOUCH_ZONE_META: Record<TouchZoneId, TouchZoneMeta> = {
  crown: { id: 'crown', label: '头顶', accentHex: '#e6f2ff', rippleScale: 0.56 },
  forehead: { id: 'forehead', label: '额头', accentHex: '#e6f2ff', rippleScale: 0.36 },
  cheek_l: { id: 'cheek_l', label: '左脸颊', accentHex: '#e4f1fe', rippleScale: 0.36 },
  cheek_r: { id: 'cheek_r', label: '右脸颊', accentHex: '#e4f1fe', rippleScale: 0.36 },
  mouth: { id: 'mouth', label: '嘴', accentHex: '#eef6ff', rippleScale: 0.3 },
  chin: { id: 'chin', label: '下巴', accentHex: '#e4f1fe', rippleScale: 0.34 },
  nape: { id: 'nape', label: '后颈', accentHex: '#dcebff', rippleScale: 0.38 },
  neck: { id: 'neck', label: '颈部', accentHex: '#dcebff', rippleScale: 0.38 },
  head_back: { id: 'head_back', label: '后脑', accentHex: '#dcebff', rippleScale: 0.56 },
  shoulder_l: { id: 'shoulder_l', label: '左肩', accentHex: '#dcebff', rippleScale: 0.62 },
  shoulder_r: { id: 'shoulder_r', label: '右肩', accentHex: '#dcebff', rippleScale: 0.62 },
  chest: { id: 'chest', label: '胸口', accentHex: '#dbe9fa', rippleScale: 0.84 },
  abdomen: { id: 'abdomen', label: '小腹', accentHex: '#d8e7f8', rippleScale: 0.8 },
  waist_l: { id: 'waist_l', label: '左腰侧', accentHex: '#dbe9fa', rippleScale: 0.72 },
  waist_r: { id: 'waist_r', label: '右腰侧', accentHex: '#dbe9fa', rippleScale: 0.72 },
  back: { id: 'back', label: '背部', accentHex: '#d5e4f7', rippleScale: 0.88 },
  buttocks: { id: 'buttocks', label: '臀部', accentHex: '#d5e4f7', rippleScale: 0.78 },
  intimate: { id: 'intimate', label: '胯间', accentHex: '#e2ecf8', rippleScale: 0.44 },
  upper_arm_l: { id: 'upper_arm_l', label: '左上臂', accentHex: '#d8e7f8', rippleScale: 0.56 },
  upper_arm_r: { id: 'upper_arm_r', label: '右上臂', accentHex: '#d8e7f8', rippleScale: 0.56 },
  forearm_l: { id: 'forearm_l', label: '左前臂', accentHex: '#d8e7f8', rippleScale: 0.52 },
  forearm_r: { id: 'forearm_r', label: '右前臂', accentHex: '#d8e7f8', rippleScale: 0.52 },
  wrist_l: { id: 'wrist_l', label: '左手腕', accentHex: '#e2f4f2', rippleScale: 0.36 },
  wrist_r: { id: 'wrist_r', label: '右手腕', accentHex: '#e2f4f2', rippleScale: 0.36 },
  palm_l: { id: 'palm_l', label: '左手心', accentHex: '#e4f6f4', rippleScale: 0.34 },
  palm_r: { id: 'palm_r', label: '右手心', accentHex: '#e4f6f4', rippleScale: 0.34 },
  hand_back_l: { id: 'hand_back_l', label: '左手背', accentHex: '#dff0f2', rippleScale: 0.36 },
  hand_back_r: { id: 'hand_back_r', label: '右手背', accentHex: '#dff0f2', rippleScale: 0.36 },
  thigh_l: { id: 'thigh_l', label: '左大腿', accentHex: '#d3e0f0', rippleScale: 0.76 },
  thigh_r: { id: 'thigh_r', label: '右大腿', accentHex: '#d3e0f0', rippleScale: 0.76 },
  calf_l: { id: 'calf_l', label: '左小腿', accentHex: '#cbd5e1', rippleScale: 0.68 },
  calf_r: { id: 'calf_r', label: '右小腿', accentHex: '#cbd5e1', rippleScale: 0.68 },
};

export type HairAccessoryId = 'none' | 'hair_bob' | 'hair_spikes';
export type TopAccessoryId = 'none' | 'top_tee' | 'top_jacket';

export interface AccessoryItemSpec {
  id: string;
  label: string;
  slot: 'hair' | 'top';
  socketName: BoneName;
  glbPath: string | null;
}

export const HAIR_ACCESSORIES: readonly AccessoryItemSpec[] = [
  {
    id: 'none',
    label: '默认素头',
    slot: 'hair',
    socketName: BONE_NAMES.SOCKET_HAIR,
    glbPath: null,
  },
  {
    id: 'hair_bob',
    label: '齐耳短发',
    slot: 'hair',
    socketName: BONE_NAMES.SOCKET_HAIR,
    glbPath: '/models/hair_bob.glb',
  },
  {
    id: 'hair_spikes',
    label: '利落短刺',
    slot: 'hair',
    socketName: BONE_NAMES.SOCKET_HAIR,
    glbPath: '/models/hair_spikes.glb',
  },
];

export const TOP_ACCESSORIES: readonly AccessoryItemSpec[] = [
  {
    id: 'none',
    label: '默认素体',
    slot: 'top',
    socketName: BONE_NAMES.SOCKET_TOP,
    glbPath: null,
  },
  {
    id: 'top_tee',
    label: '宽松短袖',
    slot: 'top',
    socketName: BONE_NAMES.SOCKET_TOP,
    glbPath: '/models/top_tee.glb',
  },
  {
    id: 'top_jacket',
    label: '立领夹克',
    slot: 'top',
    socketName: BONE_NAMES.SOCKET_TOP,
    glbPath: '/models/top_jacket.glb',
  },
];

export function getTopGlbPath(topId: TopAccessoryId, bodyType: BodyType): string | null {
  if (topId === 'none') return null;
  return `/models/${topId}_${bodyType}.glb`;
}

export interface TouchClassifyInput {
  localPoint: THREE.Vector3;
  bodyType?: BodyType;
  localNormal?: THREE.Vector3;
  viewDirLocal?: THREE.Vector3;
  hitZoneHint?: string;
  accessorySlot?: 'body' | 'hair' | 'top';
  meshName?: string;
}

/**
 * Classifies a visible surface hit in character Root local space into everyday interactive regions.
 * Aligned separately to the selected adult body template ('male' | 'female').
 */
export function classifyTouchZone(input: TouchClassifyInput): TouchZoneId {
  const {
    localPoint,
    bodyType = 'male',
    localNormal,
    viewDirLocal,
    hitZoneHint,
    accessorySlot,
    meshName,
  } = input;

  const bounds = BODY_TEMPLATES[bodyType].touchBounds;
  const x = localPoint.x;
  const y = localPoint.y;
  const z = localPoint.z;
  const ax = Math.abs(x);
  const isLeft = x >= 0;
  const sign = isLeft ? 1 : -1;

  const nx = localNormal ? localNormal.x : 0;
  const ny = localNormal ? localNormal.y : 0;
  const nz = localNormal ? localNormal.z : z >= 0.01 ? 0.8 : -0.8;
  const vz = viewDirLocal ? viewDirLocal.z : nz;

  // 1. Equipped sleeve meshes map directly to shoulders or arms
  if (meshName?.includes('LowerSleeve')) {
    return isLeft ? 'forearm_l' : 'forearm_r';
  }
  if (accessorySlot === 'top' && (hitZoneHint === 'shoulder_l' || hitZoneHint === 'shoulder_r')) {
    return y >= 1.22 ? (isLeft ? 'shoulder_l' : 'shoulder_r') : isLeft ? 'upper_arm_l' : 'upper_arm_r';
  }

  // 2. Head, face & neck region (excluding outer shoulders below y = 1.375)
  if ((y >= 1.34 && (ax < 0.082 || y >= 1.375)) || accessorySlot === 'hair') {
    if (y >= 1.622 || (y >= 1.592 && ny >= 0.56)) {
      return 'crown';
    }
    if (y < 1.455 && (nz <= -0.15 || z <= 0.008)) {
      return 'nape';
    }
    if (y < 1.422) {
      return 'neck';
    }
    if (nz <= 0.18 || z <= 0.018) {
      return 'head_back';
    }

    // Front face surface: forehead, independent mouth zone, chin, and left/right cheeks
    if (y >= 1.558) {
      return 'forehead';
    }
    if (
      ax <= bounds.mouthHalfWidth &&
      y >= bounds.mouthMinY &&
      y < bounds.mouthMaxY &&
      nz > 0.55
    ) {
      return 'mouth';
    }
    if (y < bounds.mouthMinY || (ax <= 0.036 && y < 1.478 && ny < -0.35)) {
      return 'chin';
    }
    return isLeft ? 'cheek_l' : 'cheek_r';
  }

  // 3. Detached hands, wrists & arms (skip when explicitly on clothed torso mesh)
  const isClothedTorso =
    accessorySlot === 'top' &&
    hitZoneHint !== 'shoulder_l' &&
    hitZoneHint !== 'shoulder_r' &&
    !meshName?.includes('Sleeve');

  if (!isClothedTorso) {
    if (ax >= bounds.wristThresholdX && y >= 0.816 && y < 0.878) {
      return isLeft ? 'wrist_l' : 'wrist_r';
    }
    if (ax >= bounds.wristThresholdX - 0.004 && y >= 0.675 && y < 0.816) {
      if (sign * nx < 0.18 && nz > -0.35) {
        return isLeft ? 'palm_l' : 'palm_r';
      }
      return isLeft ? 'hand_back_l' : 'hand_back_r';
    }
    if (ax >= bounds.armThresholdX && y >= 0.878 && y < 1.05) {
      return isLeft ? 'forearm_l' : 'forearm_r';
    }
    if (ax >= bounds.armThresholdX && y >= 1.05 && y < 1.22) {
      return isLeft ? 'upper_arm_l' : 'upper_arm_r';
    }
  }

  // 4. Shoulders (shoulder cap & collarbone-to-deltoid turn)
  if (y >= 1.22 && y < 1.375 && ax >= bounds.shoulderThresholdX) {
    return isLeft ? 'shoulder_l' : 'shoulder_r';
  }

  // 5. Intimate center region (cleanly separated from abdomen above, thighs beside, buttocks behind)
  if (
    ax <= bounds.intimateHalfWidth &&
    y >= 0.725 &&
    y < 0.855 &&
    !(nz <= -0.35 && y >= 0.785)
  ) {
    return 'intimate';
  }

  // 6. Buttocks (strictly reachable from rear or side surface only)
  if (nz <= 0.18 && vz <= 0.35 && z <= 0.02 && y >= 0.765 && y < 0.945 && ax <= 0.165) {
    return 'buttocks';
  }

  // 7. Waist sides (torso flanks below chest and above thighs/buttocks)
  const waistFlankBoundary = isClothedTorso
    ? bounds.waistFlankBoundaryClothed
    : bounds.waistFlankBoundary;
  if (
    y >= 0.885 &&
    y < 1.135 &&
    (ax >= waistFlankBoundary || Math.abs(nx) >= 0.48) &&
    !(nz <= -0.58 && ax < 0.088)
  ) {
    return isLeft ? 'waist_l' : 'waist_r';
  }

  // 8. Back vs Chest vs Abdomen
  if (y >= 0.945 && y < 1.355 && nz <= 0.12 && z <= 0.015) {
    return 'back';
  }
  if (y >= 1.12 && y < 1.355) {
    return 'chest';
  }
  if (y >= 0.855 && y < 1.12) {
    return 'abdomen';
  }

  // Side hip transition above thigh when facing forward-side
  if (y >= 0.84 && ax >= 0.068 && Math.abs(nx) >= 0.35) {
    return isLeft ? 'waist_l' : 'waist_r';
  }

  // 9. Legs: Thighs & Calves
  if (y >= 0.44) {
    return isLeft ? 'thigh_l' : 'thigh_r';
  }
  return isLeft ? 'calf_l' : 'calf_r';
}

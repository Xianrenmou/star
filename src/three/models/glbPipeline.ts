import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BODY_TEMPLATES,
  BodyType,
  getTopGlbPath,
  HAIR_ACCESSORIES,
  HairAccessoryId,
  TopAccessoryId,
} from '../spec/rigSpec';
import { ModelProfileConfig } from './modelRegistry';
import {
  buildBaseBodyGroup,
  buildHairAccessory,
  buildTopAccessory,
} from './proceduralAssets';

export interface LoadedModelResult {
  group: THREE.Group;
  source: 'glb' | 'procedural';
}

const loader = new GLTFLoader();

async function tryLoadGLB(url: string): Promise<THREE.Group | null> {
  try {
    const gltf = await loader.loadAsync(url);
    return gltf.scene;
  } catch {
    return null;
  }
}

/**
 * Loads a registered ModelProfileConfig via its configured GLB path.
 * Only explicit placeholder profiles fall back to the built-in procedural generator;
 * native GLB profiles must load their configured GLB rather than substituting a fake mesh.
 */
export async function loadModelAssetByProfile(
  profile: ModelProfileConfig
): Promise<LoadedModelResult> {
  const fromGlb = await tryLoadGLB(profile.glbPath);
  if (fromGlb) {
    fromGlb.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.accessorySlot = 'body';
        obj.userData.bodyType = profile.bodyType;
        obj.userData.modelId = profile.modelId;
      }
    });
    return { group: fromGlb, source: 'glb' };
  }

  if (profile.skinningStrategy === 'placeholder_sdf_bind') {
    const group = buildBaseBodyGroup(profile.bodyType);
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.modelId = profile.modelId;
      }
    });
    return { group, source: 'procedural' };
  }

  throw new Error(`无法加载模型资源：${profile.glbPath}`);
}

/**
 * Loads the selected canonical adult base body ('male' | 'female') via GLB first,
 * falling back cleanly to the procedural SDF generator if unavailable.
 */
export async function loadBaseBodyAsset(
  bodyType: BodyType = 'male'
): Promise<LoadedModelResult> {
  const spec = BODY_TEMPLATES[bodyType];
  const fromGlb = await tryLoadGLB(spec.glbPath);
  if (fromGlb) {
    fromGlb.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.accessorySlot = 'body';
        obj.userData.bodyType = bodyType;
      }
    });
    return { group: fromGlb, source: 'glb' };
  }
  return { group: buildBaseBodyGroup(bodyType), source: 'procedural' };
}

/**
 * Loads a hairstyle accessory GLB or procedural fallback.
 */
export async function loadHairAsset(
  id: HairAccessoryId
): Promise<{ group: THREE.Group | null; source: 'glb' | 'procedural' | 'none' }> {
  if (id === 'none') {
    return { group: null, source: 'none' };
  }
  const spec = HAIR_ACCESSORIES.find((item) => item.id === id);
  if (spec?.glbPath) {
    const fromGlb = await tryLoadGLB(spec.glbPath);
    if (fromGlb) {
      fromGlb.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.accessorySlot = 'hair';
        }
      });
      return { group: fromGlb, source: 'glb' };
    }
  }
  return { group: buildHairAccessory(id), source: 'procedural' };
}

/**
 * Loads a top clothing accessory fitted cleanly to the selected body template ('male' | 'female').
 */
export async function loadTopAsset(
  id: TopAccessoryId,
  bodyType: BodyType = 'male'
): Promise<{ group: THREE.Group | null; source: 'glb' | 'procedural' | 'none' }> {
  if (id === 'none') {
    return { group: null, source: 'none' };
  }
  const glbPath = getTopGlbPath(id, bodyType);
  if (glbPath) {
    const fromGlb = await tryLoadGLB(glbPath);
    if (fromGlb) {
      fromGlb.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.accessorySlot = 'top';
          if (obj.name.includes('Sleeve')) {
            obj.userData.zoneHint = obj.name.includes('LowerSleeve')
              ? obj.name.includes('_L')
                ? 'forearm_l'
                : 'forearm_r'
              : obj.name.includes('_L')
                ? 'shoulder_l'
                : 'shoulder_r';
          }
        }
      });
      return { group: fromGlb, source: 'glb' };
    }
  }
  return { group: buildTopAccessory(id, bodyType), source: 'procedural' };
}

/**
 * Recursively disposes geometries and materials inside an Object3D subtree.
 */
export function disposeObject3DTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const pts = obj as THREE.Points;
    if (pts.geometry && (obj as THREE.Object3D).type === 'Points') {
      pts.geometry.dispose();
    }
    const material = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(material)) {
      for (const m of material) m.dispose();
    } else if (material) {
      material.dispose();
    }
  });
}

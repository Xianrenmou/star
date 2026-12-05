import * as THREE from 'three';

export const DOT_MAX_BONES = 12;

export interface DotMatrixSharedUniforms {
  uTime: { value: number };
  uPixelRatio: { value: number };
  uCharRootInvMatrix: { value: THREE.Matrix4 };
  uRipples: { value: THREE.Vector4[] };
  uRippleColors: { value: THREE.Color[] };
  uRippleScales: { value: number[] };
  uBoneMatrices: { value: THREE.Matrix4[] };
}

export function createDotMatrixSharedUniforms(pixelRatio = 1): DotMatrixSharedUniforms {
  const boneMatrices: THREE.Matrix4[] = [];
  for (let i = 0; i < DOT_MAX_BONES; i++) {
    boneMatrices.push(new THREE.Matrix4());
  }
  return {
    uTime: { value: 0 },
    uPixelRatio: { value: pixelRatio },
    uCharRootInvMatrix: { value: new THREE.Matrix4() },
    uRipples: {
      value: [
        new THREE.Vector4(0, 0, 0, -100),
        new THREE.Vector4(0, 0, 0, -100),
        new THREE.Vector4(0, 0, 0, -100),
        new THREE.Vector4(0, 0, 0, -100),
      ],
    },
    uRippleColors: {
      value: [
        new THREE.Color('#38bdf8'),
        new THREE.Color('#38bdf8'),
        new THREE.Color('#38bdf8'),
        new THREE.Color('#38bdf8'),
      ],
    },
    uRippleScales: {
      value: [0.75, 0.75, 0.75, 0.75],
    },
    uBoneMatrices: {
      value: boneMatrices,
    },
  };
}

export interface DotLayerOptions {
  /** Base dot spacing in meters (smaller = denser dots). Default 0.0115 */
  spacing?: number;
  /** Resting dot tint color */
  tintColor?: string | number;
  /** Base screen-space dot size multiplier */
  dotSize?: number;
  /** Maximum dots generated per single mesh */
  maxPointsPerMesh?: number;
  /** Offset from mesh local origin to characterRoot bind-pose space (e.g. joints.Chest for tops) */
  bindOffsetInCharSpace?: THREE.Vector3;
  /** Optional mapping from raw mesh skinIndex values into uBoneMatrices uniform slots */
  boneIndexRemap?: Map<number, number>;
}

/**
 * Deterministic seeded PRNG (Mulberry32) so dot layouts never flicker on accessory swap.
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Uniformly samples evenly spaced 3D surface dots across any BufferGeometry
 * using triangle-area CDF sampling + spatial voxel grid thinning,
 * preserving barycentrically interpolated bone skinning weights when present.
 */
function sampleUniformSurfaceDots(
  geometry: THREE.BufferGeometry,
  spacing: number,
  maxPoints: number,
  seed: number,
  boneIndexRemap?: Map<number, number>
): { pointsGeo: THREE.BufferGeometry; hasSkin: boolean } {
  const posAttr = geometry.attributes.position;
  const normAttr = geometry.attributes.normal;
  const skinIdxAttr = geometry.attributes.skinIndex;
  const skinWgtAttr = geometry.attributes.skinWeight;
  const hasSkin = Boolean(skinIdxAttr && skinWgtAttr);

  if (!posAttr) {
    return { pointsGeo: new THREE.BufferGeometry(), hasSkin: false };
  }

  const indexAttr = geometry.getIndex();
  const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;
  if (triCount <= 0) {
    return { pointsGeo: new THREE.BufferGeometry(), hasSkin: false };
  }

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const na = new THREE.Vector3();
  const nb = new THREE.Vector3();
  const nc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  const cdf = new Float64Array(triCount);
  let totalArea = 0;

  for (let i = 0; i < triCount; i++) {
    const i0 = indexAttr ? indexAttr.getX(i * 3) : i * 3;
    const i1 = indexAttr ? indexAttr.getX(i * 3 + 1) : i * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(i * 3 + 2) : i * 3 + 2;

    a.fromBufferAttribute(posAttr, i0);
    b.fromBufferAttribute(posAttr, i1);
    c.fromBufferAttribute(posAttr, i2);

    ab.subVectors(b, a);
    ac.subVectors(c, a);
    cross.crossVectors(ab, ac);
    totalArea += 0.5 * cross.length();
    cdf[i] = totalArea;
  }

  if (totalArea <= 1e-8) {
    return { pointsGeo: new THREE.BufferGeometry(), hasSkin: false };
  }

  const rand = createSeededRandom(seed);
  const cellArea = spacing * spacing;
  const targetAccepted = Math.min(maxPoints, Math.max(160, Math.round((totalArea / cellArea) * 1.3)));
  const candidateDraws = Math.min(maxPoints * 4, targetAccepted * 3);

  const voxelSize = spacing * 0.88;
  const invVoxel = 1 / voxelSize;
  const occupied = new Set<string>();

  const outPositions: number[] = [];
  const outNormals: number[] = [];
  const outPhases: number[] = [];
  const outSkinIndices: number[] = [];
  const outSkinWeights: number[] = [];
  const boneWeightScratch = new Float32Array(DOT_MAX_BONES);

  const samplePos = new THREE.Vector3();
  const sampleNorm = new THREE.Vector3();

  for (let s = 0; s < candidateDraws; s++) {
    if (outPositions.length / 3 >= targetAccepted) break;

    const r = rand() * totalArea;
    let lo = 0;
    let hi = triCount - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < r) lo = mid + 1;
      else hi = mid;
    }

    const triIdx = lo;
    const i0 = indexAttr ? indexAttr.getX(triIdx * 3) : triIdx * 3;
    const i1 = indexAttr ? indexAttr.getX(triIdx * 3 + 1) : triIdx * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(triIdx * 3 + 2) : triIdx * 3 + 2;

    a.fromBufferAttribute(posAttr, i0);
    b.fromBufferAttribute(posAttr, i1);
    c.fromBufferAttribute(posAttr, i2);

    let u = rand();
    let v = rand();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;

    samplePos
      .set(0, 0, 0)
      .addScaledVector(a, w)
      .addScaledVector(b, u)
      .addScaledVector(c, v);

    const vx = Math.round(samplePos.x * invVoxel);
    const vy = Math.round(samplePos.y * invVoxel);
    const vz = Math.round(samplePos.z * invVoxel);
    const key = `${vx},${vy},${vz}`;
    if (occupied.has(key)) continue;
    occupied.add(key);

    if (normAttr) {
      na.fromBufferAttribute(normAttr, i0);
      nb.fromBufferAttribute(normAttr, i1);
      nc.fromBufferAttribute(normAttr, i2);
      sampleNorm
        .set(0, 0, 0)
        .addScaledVector(na, w)
        .addScaledVector(nb, u)
        .addScaledVector(nc, v)
        .normalize();
    } else {
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      sampleNorm.crossVectors(ab, ac).normalize();
    }

    outPositions.push(samplePos.x, samplePos.y, samplePos.z);
    outNormals.push(sampleNorm.x, sampleNorm.y, sampleNorm.z);
    outPhases.push(rand() * Math.PI * 2);

    if (hasSkin && skinIdxAttr && skinWgtAttr) {
      boneWeightScratch.fill(0);
      const triVerts = [
        { idx: i0, bw: w },
        { idx: i1, bw: u },
        { idx: i2, bw: v },
      ];
      for (const { idx, bw } of triVerts) {
        for (let k = 0; k < 4; k++) {
          const rawSlot = Math.round(skinIdxAttr.getComponent(idx, k));
          const bSlot = boneIndexRemap ? (boneIndexRemap.get(rawSlot) ?? 0) : rawSlot;
          const wt = skinWgtAttr.getComponent(idx, k) * bw;
          if (bSlot >= 0 && bSlot < DOT_MAX_BONES && wt > 1e-6) {
            boneWeightScratch[bSlot] += wt;
          }
        }
      }

      // Pick top 4 bone weights cleanly without allocating per-dot objects
      let idx0 = 0, idx1 = 0, idx2 = 0, idx3 = 0;
      let w0 = 0, w1 = 0, w2 = 0, w3 = 0;
      for (let bSlot = 0; bSlot < DOT_MAX_BONES; bSlot++) {
        const bw = boneWeightScratch[bSlot];
        if (bw <= 1e-6) continue;
        if (bw > w0) {
          w3 = w2; idx3 = idx2;
          w2 = w1; idx2 = idx1;
          w1 = w0; idx1 = idx0;
          w0 = bw; idx0 = bSlot;
        } else if (bw > w1) {
          w3 = w2; idx3 = idx2;
          w2 = w1; idx2 = idx1;
          w1 = bw; idx1 = bSlot;
        } else if (bw > w2) {
          w3 = w2; idx3 = idx2;
          w2 = bw; idx2 = bSlot;
        } else if (bw > w3) {
          w3 = bw; idx3 = bSlot;
        }
      }
      const sum = w0 + w1 + w2 + w3;
      if (sum > 1e-6) {
        const inv = 1 / sum;
        outSkinIndices.push(idx0, idx1, idx2, idx3);
        outSkinWeights.push(w0 * inv, w1 * inv, w2 * inv, w3 * inv);
      } else {
        outSkinIndices.push(0, 0, 0, 0);
        outSkinWeights.push(1, 0, 0, 0);
      }
    }
  }

  const pointsGeo = new THREE.BufferGeometry();
  pointsGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
  pointsGeo.setAttribute('normal', new THREE.Float32BufferAttribute(outNormals, 3));
  pointsGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(outPhases, 1));
  if (hasSkin) {
    pointsGeo.setAttribute('skinIndex', new THREE.Float32BufferAttribute(outSkinIndices, 4));
    pointsGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(outSkinWeights, 4));
  }
  // Generous sphere so deformed limb points never frustum-cull when arms reach out
  pointsGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.45);
  return { pointsGeo, hasSkin };
}

const SKIN_GLSL_CHUNK = /* glsl */ `
#ifdef USE_ARM_SKINNING
  attribute vec4 skinIndex;
  attribute vec4 skinWeight;
  uniform mat4 uBoneMatrices[${DOT_MAX_BONES}];
#endif
uniform vec3 uBindOffset;
`;

function buildSkinnedVertexSnippet(): string {
  return /* glsl */ `
    vec3 bindCharPos = position + uBindOffset;
    vec3 localPos = position;
    vec3 localNormal = normal;
    #ifdef USE_ARM_SKINNING
      mat4 skinMat =
        skinWeight.x * uBoneMatrices[int(skinIndex.x + 0.5)] +
        skinWeight.y * uBoneMatrices[int(skinIndex.y + 0.5)] +
        skinWeight.z * uBoneMatrices[int(skinIndex.z + 0.5)] +
        skinWeight.w * uBoneMatrices[int(skinIndex.w + 0.5)];
      vec3 deformedCharPos = (skinMat * vec4(bindCharPos, 1.0)).xyz;
      localPos = deformedCharPos - uBindOffset;
      localNormal = normalize(mat3(skinMat) * normal);
    #endif
  `;
}

/**
 * Dark obsidian core material placed on the underlying mesh so back-facing dots
 * are cleanly occluded while preserving exact mesh raycasting and subtle 3D rim contour.
 */
export function createOcclusionCoreMaterial(
  sharedUniforms: DotMatrixSharedUniforms,
  hasSkin = false,
  bindOffsetInCharSpace = new THREE.Vector3(0, 0, 0)
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: hasSkin ? { USE_ARM_SKINNING: 1 } : {},
    uniforms: {
      uTime: sharedUniforms.uTime,
      uCharRootInvMatrix: sharedUniforms.uCharRootInvMatrix,
      uRipples: sharedUniforms.uRipples,
      uRippleColors: sharedUniforms.uRippleColors,
      uRippleScales: sharedUniforms.uRippleScales,
      uBoneMatrices: sharedUniforms.uBoneMatrices,
      uBindOffset: { value: bindOffsetInCharSpace.clone() },
    },
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
    vertexShader: /* glsl */ `
      ${SKIN_GLSL_CHUNK}
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vCharPos;

      void main() {
        ${buildSkinnedVertexSnippet()}
        vNormalView = normalize(normalMatrix * localNormal);
        // Use characterRoot bind-pose coordinate for surface ripples so light travels with moved limbs and never bleeds across air
        vCharPos = bindCharPos;
        vec4 worldPos = modelMatrix * vec4(localPos, 1.0);
        vec4 mvPos = viewMatrix * worldPos;
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uRipples[4];
      uniform vec3 uRippleColors[4];
      uniform float uRippleScales[4];

      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vCharPos;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float rim = pow(1.0 - max(0.0, dot(N, V)), 2.8);
        float key = max(0.0, dot(N, normalize(vec3(0.45, 0.72, 0.55))));

        vec3 baseCore = vec3(0.032, 0.044, 0.07);
        vec3 rimTint = vec3(0.095, 0.135, 0.21);
        vec3 col = baseCore + rimTint * (rim * 0.68 + key * 0.2);

        // Localized soft inner glow matching surface starlight ripple
        for (int i = 0; i < 4; i++) {
          float s = max(0.28, uRippleScales[i]);
          float duration = mix(1.35, 2.05, clamp((s - 0.30) / 0.60, 0.0, 1.0));
          float age = uTime - uRipples[i].w;
          if (age >= 0.0 && age < duration) {
            float radius = age * (0.42 * s + 0.08);
            float ringW = 0.045 * s + 0.012;
            float dist = distance(vCharPos, uRipples[i].xyz);
            float ring = exp(-pow((dist - radius) / ringW, 2.0));
            float contact = exp(-dist * (22.0 / s)) * exp(-age * 2.8);
            float env = exp(-age * (2.2 / duration)) * smoothstep(0.0, 0.035, age) * smoothstep(duration, duration * 0.72, age);
            col += uRippleColors[i] * (ring * 0.15 + contact * 0.22) * env;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Shared Dot-Matrix ShaderMaterial used across the base body and every accessory slot.
 */
export function createDotMatrixPointsMaterial(
  sharedUniforms: DotMatrixSharedUniforms,
  tintColor: THREE.Color,
  dotSize = 7.4,
  hasSkin = false,
  bindOffsetInCharSpace = new THREE.Vector3(0, 0, 0)
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: hasSkin ? { USE_ARM_SKINNING: 1 } : {},
    uniforms: {
      uTime: sharedUniforms.uTime,
      uPixelRatio: sharedUniforms.uPixelRatio,
      uCharRootInvMatrix: sharedUniforms.uCharRootInvMatrix,
      uRipples: sharedUniforms.uRipples,
      uRippleColors: sharedUniforms.uRippleColors,
      uRippleScales: sharedUniforms.uRippleScales,
      uBoneMatrices: sharedUniforms.uBoneMatrices,
      uBindOffset: { value: bindOffsetInCharSpace.clone() },
      uTintColor: { value: tintColor },
      uDotSize: { value: dotSize },
    },
    side: THREE.FrontSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      ${SKIN_GLSL_CHUNK}

      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec4 uRipples[4];
      uniform vec3 uRippleColors[4];
      uniform float uRippleScales[4];
      uniform float uDotSize;

      varying float vShade;
      varying float vWaveEnergy;
      varying vec3 vWaveColor;
      varying float vFresnel;
      varying float vMicroSize;

      void main() {
        ${buildSkinnedVertexSnippet()}
        vec3 charPos = bindCharPos;

        float totalWave = 0.0;
        vec3 accumColor = vec3(0.0);
        float colorWeightSum = 0.0;

        for (int i = 0; i < 4; i++) {
          float s = max(0.28, uRippleScales[i]);
          float duration = mix(1.35, 2.05, clamp((s - 0.30) / 0.60, 0.0, 1.0));
          float age = uTime - uRipples[i].w;
          if (age >= 0.0 && age < duration) {
            float radius = age * (0.42 * s + 0.08);
            float ringW = 0.042 * s + 0.012;
            float dist = distance(charPos, uRipples[i].xyz);
            float softRing = exp(-pow((dist - radius) / ringW, 2.0));
            float contactBloom = exp(-dist * (22.0 / s)) * exp(-age * 2.9) * 1.18;
            float envelope = exp(-age * (2.2 / duration)) * smoothstep(0.0, 0.035, age) * smoothstep(duration, duration * 0.72, age);

            float e = (softRing * 0.9 + contactBloom) * envelope;
            totalWave += e;
            accumColor += uRippleColors[i] * e;
            colorWeightSum += e;
          }
        }

        totalWave = clamp(totalWave, 0.0, 1.35);
        vWaveEnergy = totalWave;
        vWaveColor = colorWeightSum > 0.001
          ? accumColor / colorWeightSum
          : vec3(0.88, 0.94, 1.0);

        // Keep stardust tightly hugging the deformed body/limb surface even during ripple swell
        float idleBreath = sin(uTime * 1.45 + aPhase + charPos.y * 2.8) * 0.5 + 0.5;
        vec3 displaced = localPos + localNormal * (0.0018 + totalWave * 0.0042);

        vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
        vec3 viewNormal = normalize(normalMatrix * localNormal);
        vec3 viewDir = normalize(-mvPosition.xyz);

        // Soft 3-point + grazing rim shading so torso & limbs retain clear 3D volume from 360°
        float keyLight = max(0.0, dot(viewNormal, normalize(vec3(0.45, 0.72, 0.65))));
        float fillLight = max(0.0, dot(viewNormal, normalize(vec3(-0.6, 0.25, 0.45)))) * 0.48;
        float backLight = max(0.0, dot(viewNormal, normalize(vec3(0.0, 0.5, -0.8)))) * 0.35;
        float rim = pow(1.0 - max(0.0, dot(viewNormal, viewDir)), 2.0);

        vFresnel = rim;
        vMicroSize = 0.86 + 0.28 * fract(sin(aPhase * 12.9898) * 43758.5453);
        vShade = clamp(0.28 + keyLight * 0.58 + fillLight + backLight + rim * 0.42 + idleBreath * 0.09, 0.22, 1.25);

        float sizeBoost = 1.0 + totalWave * 0.72;
        float perspectiveSize = (uDotSize * vMicroSize * sizeBoost * uPixelRatio) / max(0.55, -mvPosition.z);
        gl_PointSize = clamp(perspectiveSize, 1.4 * uPixelRatio, 16.0 * uPixelRatio);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTintColor;

      varying float vShade;
      varying float vWaveEnergy;
      varying vec3 vWaveColor;
      varying float vFresnel;

      void main() {
        vec2 cxy = gl_PointCoord - 0.5;
        float r = length(cxy);
        if (r > 0.5) discard;

        // Soft luminous stardust dot falloff
        float core = smoothstep(0.5, 0.14, r);
        float halo = smoothstep(0.5, 0.0, r) * 0.25;
        float disc = clamp(core + halo, 0.0, 1.0);

        vec3 baseCol = uTintColor * vShade + vec3(0.14, 0.2, 0.3) * vFresnel;
        vec3 warmPearl = vec3(0.98, 0.99, 1.0);
        vec3 waveCol = mix(vWaveColor, warmPearl, smoothstep(0.35, 1.1, vWaveEnergy));

        vec3 finalCol = mix(baseCol, waveCol, clamp(vWaveEnergy * 0.95, 0.0, 1.0));
        float alpha = disc * clamp(0.72 + vShade * 0.22 + vWaveEnergy * 0.35, 0.0, 1.0);

        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
  });
}

export interface AppliedDotLayerHandle {
  dispose: () => void;
  pointCount: number;
}

/**
 * Render-layer adapter: transforms ANY Three.js Group / GLB scene (base body or accessory)
 * into the unified 3D Dot-Matrix visual style while keeping meshes intact for raycasting
 * and inheriting skeletal arm skinning when skinIndex/skinWeight attributes are present.
 */
export function applyDotMatrixRenderLayer(
  targetGroup: THREE.Object3D,
  sharedUniforms: DotMatrixSharedUniforms,
  options: DotLayerOptions = {}
): AppliedDotLayerHandle {
  const spacing = options.spacing ?? 0.0112;
  const maxPointsPerMesh = options.maxPointsPerMesh ?? 18000;
  const dotSize = options.dotSize ?? 7.2;
  const tintColor = new THREE.Color(options.tintColor ?? '#cfdcf0');
  const bindOffset = options.bindOffsetInCharSpace ?? new THREE.Vector3(0, 0, 0);

  const createdMaterials: THREE.Material[] = [];
  const createdPointGeos: THREE.BufferGeometry[] = [];
  const createdPointObjects: Array<{ parent: THREE.Object3D; points: THREE.Points }> = [];
  const originalMaterials: THREE.Material[] = [];
  let pointCount = 0;

  const meshes: THREE.Mesh[] = [];
  targetGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.name !== 'DotMatrixOverlay') {
      meshes.push(obj as THREE.Mesh);
    }
  });

  // Share up to two material pairs (skinned vs unskinned) across the subtree
  let coreSkinnedMat: THREE.ShaderMaterial | null = null;
  let coreStaticMat: THREE.ShaderMaterial | null = null;
  let ptsSkinnedMat: THREE.ShaderMaterial | null = null;
  let ptsStaticMat: THREE.ShaderMaterial | null = null;

  for (const mesh of meshes) {
    if (Array.isArray(mesh.material)) {
      originalMaterials.push(...mesh.material);
    } else if (mesh.material) {
      originalMaterials.push(mesh.material);
    }

    const seed = hashString(mesh.name || mesh.uuid);
    const { pointsGeo: sampledGeo, hasSkin } = sampleUniformSurfaceDots(
      mesh.geometry,
      spacing,
      maxPointsPerMesh,
      seed,
      options.boneIndexRemap
    );

    let coreMat: THREE.ShaderMaterial;
    let pointsMat: THREE.ShaderMaterial;
    if (hasSkin) {
      if (!coreSkinnedMat) {
        coreSkinnedMat = createOcclusionCoreMaterial(sharedUniforms, true, bindOffset);
        createdMaterials.push(coreSkinnedMat);
      }
      if (!ptsSkinnedMat) {
        ptsSkinnedMat = createDotMatrixPointsMaterial(
          sharedUniforms,
          tintColor,
          dotSize,
          true,
          bindOffset
        );
        createdMaterials.push(ptsSkinnedMat);
      }
      coreMat = coreSkinnedMat;
      pointsMat = ptsSkinnedMat;
    } else {
      if (!coreStaticMat) {
        coreStaticMat = createOcclusionCoreMaterial(sharedUniforms, false, bindOffset);
        createdMaterials.push(coreStaticMat);
      }
      if (!ptsStaticMat) {
        ptsStaticMat = createDotMatrixPointsMaterial(
          sharedUniforms,
          tintColor,
          dotSize,
          false,
          bindOffset
        );
        createdMaterials.push(ptsStaticMat);
      }
      coreMat = coreStaticMat;
      pointsMat = ptsStaticMat;
    }

    mesh.material = coreMat;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    const attrCount = sampledGeo.attributes.position?.count ?? 0;

    if (attrCount > 0) {
      pointCount += attrCount;
      createdPointGeos.push(sampledGeo);

      const points = new THREE.Points(sampledGeo, pointsMat);
      points.name = 'DotMatrixOverlay';
      points.frustumCulled = false;
      // Disable raycasting on individual points so rays always hit the solid occlusion mesh cleanly
      points.raycast = () => {};
      mesh.add(points);
      createdPointObjects.push({ parent: mesh, points });
    } else {
      sampledGeo.dispose();
    }
  }

  for (const m of originalMaterials) {
    m.dispose();
  }

  return {
    pointCount,
    dispose: () => {
      for (const item of createdPointObjects) {
        item.parent.remove(item.points);
      }
      for (const geo of createdPointGeos) {
        geo.dispose();
      }
      for (const mat of createdMaterials) {
        mat.dispose();
      }
    },
  };
}


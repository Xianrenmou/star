import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ArrowLeft, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import {
  BODY_TYPE_LIST,
  BodyType,
  HAIR_ACCESSORIES,
  HairAccessoryId,
  RIG_SPEC,
  TOP_ACCESSORIES,
  TopAccessoryId,
  TOUCH_ZONE_META,
  TouchZoneId,
} from '../three/spec/rigSpec';
import {
  getModelIdForBodyType,
  getModelProfile,
  ModelProfileConfig,
} from '../three/models/modelRegistry';
import {
  AppliedDotLayerHandle,
  applyDotMatrixRenderLayer,
  createDotMatrixSharedUniforms,
  DotMatrixSharedUniforms,
} from '../three/materials/dotMatrixMaterial';
import {
  disposeObject3DTree,
  loadHairAsset,
  loadModelAssetByProfile,
  loadTopAsset,
} from '../three/models/glbPipeline';
import {
  ArmSide,
  buildArmRigFromProfile,
  CharacterArmRig,
  transformHitToBindPose,
} from '../three/kinematics/armRigAndIK';
import { HandActionCoordinator } from '../three/interaction/handActionCoordinator';
import {
  CharacterAction,
  parseAssistantReply,
  PREVIEW_TEST_REPLIES,
  RawAssistantReplyInput,
} from '../three/actions/characterActionParser';

export interface CharacterProfile {
  id: string;
  name: string;
  roleLabel: string;
  /** Explicit registered model profile ID (falls back to initialBodyType mapping when omitted) */
  modelId?: string;
  initialBodyType?: BodyType;
  initialHairId?: HairAccessoryId;
  initialTopId?: TopAccessoryId;
}

export interface BodyTouchEvent {
  zone: TouchZoneId;
  zoneLabel: string;
  bodyType: BodyType;
  modelId: string;
  localPoint: { x: number; y: number; z: number };
  worldPoint: { x: number; y: number; z: number };
  hairId: HairAccessoryId;
  topId: TopAccessoryId;
  timestamp: number;
}

export interface DotTouchPanelProps {
  character: CharacterProfile;
  onBack: () => void;
  onBodyTap?: (event: BodyTouchEvent) => void;
  onBodyTypeChange?: (bodyType: BodyType) => void;
  onAccessoryChange?: (slot: 'hair' | 'top', id: HairAccessoryId | TopAccessoryId) => void;
  /** Optional callback receiving stripped visible text whenever an assistant reply is parsed */
  onAssistantVisibleText?: (visibleText: string) => void;
}

export interface DotTouchPanelHandle {
  /**
   * [闲人机接入点]
   * 当宿主聊天收到 AI 回复时，调用此方法传入原始文本或 `{ text, action }` 对象。
   * 方法会自动剥离动作 JSON 并只返回可显示的纯文本，同时驱动或暂存手臂动作。
   */
  handleAssistantReply: (rawReply: RawAssistantReplyInput) => { visibleText: string };
  /** 直接派发已解析的动作指令 */
  applyCharacterAction: (action: CharacterAction) => void;
}

function detectWebGLSupport(): { supported: boolean; isSoftwareGl: boolean } {
  try {
    const probe = document.createElement('canvas');
    const gl =
      (probe.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probe.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      return { supported: false, isSoftwareGl: false };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: false };
  }
}

function resolveSocketNode(
  characterRoot: THREE.Group,
  socketName: string | undefined,
  fallbackOffset: THREE.Vector3
): { node: THREE.Object3D | null; offsetInCharSpace: THREE.Vector3 } {
  const node = socketName ? characterRoot.getObjectByName(socketName) ?? null : null;
  if (!node) {
    return { node: null, offsetInCharSpace: fallbackOffset.clone() };
  }
  const savedRotY = characterRoot.rotation.y;
  characterRoot.rotation.y = 0;
  characterRoot.updateMatrixWorld(true);
  const worldPos = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
  const offsetInCharSpace = characterRoot.worldToLocal(worldPos);
  characterRoot.rotation.y = savedRotY;
  characterRoot.updateMatrixWorld(true);
  return { node, offsetInCharSpace };
}

/**
 * Model-configured fallback ray-to-segment check using LIVE deformed arm joints.
 * Reads all segments and zone classification rules from `profile.touchConfig`.
 */
function findFallbackTouchHit(
  ray: THREE.Ray,
  cameraPos: THREE.Vector3,
  characterRoot: THREE.Group,
  profile: ModelProfileConfig,
  armRig: CharacterArmRig | null,
  boneMatrices: THREE.Matrix4[]
): { worldPoint: THREE.Vector3; restLocalPoint: THREE.Vector3; zone: TouchZoneId } | null {
  const localOrigin = characterRoot.worldToLocal(ray.origin.clone());
  const worldDirTarget = ray.origin.clone().add(ray.direction);
  const localDir = characterRoot.worldToLocal(worldDirTarget).sub(localOrigin).normalize();
  const localRay = new THREE.Ray(localOrigin, localDir);

  const liveL = armRig?.getLiveArmJointsLocal('left') ?? null;
  const liveR = armRig?.getLiveArmJointsLocal('right') ?? null;

  const targets: Array<{
    p0: THREE.Vector3;
    p1: THREE.Vector3;
    radius: number;
    boneSlot: number;
  }> = [];

  for (const seg of profile.touchConfig.fallbackSegments) {
    if (seg.kind === 'static' && seg.p0 && seg.p1) {
      targets.push({
        p0: seg.p0,
        p1: seg.p1,
        radius: seg.radius,
        boneSlot: armRig ? armRig.getBoneSlotForRole('torso') : 0,
      });
    } else if (seg.kind === 'arm_upper' && seg.side) {
      const live = seg.side === 'left' ? liveL : liveR;
      if (!live) continue;
      const role = seg.side === 'left' ? 'upper_arm_l' : 'upper_arm_r';
      targets.push({
        p0: live.shoulder,
        p1: live.shoulder.clone().lerp(live.elbow, 0.3),
        radius: seg.radius,
        boneSlot: armRig ? armRig.getBoneSlotForRole(role) : 0,
      });
    } else if (seg.kind === 'arm_hand' && seg.side) {
      const live = seg.side === 'left' ? liveL : liveR;
      if (!live) continue;
      const role = seg.side === 'left' ? 'hand_l' : 'hand_r';
      targets.push({
        p0: live.wrist,
        p1: live.handTip,
        radius: seg.radius,
        boneSlot: armRig ? armRig.getBoneSlotForRole(role) : 0,
      });
    }
  }

  const ptOnRay = new THREE.Vector3();
  const ptOnSeg = new THREE.Vector3();
  let bestDist = Infinity;
  let bestSegPt: THREE.Vector3 | null = null;
  let bestRayPt: THREE.Vector3 | null = null;
  let bestBoneSlot = 0;

  for (const t of targets) {
    const distSq = localRay.distanceSqToSegment(t.p0, t.p1, ptOnRay, ptOnSeg);
    const dist = Math.sqrt(distSq);
    if (dist <= t.radius && dist < bestDist) {
      bestDist = dist;
      bestSegPt = ptOnSeg.clone();
      bestRayPt = ptOnRay.clone();
      bestBoneSlot = t.boneSlot;
    }
  }

  if (!bestSegPt || !bestRayPt) return null;

  const boneMat = boneMatrices[bestBoneSlot];
  const invBone = boneMat ? boneMat.clone().invert() : new THREE.Matrix4();
  const restSegPt = bestSegPt.clone().applyMatrix4(invBone);
  const restRayPt = bestRayPt.clone().applyMatrix4(invBone);

  const surfaceRestLocal = profile.touchConfig.projectFallbackToSurface
    ? profile.touchConfig.projectFallbackToSurface(restSegPt, restRayPt)
    : restRayPt.clone();

  const localNormal = profile.touchConfig.computeFallbackNormal
    ? profile.touchConfig.computeFallbackNormal(surfaceRestLocal)
    : restRayPt.clone().sub(restSegPt).normalize();

  const camRestLocal = characterRoot.worldToLocal(cameraPos.clone()).applyMatrix4(invBone);
  const viewDirLocal = camRestLocal.sub(surfaceRestLocal).normalize();

  if (localNormal.dot(viewDirLocal) <= 0.0) {
    return null;
  }

  const zone = profile.touchConfig.classifyHit({
    restLocalPoint: surfaceRestLocal,
    restLocalNormal: localNormal,
    restViewDirLocal: viewDirLocal,
    accessorySlot: 'body',
  });

  const deformedSurfaceLocal = boneMat
    ? surfaceRestLocal.clone().applyMatrix4(boneMat)
    : surfaceRestLocal.clone();

  return {
    worldPoint: characterRoot.localToWorld(deformedSurfaceLocal),
    restLocalPoint: surfaceRestLocal,
    zone,
  };
}

function createFloorPlinth(): THREE.Group {
  const floorGroup = new THREE.Group();
  floorGroup.name = 'StudioFloorPlinth';

  const ringCount = 9;
  const positions: number[] = [];
  for (let r = 1; r <= ringCount; r++) {
    const radius = r * 0.072;
    const segments = 14 + r * 8;
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * radius, 0.001, Math.sin(a) * radius);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying float vDist;
      void main() {
        vDist = length(position.xz);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(4.2 / max(0.6, -mv.z), 1.4, 3.6);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vDist;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.15, d) * smoothstep(0.7, 0.12, vDist) * 0.36;
        gl_FragColor = vec4(0.45, 0.62, 0.85, alpha);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.raycast = () => {};
  floorGroup.add(points);
  return floorGroup;
}

export const DotTouchPanel = forwardRef<DotTouchPanelHandle, DotTouchPanelProps>(
  (
    {
      character,
      onBack,
      onBodyTap,
      onBodyTypeChange,
      onAccessoryChange,
      onAssistantVisibleText,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);

    const initialProfile =
      (character.modelId ? getModelProfile(character.modelId) : null) ??
      getModelProfile(getModelIdForBodyType(character.initialBodyType ?? 'male'));

    const [bodyType, setBodyType] = useState<BodyType>(
      initialProfile?.bodyType ?? character.initialBodyType ?? 'male'
    );
    const [modelId, setModelId] = useState<string>(
      initialProfile?.modelId ?? getModelIdForBodyType(character.initialBodyType ?? 'male')
    );
    const [hairId, setHairId] = useState<HairAccessoryId>(character.initialHairId ?? 'none');
    const [topId, setTopId] = useState<TopAccessoryId>(character.initialTopId ?? 'none');
    const [activeTab, setActiveTab] = useState<'hair' | 'top' | 'action'>('hair');
    const [dockCollapsed, setDockCollapsed] = useState(false);

    const [isLoadingModel, setIsLoadingModel] = useState(true);
    const [webglError, setWebglError] = useState<string | null>(null);
    const [lastTouchZone, setLastTouchZone] = useState<TouchZoneId | null>(null);
    const [statusNote, setStatusNote] = useState<string | null>(null);
    const [delayedTimerActive, setDelayedTimerActive] = useState(false);

    const bodyTypeRef = useRef(bodyType);
    const modelIdRef = useRef(modelId);
    const hairIdRef = useRef(hairId);
    const topIdRef = useRef(topId);
    bodyTypeRef.current = bodyType;
    modelIdRef.current = modelId;
    hairIdRef.current = hairId;
    topIdRef.current = topId;

    const onBodyTapRef = useRef(onBodyTap);
    onBodyTapRef.current = onBodyTap;
    const onAssistantVisibleTextRef = useRef(onAssistantVisibleText);
    onAssistantVisibleTextRef.current = onAssistantVisibleText;

    const touchLabelTimerRef = useRef<number | null>(null);
    const statusTimerRef = useRef<number | null>(null);
    const delayedActionTimerRef = useRef<number | null>(null);

    const showTransientStatus = useCallback((msg: string, ms = 2600) => {
      setStatusNote(msg);
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
      statusTimerRef.current = window.setTimeout(() => {
        setStatusNote(null);
      }, ms);
    }, []);

    const coordinatorRef = useRef<HandActionCoordinator>(new HandActionCoordinator());

    const sceneHandlesRef = useRef<{
      scene: THREE.Scene;
      profile: ModelProfileConfig;
      characterRoot: THREE.Group;
      armRig: CharacterArmRig | null;
      baseDotHandle: AppliedDotLayerHandle | null;
      sharedUniforms: DotMatrixSharedUniforms;
      hairSocket: THREE.Object3D | null;
      hairOffset: THREE.Vector3;
      topSocket: THREE.Object3D | null;
      topOffset: THREE.Vector3;
      hairGroup: THREE.Group | null;
      hairDotHandle: AppliedDotLayerHandle | null;
      topGroup: THREE.Group | null;
      topDotHandle: AppliedDotLayerHandle | null;
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      bodyToken: number;
      hairToken: number;
      topToken: number;
      resetCameraAnim: { active: boolean };
    } | null>(null);

    const applyCharacterAction = useCallback(
      (action: CharacterAction) => {
        const res = coordinatorRef.current.dispatchCharacterAction(action);
        if (res.statusMessage) {
          showTransientStatus(res.statusMessage, 2200);
        }
      },
      [showTransientStatus]
    );

    const handleAssistantReply = useCallback(
      (rawReply: RawAssistantReplyInput): { visibleText: string } => {
        const { visibleText, action } = parseAssistantReply(rawReply);
        if (visibleText) {
          onAssistantVisibleTextRef.current?.(visibleText);
        }
        if (action) {
          applyCharacterAction(action);
        }
        return { visibleText };
      },
      [applyCharacterAction]
    );

    useImperativeHandle(
      ref,
      () => ({
        handleAssistantReply,
        applyCharacterAction,
      }),
      [handleAssistantReply, applyCharacterAction]
    );

    const applyHairToScene = useCallback(async (nextHairId: HairAccessoryId) => {
      const runtime = sceneHandlesRef.current;
      if (!runtime || !runtime.hairSocket) return;

      const token = ++runtime.hairToken;
      const { group } = await loadHairAsset(nextHairId);

      if (!sceneHandlesRef.current || sceneHandlesRef.current.hairToken !== token) {
        if (group) disposeObject3DTree(group);
        return;
      }

      if (runtime.hairDotHandle) {
        runtime.hairDotHandle.dispose();
        runtime.hairDotHandle = null;
      }
      if (runtime.hairGroup) {
        runtime.hairSocket.remove(runtime.hairGroup);
        disposeObject3DTree(runtime.hairGroup);
        runtime.hairGroup = null;
      }

      if (group) {
        const handle = applyDotMatrixRenderLayer(group, runtime.sharedUniforms, {
          spacing: 0.0115,
          tintColor: '#b4c9e4',
          dotSize: 7.2,
          bindOffsetInCharSpace: runtime.hairOffset,
        });
        runtime.hairSocket.add(group);
        runtime.hairGroup = group;
        runtime.hairDotHandle = handle;
      }

      runtime.characterRoot.updateMatrixWorld(true);
    }, []);

    const applyTopToScene = useCallback(
      async (nextTopId: TopAccessoryId, targetBodyType: BodyType = bodyTypeRef.current) => {
        const runtime = sceneHandlesRef.current;
        if (!runtime || !runtime.topSocket) return;

        const token = ++runtime.topToken;
        const { group } = await loadTopAsset(nextTopId, targetBodyType);

        if (!sceneHandlesRef.current || sceneHandlesRef.current.topToken !== token) {
          if (group) disposeObject3DTree(group);
          return;
        }

        if (runtime.topDotHandle) {
          runtime.topDotHandle.dispose();
          runtime.topDotHandle = null;
        }
        if (runtime.topGroup) {
          runtime.topSocket.remove(runtime.topGroup);
          disposeObject3DTree(runtime.topGroup);
          runtime.topGroup = null;
        }

        if (group) {
          if (runtime.armRig) {
            const topMeshes: THREE.Mesh[] = [];
            group.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh && obj.name !== 'DotMatrixOverlay') {
                topMeshes.push(obj as THREE.Mesh);
              }
            });
            for (const m of topMeshes) {
              runtime.armRig.bindGarmentMesh(m, runtime.topOffset);
            }
          }
          const handle = applyDotMatrixRenderLayer(group, runtime.sharedUniforms, {
            spacing: 0.012,
            tintColor: '#bfd2ea',
            dotSize: 7.3,
            bindOffsetInCharSpace: runtime.topOffset,
            boneIndexRemap: runtime.armRig?.boneToUniformSlot,
          });
          runtime.topSocket.add(group);
          runtime.topGroup = group;
          runtime.topDotHandle = handle;
        }

        runtime.characterRoot.updateMatrixWorld(true);
      },
      []
    );

    const applyModelProfileToScene = useCallback(
      async (nextProfile: ModelProfileConfig) => {
        const runtime = sceneHandlesRef.current;
        if (!runtime) return;

        const token = ++runtime.bodyToken;
        const { group: nextBody } = await loadModelAssetByProfile(nextProfile);

        if (!sceneHandlesRef.current || sceneHandlesRef.current.bodyToken !== token) {
          disposeObject3DTree(nextBody);
          return;
        }

        const preservedHairGroup = runtime.hairGroup;
        if (preservedHairGroup && runtime.hairSocket) {
          runtime.hairSocket.remove(preservedHairGroup);
        }
        if (runtime.topDotHandle) {
          runtime.topDotHandle.dispose();
          runtime.topDotHandle = null;
        }
        if (runtime.topGroup && runtime.topSocket) {
          runtime.topSocket.remove(runtime.topGroup);
          disposeObject3DTree(runtime.topGroup);
          runtime.topGroup = null;
        }

        const oldRoot = runtime.characterRoot;
        const prevRotY = oldRoot.rotation.y;
        runtime.baseDotHandle?.dispose();
        runtime.scene.remove(oldRoot);
        disposeObject3DTree(oldRoot);

        // Bind skeletal rig strictly from this model's ModelProfileConfig
        const nextArmRig = buildArmRigFromProfile(nextBody, nextProfile);
        coordinatorRef.current.attachAdapter(nextArmRig);
        nextArmRig.syncSkeletonUniforms(runtime.sharedUniforms.uBoneMatrices.value);

        const nextBaseHandle = applyDotMatrixRenderLayer(nextBody, runtime.sharedUniforms, {
          spacing: 0.0112,
          maxPointsPerMesh: 18000,
          tintColor: '#cfdcf0',
          dotSize: 7.2,
          boneIndexRemap: nextArmRig.boneToUniformSlot,
        });
        nextBody.rotation.y = prevRotY;
        runtime.scene.add(nextBody);

        const hairSocketRes = resolveSocketNode(
          nextBody,
          nextProfile.boneMap.hairSocket,
          nextProfile.sockets.hairOffsetInCharSpace
        );
        const topSocketRes = resolveSocketNode(
          nextBody,
          nextProfile.boneMap.topSocket,
          nextProfile.sockets.topOffsetInCharSpace
        );

        runtime.profile = nextProfile;
        runtime.characterRoot = nextBody;
        runtime.armRig = nextArmRig;
        runtime.baseDotHandle = nextBaseHandle;
        runtime.hairSocket = hairSocketRes.node;
        runtime.hairOffset = hairSocketRes.offsetInCharSpace;
        runtime.topSocket = topSocketRes.node;
        runtime.topOffset = topSocketRes.offsetInCharSpace;

        if (nextArmRig.supportedHands.length === 1) {
          const onlySide = nextArmRig.supportedHands[0] === 'left' ? '左手' : '右手';
          showTransientStatus(`当前模型缺另侧骨骼，已切换为${onlySide}单手小样`, 2400);
        }

        if (preservedHairGroup && hairSocketRes.node) {
          hairSocketRes.node.add(preservedHairGroup);
        }

        await applyTopToScene(topIdRef.current, nextProfile.bodyType);
        if (!sceneHandlesRef.current || sceneHandlesRef.current.bodyToken !== token) return;

        nextBody.updateMatrixWorld(true);
        runtime.sharedUniforms.uCharRootInvMatrix.value.copy(nextBody.matrixWorld).invert();
      },
      [applyTopToScene, showTransientStatus]
    );

    const handleSelectBodyType = useCallback(
      (nextType: BodyType) => {
        if (nextType === bodyTypeRef.current) return;
        const nextProfile = getModelProfile(getModelIdForBodyType(nextType));
        if (!nextProfile) return;

        setBodyType(nextType);
        setModelId(nextProfile.modelId);
        setLastTouchZone(null);
        try {
          window.localStorage.setItem('stardust_body_type_v1', nextType);
        } catch {
          // Ignore storage errors
        }
        onBodyTypeChange?.(nextType);
        void applyModelProfileToScene(nextProfile);
      },
      [applyModelProfileToScene, onBodyTypeChange]
    );

    const handleSelectHair = useCallback(
      (id: HairAccessoryId) => {
        setHairId(id);
        onAccessoryChange?.('hair', id);
        void applyHairToScene(id);
      },
      [applyHairToScene, onAccessoryChange]
    );

    const handleSelectTop = useCallback(
      (id: TopAccessoryId) => {
        setTopId(id);
        onAccessoryChange?.('top', id);
        void applyTopToScene(id, bodyTypeRef.current);
      },
      [applyTopToScene, onAccessoryChange]
    );

    const handleResetCamera = useCallback(() => {
      const runtime = sceneHandlesRef.current;
      if (!runtime) return;
      runtime.resetCameraAnim.active = true;
    }, []);

    const triggerPreviewAction = useCallback(
      (presetKey: keyof typeof PREVIEW_TEST_REPLIES) => {
        const preset = PREVIEW_TEST_REPLIES[presetKey];
        if (presetKey === 'delayedRightReach') {
          if (delayedActionTimerRef.current !== null) {
            window.clearTimeout(delayedActionTimerRef.current);
          }
          setDelayedTimerActive(true);
          showTransientStatus('已预约 2.2 秒后发送指令，现在可按住右手拖动测试', 2300);
          delayedActionTimerRef.current = window.setTimeout(() => {
            setDelayedTimerActive(false);
            const { visibleText } = handleAssistantReply(preset.rawReply);
            if (visibleText) {
              showTransientStatus(visibleText, 2800);
            }
          }, 2200);
          return;
        }
        const { visibleText } = handleAssistantReply(preset.rawReply);
        showTransientStatus(visibleText || preset.statusText, 2600);
      },
      [handleAssistantReply, showTransientStatus]
    );

    // Main WebGL mount & full lifecycle cleanup
    useEffect(() => {
      const mountEl = containerRef.current;
      if (!mountEl) return;

      const resolvedModelId = modelIdRef.current;
      const bootProfile = getModelProfile(resolvedModelId);
      if (!bootProfile) {
        setWebglError(`未找到模型配置 (${resolvedModelId})，暂不支持直接载入未配置的 GLB。`);
        setIsLoadingModel(false);
        return;
      }

      const { supported, isSoftwareGl } = detectWebGLSupport();
      if (!supported) {
        setWebglError('当前设备暂无可用的 3D 渲染（WebGL），请检查硬件加速或更换浏览器后重试。');
        setIsLoadingModel(false);
        return;
      }

      let disposed = false;
      let rafId = 0;
      let timeoutId = 0;

      const width = Math.max(1, mountEl.clientWidth);
      const height = Math.max(1, mountEl.clientHeight);
      const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          alpha: true,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglError('3D 渲染器初始化失败，请刷新页面或检查浏览器 WebGL 支持。');
        setIsLoadingModel(false);
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      mountEl.appendChild(renderer.domElement);

      const scene = new THREE.Scene();

      const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 30);
      camera.position.copy(RIG_SPEC.defaultCameraPos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(RIG_SPEC.cameraTarget);
      controls.enableRotate = true;
      controls.enableZoom = true;
      controls.enablePan = false;
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.rotateSpeed = 0.78;
      controls.zoomSpeed = 0.9;
      controls.minDistance = 1.15;
      controls.maxDistance = 4.2;
      controls.minPolarAngle = 0.25;
      controls.maxPolarAngle = Math.PI * 0.56;
      controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      controls.update();

      const resetCameraAnim = { active: false };
      const onControlsStart = () => {
        resetCameraAnim.active = false;
      };
      controls.addEventListener('start', onControlsStart);

      const floorPlinth = createFloorPlinth();
      scene.add(floorPlinth);

      const sharedUniforms = createDotMatrixSharedUniforms(pixelRatio);

      // ── Touch / Hand-Holding / Pointer Gesture Arbiter (GLB-agnostic) ──
      const activePointers = new Map<
        number,
        { startX: number; startY: number; maxMovePx: number; downTime: number }
      >();
      let hadMultiTouchInSession = false;
      let sessionCancelled = false;
      let rippleCursor = 0;

      interface HandPressSession {
        pointerId: number;
        side: ArmSide;
        dragPlane: THREE.Plane;
        grabOffsetWorld: THREE.Vector3;
        startedDragging: boolean;
      }
      let pressedHand: HandPressSession | null = null;

      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const tmpPlaneHit = new THREE.Vector3();
      const clock = new THREE.Clock();

      const triggerRippleAt = (
        worldPoint: THREE.Vector3,
        restLocalPoint: THREE.Vector3,
        zone: TouchZoneId
      ) => {
        const runtime = sceneHandlesRef.current;
        if (!runtime) return;

        const idx = rippleCursor % 4;
        rippleCursor++;

        const elapsed = clock.getElapsedTime();
        sharedUniforms.uRipples.value[idx].set(
          restLocalPoint.x,
          restLocalPoint.y,
          restLocalPoint.z,
          elapsed
        );
        sharedUniforms.uRippleColors.value[idx].set(TOUCH_ZONE_META[zone].accentHex);
        sharedUniforms.uRippleScales.value[idx] = TOUCH_ZONE_META[zone].rippleScale;

        setLastTouchZone(zone);
        if (touchLabelTimerRef.current !== null) {
          window.clearTimeout(touchLabelTimerRef.current);
        }
        touchLabelTimerRef.current = window.setTimeout(() => {
          setLastTouchZone(null);
        }, 2200);

        try {
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(10);
          }
        } catch {
          // Ignore unsupported vibration calls
        }

        const deformedLocal = runtime.characterRoot.worldToLocal(worldPoint.clone());
        onBodyTapRef.current?.({
          zone,
          zoneLabel: TOUCH_ZONE_META[zone].label,
          bodyType: runtime.profile.bodyType,
          modelId: runtime.profile.modelId,
          localPoint: {
            x: Number(deformedLocal.x.toFixed(3)),
            y: Number(deformedLocal.y.toFixed(3)),
            z: Number(deformedLocal.z.toFixed(3)),
          },
          worldPoint: {
            x: Number(worldPoint.x.toFixed(3)),
            y: Number(worldPoint.y.toFixed(3)),
            z: Number(worldPoint.z.toFixed(3)),
          },
          hairId: hairIdRef.current,
          topId: topIdRef.current,
          timestamp: Date.now(),
        });
      };

      const normalMatrix = new THREE.Matrix3();
      const rootWorldQuat = new THREE.Quaternion();

      const raycastCharacter = (
        clientX: number,
        clientY: number
      ): {
        worldPoint: THREE.Vector3;
        restLocalPoint: THREE.Vector3;
        zone: TouchZoneId;
      } | null => {
        const runtime = sceneHandlesRef.current;
        if (!runtime) return null;

        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;

        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

        runtime.characterRoot.updateMatrixWorld(true);
        raycaster.setFromCamera(pointerNdc, camera);

        const hits = raycaster.intersectObject(runtime.characterRoot, true);
        if (hits.length > 0) {
          const hit = hits[0];
          if (!hit.face) return null;

          normalMatrix.getNormalMatrix(hit.object.matrixWorld);
          const worldNormal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
          const hitDeformedLocal = runtime.characterRoot.worldToLocal(hit.point.clone());

          runtime.characterRoot.getWorldQuaternion(rootWorldQuat);
          const rootInvQuat = rootWorldQuat.clone().invert();
          const localNormal = worldNormal.clone().applyQuaternion(rootInvQuat).normalize();
          const camLocal = runtime.characterRoot.worldToLocal(camera.position.clone());
          const viewDirLocal = camLocal.sub(hitDeformedLocal).normalize();

          if (localNormal.dot(viewDirLocal) <= 0.01) {
            return null;
          }

          const restPoint = hitDeformedLocal.clone();
          const restNormal = localNormal.clone();
          const restViewDir = viewDirLocal.clone();

          if ((hit.object as THREE.SkinnedMesh).isSkinnedMesh) {
            transformHitToBindPose(
              hit,
              runtime.characterRoot,
              runtime.sharedUniforms.uBoneMatrices.value,
              restPoint,
              restNormal,
              restViewDir,
              runtime.armRig?.boneToUniformSlot
            );
          } else if (hit.object.userData?.accessorySlot === 'hair') {
            restPoint.add(runtime.hairOffset);
          } else if (hit.object.userData?.accessorySlot === 'top') {
            restPoint.add(runtime.topOffset);
          }

          const zone = runtime.profile.touchConfig.classifyHit({
            restLocalPoint: restPoint,
            restLocalNormal: restNormal,
            restViewDirLocal: restViewDir,
            hitZoneHint: hit.object.userData?.zoneHint as string | undefined,
            accessorySlot: hit.object.userData?.accessorySlot as 'body' | 'hair' | 'top' | undefined,
            meshName: hit.object.name,
          });

          return {
            worldPoint: hit.point.clone(),
            restLocalPoint: restPoint,
            zone,
          };
        }

        return findFallbackTouchHit(
          raycaster.ray,
          camera.position,
          runtime.characterRoot,
          runtime.profile,
          runtime.armRig,
          runtime.sharedUniforms.uBoneMatrices.value
        );
      };

      const finishHandDragSession = (flushPendingAi: boolean) => {
        if (!pressedHand) return;
        const side = pressedHand.side;
        const res = coordinatorRef.current.endHandDrag(side, flushPendingAi);
        if (res?.statusMessage) {
          showTransientStatus(res.statusMessage, 2200);
        }
        pressedHand = null;
        controls.enabled = true;
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;

        if (activePointers.size === 0) {
          hadMultiTouchInSession = false;
          sessionCancelled = false;
        }
        activePointers.set(e.pointerId, {
          startX: e.clientX,
          startY: e.clientY,
          maxMovePx: 0,
          downTime: performance.now(),
        });

        if (activePointers.size >= 2) {
          hadMultiTouchInSession = true;
          if (pressedHand) {
            finishHandDragSession(false);
          }
          controls.enabled = true;
          return;
        }

        // Determine grabbable hand strictly via current model's touchConfig + coordinator capability
        const hitInfo = raycastCharacter(e.clientX, e.clientY);
        const runtime = sceneHandlesRef.current;
        const grabSide = hitInfo && runtime ? runtime.profile.touchConfig.grabbableZones[hitInfo.zone] : undefined;

        if (
          hitInfo &&
          runtime &&
          grabSide &&
          coordinatorRef.current.canGrabHand(grabSide)
        ) {
          const liveWrist = runtime.armRig?.getLiveWristLocal(grabSide);
          if (liveWrist) {
            const wristWorld = runtime.characterRoot.localToWorld(liveWrist.clone());
            const camDir = new THREE.Vector3();
            camera.getWorldDirection(camDir);
            const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
              camDir.negate(),
              hitInfo.worldPoint
            );
            const grabOffsetWorld = wristWorld.sub(hitInfo.worldPoint);

            controls.enabled = false;
            pressedHand = {
              pointerId: e.pointerId,
              side: grabSide,
              dragPlane,
              grabOffsetWorld,
              startedDragging: false,
            };
            return;
          }
        }

        pressedHand = null;
        controls.enabled = true;
      };

      const onPointerMove = (e: PointerEvent) => {
        const entry = activePointers.get(e.pointerId);
        if (!entry) return;
        const dist = Math.hypot(e.clientX - entry.startX, e.clientY - entry.startY);
        if (dist > entry.maxMovePx) {
          entry.maxMovePx = dist;
        }

        const runtime = sceneHandlesRef.current;
        if (
          pressedHand &&
          pressedHand.pointerId === e.pointerId &&
          !hadMultiTouchInSession &&
          !sessionCancelled &&
          runtime
        ) {
          if (!pressedHand.startedDragging) {
            if (dist <= 8) return;
            if (!coordinatorRef.current.beginHandDrag(pressedHand.side)) {
              pressedHand = null;
              controls.enabled = true;
              return;
            }
            pressedHand.startedDragging = true;
            showTransientStatus(
              pressedHand.side === 'left' ? '牵着左手' : '牵着右手',
              1400
            );
            try {
              if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                navigator.vibrate(8);
              }
            } catch {
              // Ignore vibration errors
            }
          }

          const rect = renderer.domElement.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(pressedHand.dragPlane, tmpPlaneHit)) {
            const desiredWristWorld = tmpPlaneHit.clone().add(pressedHand.grabOffsetWorld);
            runtime.characterRoot.updateMatrixWorld(true);
            const desiredWristLocal = runtime.characterRoot.worldToLocal(desiredWristWorld);
            coordinatorRef.current.updateHandDragTarget(pressedHand.side, desiredWristLocal);
          }
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const entry = activePointers.get(e.pointerId);
        activePointers.delete(e.pointerId);

        if (!entry) return;
        const dist = Math.hypot(e.clientX - entry.startX, e.clientY - entry.startY);
        const maxMove = Math.max(entry.maxMovePx, dist);
        const duration = performance.now() - entry.downTime;

        const wasDraggingHand =
          pressedHand && pressedHand.pointerId === e.pointerId && pressedHand.startedDragging;

        if (pressedHand && pressedHand.pointerId === e.pointerId) {
          finishHandDragSession(true);
        }

        const isCleanSingleTap =
          !wasDraggingHand &&
          !sessionCancelled &&
          !hadMultiTouchInSession &&
          activePointers.size === 0 &&
          maxMove <= 10 &&
          duration <= 320;

        if (isCleanSingleTap) {
          const hitInfo = raycastCharacter(e.clientX, e.clientY);
          if (hitInfo) {
            triggerRippleAt(hitInfo.worldPoint, hitInfo.restLocalPoint, hitInfo.zone);
          }
        }

        if (activePointers.size === 0) {
          hadMultiTouchInSession = false;
          sessionCancelled = false;
          controls.enabled = true;
        }
      };

      const onPointerCancel = (e: PointerEvent) => {
        activePointers.delete(e.pointerId);
        sessionCancelled = true;
        if (pressedHand && pressedHand.pointerId === e.pointerId) {
          finishHandDragSession(true);
        }
        if (activePointers.size === 0) {
          hadMultiTouchInSession = false;
          controls.enabled = true;
        }
      };

      const canvasEl = renderer.domElement;
      canvasEl.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp, { passive: true });
      window.addEventListener('pointercancel', onPointerCancel, { passive: true });

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setWebglError('3D 渲染上下文已中断，请返回重试或刷新页面。');
      };
      const onContextRestored = () => {
        setWebglError(null);
      };
      canvasEl.addEventListener('webglcontextlost', onContextLost);
      canvasEl.addEventListener('webglcontextrestored', onContextRestored);

      const onResize = () => {
        if (!mountEl || disposed) return;
        const w = Math.max(1, mountEl.clientWidth);
        const h = Math.max(1, mountEl.clientHeight);
        const pr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(pr);
        renderer.setSize(w, h);
        sharedUniforms.uPixelRatio.value = pr;
      };
      window.addEventListener('resize', onResize);

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              timeoutId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              timeoutId = window.setTimeout(cb, 80);
            }
          };
          timeoutId = window.setTimeout(poll, 5);
        } else {
          timeoutId = window.setTimeout(cb, 80);
        }
      };

      const tick = () => {
        if (disposed) return;

        const delta = Math.min(clock.getDelta(), 0.05);
        const elapsed = clock.elapsedTime;
        sharedUniforms.uTime.value = elapsed;

        const runtime = sceneHandlesRef.current;
        if (runtime) {
          runtime.characterRoot.rotation.y = Math.sin(elapsed * 0.45) * 0.014;

          coordinatorRef.current.step(delta);
          runtime.armRig?.syncSkeletonUniforms(runtime.sharedUniforms.uBoneMatrices.value);

          if (runtime.resetCameraAnim.active) {
            const factor = 1 - Math.exp(-8 * delta);
            camera.position.lerp(RIG_SPEC.defaultCameraPos, factor);
            controls.target.lerp(RIG_SPEC.cameraTarget, factor);
            if (
              camera.position.distanceTo(RIG_SPEC.defaultCameraPos) < 0.005 &&
              controls.target.distanceTo(RIG_SPEC.cameraTarget) < 0.005
            ) {
              camera.position.copy(RIG_SPEC.defaultCameraPos);
              controls.target.copy(RIG_SPEC.cameraTarget);
              runtime.resetCameraAnim.active = false;
            }
          }

          runtime.characterRoot.updateMatrixWorld(true);
          sharedUniforms.uCharRootInvMatrix.value.copy(runtime.characterRoot.matrixWorld).invert();
        }

        controls.update();
        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          rafId = window.requestAnimationFrame(tick);
        }
      };

      // Load Initial Model Profile + Rig + Accessories
      (async () => {
        try {
          const { group: bodyGroup } = await loadModelAssetByProfile(bootProfile);
          if (disposed) {
            disposeObject3DTree(bodyGroup);
            return;
          }

          const armRig = buildArmRigFromProfile(bodyGroup, bootProfile);
          coordinatorRef.current.attachAdapter(armRig);
          armRig.syncSkeletonUniforms(sharedUniforms.uBoneMatrices.value);

          const initialBaseDotHandle = applyDotMatrixRenderLayer(bodyGroup, sharedUniforms, {
            spacing: 0.0112,
            maxPointsPerMesh: 18000,
            tintColor: '#cfdcf0',
            dotSize: 7.2,
            boneIndexRemap: armRig.boneToUniformSlot,
          });
          scene.add(bodyGroup);

          const hairSocketRes = resolveSocketNode(
            bodyGroup,
            bootProfile.boneMap.hairSocket,
            bootProfile.sockets.hairOffsetInCharSpace
          );
          const topSocketRes = resolveSocketNode(
            bodyGroup,
            bootProfile.boneMap.topSocket,
            bootProfile.sockets.topOffsetInCharSpace
          );

          sceneHandlesRef.current = {
            scene,
            profile: bootProfile,
            characterRoot: bodyGroup,
            armRig,
            baseDotHandle: initialBaseDotHandle,
            sharedUniforms,
            hairSocket: hairSocketRes.node,
            hairOffset: hairSocketRes.offsetInCharSpace,
            topSocket: topSocketRes.node,
            topOffset: topSocketRes.offsetInCharSpace,
            hairGroup: null,
            hairDotHandle: null,
            topGroup: null,
            topDotHandle: null,
            camera,
            controls,
            bodyToken: 0,
            hairToken: 0,
            topToken: 0,
            resetCameraAnim,
          };

          if (armRig.supportedHands.length === 1) {
            const onlySide = armRig.supportedHands[0] === 'left' ? '左手' : '右手';
            showTransientStatus(`当前模型缺另侧骨骼，已切换为${onlySide}单手小样`, 2400);
          }

          await Promise.all([
            applyHairToScene(hairIdRef.current),
            applyTopToScene(topIdRef.current, bootProfile.bodyType),
          ]);

          if (disposed) return;

          bodyGroup.updateMatrixWorld(true);
          sharedUniforms.uCharRootInvMatrix.value.copy(bodyGroup.matrixWorld).invert();

          if (!isSoftwareGl) {
            renderer.compile(scene, camera);
          }

          setIsLoadingModel(false);
          tick();
        } catch {
          if (!disposed) {
            setWebglError('3D 模型加载失败，请返回重试。');
            setIsLoadingModel(false);
          }
        }
      })();

      return () => {
        disposed = true;
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(timeoutId);
        if (touchLabelTimerRef.current !== null) {
          window.clearTimeout(touchLabelTimerRef.current);
        }
        if (statusTimerRef.current !== null) {
          window.clearTimeout(statusTimerRef.current);
        }
        if (delayedActionTimerRef.current !== null) {
          window.clearTimeout(delayedActionTimerRef.current);
        }

        controls.removeEventListener('start', onControlsStart);
        controls.dispose();

        canvasEl.removeEventListener('pointerdown', onPointerDown, { capture: true });
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        canvasEl.removeEventListener('webglcontextlost', onContextLost);
        canvasEl.removeEventListener('webglcontextrestored', onContextRestored);
        window.removeEventListener('resize', onResize);

        const runtime = sceneHandlesRef.current;
        if (runtime) {
          runtime.bodyToken++;
          runtime.hairToken++;
          runtime.topToken++;
          runtime.hairDotHandle?.dispose();
          runtime.topDotHandle?.dispose();
          runtime.baseDotHandle?.dispose();
          if (runtime.hairGroup) disposeObject3DTree(runtime.hairGroup);
          if (runtime.topGroup) disposeObject3DTree(runtime.topGroup);
          scene.remove(runtime.characterRoot);
          disposeObject3DTree(runtime.characterRoot);
          sceneHandlesRef.current = null;
        }

        scene.remove(floorPlinth);
        disposeObject3DTree(floorPlinth);

        renderer.dispose();
        if (canvasEl.parentNode === mountEl) {
          mountEl.removeChild(canvasEl);
        }
      };
    }, [applyHairToScene, applyTopToScene, showTransientStatus]);

    const activeZoneMeta = lastTouchZone ? TOUCH_ZONE_META[lastTouchZone] : null;
    const activeHairLabel = HAIR_ACCESSORIES.find((h) => h.id === hairId)?.label ?? '';
    const activeTopLabel = TOP_ACCESSORIES.find((t) => t.id === topId)?.label ?? '';

    const subtitleText =
      statusNote ??
      (activeZoneMeta ? `轻触 · ${activeZoneMeta.label}` : character.roleLabel);

    return (
      <div
        className="relative w-full h-[100dvh] overflow-hidden select-none"
        style={{
          background:
            'radial-gradient(circle at 50% 38%, #121a2b 0%, #0a0e18 58%, #06080e 100%)',
        }}
      >
        <div ref={containerRef} className="absolute inset-0 w-full h-full touch-none" />

        <header className="relative z-10 flex items-center justify-between px-3 pt-safe pb-2 pointer-events-none">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回"
            className="pointer-events-auto min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl bg-[#0e1421]/90 border border-white/10 text-slate-200 hover:text-white active:scale-[0.97] transition-transform text-sm font-medium"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">返回</span>
          </button>

          <div className="pointer-events-none flex flex-col items-center text-center px-2 min-w-0">
            <span className="text-sm font-semibold tracking-tight text-slate-100 truncate">
              {character.name}
            </span>
            <span className="text-xs text-slate-400 truncate">{subtitleText}</span>
          </div>

          <button
            type="button"
            onClick={handleResetCamera}
            aria-label="重置视角"
            title="重置视角"
            className="pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#0e1421]/90 border border-white/10 text-slate-300 hover:text-white active:scale-[0.97] transition-transform"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </header>

        {isLoadingModel && !webglError && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none">
            <div className="px-5 py-3 rounded-2xl bg-[#0e1421]/95 border border-white/10 text-sm text-slate-200">
              正在加载 3D 点阵模型…
            </div>
          </div>
        )}

        {webglError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center px-6">
            <div className="max-w-sm w-full rounded-2xl bg-[#0e1421] border border-white/10 p-6 text-center space-y-4">
              <h2 className="text-base font-semibold text-slate-100">无法启动 3D 预览</h2>
              <p className="text-sm text-slate-400 leading-relaxed">{webglError}</p>
              <button
                type="button"
                onClick={onBack}
                className="w-full min-h-[44px] rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm active:scale-[0.98] transition-transform"
              >
                返回入口
              </button>
            </div>
          </div>
        )}

        {!webglError && (
          <div className="fixed bottom-0 left-0 right-0 z-10 flex flex-col items-center px-3 pb-safe pointer-events-none">
            <div className="w-full max-w-md pointer-events-auto rounded-2xl bg-[#0d1320]/95 border border-white/10 shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-2 py-1.5 border-b border-white/8">
                <div className="grid grid-cols-2 gap-1.5 flex-1">
                  {BODY_TYPE_LIST.map((tmpl) => {
                    const selected = bodyType === tmpl.id;
                    return (
                      <button
                        key={tmpl.id}
                        type="button"
                        onClick={() => handleSelectBodyType(tmpl.id)}
                        className={`min-h-[38px] px-3 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                          selected
                            ? 'bg-sky-400 text-slate-950 font-semibold'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {tmpl.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setDockCollapsed((v) => !v)}
                  aria-label={dockCollapsed ? '展开配件面板' : '收起配件面板'}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100"
                >
                  {dockCollapsed ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              </div>

              {!dockCollapsed && (
                <div className="p-2 space-y-2">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setActiveTab('hair')}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        activeTab === 'hair'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      发型 · {activeHairLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('top')}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        activeTab === 'top'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      上衣 · {activeTopLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('action')}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        activeTab === 'action'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      测试动作
                    </button>
                  </div>

                  {activeTab === 'hair' && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {HAIR_ACCESSORIES.map((item) => {
                        const selected = hairId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectHair(item.id as HairAccessoryId)}
                            className={`min-h-[44px] px-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                              selected
                                ? 'bg-sky-400 text-slate-950 font-semibold'
                                : 'bg-white/5 text-slate-300 hover:bg-white/10'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeTab === 'top' && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {TOP_ACCESSORIES.map((item) => {
                        const selected = topId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectTop(item.id as TopAccessoryId)}
                            className={`min-h-[44px] px-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                              selected
                                ? 'bg-sky-400 text-slate-950 font-semibold'
                                : 'bg-white/5 text-slate-300 hover:bg-white/10'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeTab === 'action' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => triggerPreviewAction('reachRight')}
                        className="min-h-[44px] px-2 rounded-xl text-xs font-medium whitespace-nowrap bg-white/10 text-slate-100 hover:bg-sky-400 hover:text-slate-950 transition-colors"
                      >
                        {PREVIEW_TEST_REPLIES.reachRight.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerPreviewAction('reachNewTarget')}
                        className="min-h-[44px] px-2 rounded-xl text-xs font-medium whitespace-nowrap bg-white/10 text-slate-100 hover:bg-sky-400 hover:text-slate-950 transition-colors"
                      >
                        {PREVIEW_TEST_REPLIES.reachNewTarget.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerPreviewAction('relaxHands')}
                        className="min-h-[44px] px-2 rounded-xl text-xs font-medium whitespace-nowrap bg-white/5 text-slate-300 hover:bg-white/15 transition-colors"
                      >
                        {PREVIEW_TEST_REPLIES.relaxHands.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerPreviewAction('delayedRightReach')}
                        className={`min-h-[44px] px-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                          delayedTimerActive
                            ? 'bg-sky-400/25 text-sky-200 border border-sky-400/40'
                            : 'bg-white/5 text-slate-300 hover:bg-white/15'
                        }`}
                      >
                        {delayedTimerActive
                          ? '待执行（快按住右手）'
                          : PREVIEW_TEST_REPLIES.delayedRightReach.label}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);

DotTouchPanel.displayName = 'DotTouchPanel';

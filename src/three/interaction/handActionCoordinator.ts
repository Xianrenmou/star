import * as THREE from 'three';
import {
  ActiveHandAction,
  ArmSide,
  CharacterAction,
  resolveReachTargetToCharLocal,
} from '../actions/characterActionParser';

/**
 * Pure capability & target-solving boundary between GLB-agnostic hand interaction
 * and any underlying configured character rig implementation.
 * Contains ZERO GLB bone names, vertex indices, mesh references, or body-type rules.
 */
export interface ArmSideCapability {
  side: ArmSide;
  armLength: number;
  shoulderOriginLocal: THREE.Vector3;
  restWristLocal: THREE.Vector3;
}

export interface ArmRigAdapter {
  modelId: string;
  supportedHands: readonly ArmSide[];
  unavailableHands: ReadonlyArray<{ side: ArmSide; reason: string }>;
  hasCapability: (side: ArmSide) => boolean;
  getCapability: (side: ArmSide) => ArmSideCapability | null;
  getLiveWristLocal: (side: ArmSide) => THREE.Vector3 | null;
  solveArmToTarget: (side: ArmSide, desiredWristCharLocal: THREE.Vector3) => THREE.Vector3 | null;
}

export interface ArmMotionState {
  mode: 'idle_hold' | 'user_dragging' | 'animating';
  currentWrist: THREE.Vector3;
  dragTargetWrist: THREE.Vector3;
  animFrom: THREE.Vector3;
  animTo: THREE.Vector3;
  animElapsed: number;
  animDuration: number;
  pendingAiAction: ActiveHandAction | null;
}

export interface ActionDispatchResult {
  accepted: boolean;
  deferred?: boolean;
  unavailableHand?: ArmSide;
  statusMessage?: string;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function createArmState(restWrist?: THREE.Vector3 | null): ArmMotionState {
  const base = restWrist ? restWrist.clone() : new THREE.Vector3();
  return {
    mode: 'idle_hold',
    currentWrist: base.clone(),
    dragTargetWrist: base.clone(),
    animFrom: base.clone(),
    animTo: base.clone(),
    animElapsed: 0,
    animDuration: 0.68,
    pendingAiAction: null,
  };
}

/**
 * Coordinates manual hand-holding, AI hand actions, per-hand drag deferral,
 * and smooth continuity from any released wrist position without depending on
 * GLB bone hierarchies or vertex IDs.
 */
export class HandActionCoordinator {
  private adapter: ArmRigAdapter | null = null;
  private states: Record<ArmSide, ArmMotionState> = {
    left: createArmState(),
    right: createArmState(),
  };

  constructor(initialAdapter?: ArmRigAdapter | null) {
    if (initialAdapter) {
      this.attachAdapter(initialAdapter);
    }
  }

  public getAdapter(): ArmRigAdapter | null {
    return this.adapter;
  }

  public getSupportedHands(): readonly ArmSide[] {
    return this.adapter?.supportedHands ?? [];
  }

  public canGrabHand(side: ArmSide): boolean {
    return Boolean(this.adapter?.hasCapability(side));
  }

  public getStateSnapshot(side: ArmSide): Readonly<ArmMotionState> {
    return this.states[side];
  }

  /**
   * Attaches a new rigged model adapter, remapping any active pose cleanly across
   * differing arm lengths/shoulder origins when switching models.
   */
  public attachAdapter(nextAdapter: ArmRigAdapter): void {
    const prevAdapter = this.adapter;
    this.adapter = nextAdapter;

    for (const side of ['left', 'right'] as const) {
      const cap = nextAdapter.getCapability(side);
      const st = this.states[side];

      if (!cap) {
        st.mode = 'idle_hold';
        st.pendingAiAction = null;
        continue;
      }

      if (!prevAdapter || !prevAdapter.hasCapability(side)) {
        const solved = nextAdapter.solveArmToTarget(side, cap.restWristLocal);
        const initPt = solved ?? cap.restWristLocal;
        st.mode = 'idle_hold';
        st.currentWrist.copy(initPt);
        st.dragTargetWrist.copy(initPt);
        st.animFrom.copy(initPt);
        st.animTo.copy(initPt);
        st.pendingAiAction = null;
        continue;
      }

      const prevCap = prevAdapter.getCapability(side)!;
      const wasAtRest = st.currentWrist.distanceToSquared(prevCap.restWristLocal) < 1e-5;
      const mappedTarget = wasAtRest
        ? cap.restWristLocal.clone()
        : st.currentWrist
            .clone()
            .sub(prevCap.shoulderOriginLocal)
            .multiplyScalar(cap.armLength / Math.max(0.1, prevCap.armLength))
            .add(cap.shoulderOriginLocal);

      const solved = nextAdapter.solveArmToTarget(side, mappedTarget) ?? mappedTarget;
      st.currentWrist.copy(solved);
      st.dragTargetWrist.copy(solved);
      if (st.mode === 'animating') {
        st.animFrom.copy(solved);
        const mappedTo = st.animTo
          .clone()
          .sub(prevCap.shoulderOriginLocal)
          .multiplyScalar(cap.armLength / Math.max(0.1, prevCap.armLength))
          .add(cap.shoulderOriginLocal);
        st.animTo.copy(mappedTo);
      } else {
        st.mode = 'idle_hold';
      }
    }
  }

  public beginHandDrag(side: ArmSide): boolean {
    if (!this.canGrabHand(side)) return false;
    const st = this.states[side];
    st.mode = 'user_dragging';
    st.dragTargetWrist.copy(st.currentWrist);
    return true;
  }

  public updateHandDragTarget(side: ArmSide, desiredWristLocal: THREE.Vector3): void {
    const st = this.states[side];
    if (st.mode !== 'user_dragging') return;
    st.dragTargetWrist.copy(desiredWristLocal);
  }

  /**
   * Releases the held hand right where it currently is (no reset snap, no pose lock).
   * If an AI command arrived for this same hand while held, immediately starts transitioning
   * smoothly from the released position.
   */
  public endHandDrag(side: ArmSide, flushPendingAi: boolean): ActionDispatchResult | null {
    const st = this.states[side];
    if (st.mode !== 'user_dragging') return null;
    st.mode = 'idle_hold';
    if (flushPendingAi && st.pendingAiAction) {
      const queued = st.pendingAiAction;
      st.pendingAiAction = null;
      return this.dispatchHandAction(queued);
    }
    return null;
  }

  public dispatchCharacterAction(action: CharacterAction): ActionDispatchResult {
    if (action.type === 'reach' || action.type === 'relax') {
      return this.dispatchHandAction(action);
    }
    // Reserved future actions (`head`, `torso`, `pose`)
    return { accepted: true };
  }

  public dispatchHandAction(action: ActiveHandAction): ActionDispatchResult {
    const adapter = this.adapter;
    if (!adapter) {
      return { accepted: false, statusMessage: '模型尚未就绪' };
    }

    const sides: ArmSide[] =
      action.type === 'reach'
        ? [action.hand]
        : action.hand === 'both'
          ? ['left', 'right']
          : [action.hand];

    // Check capability first: if a side lacks usable bones in this model config, never fake or break it
    const validSides = sides.filter((s) => adapter.hasCapability(s));
    if (validSides.length === 0) {
      const missingSide = sides[0];
      const sideLabel = missingSide === 'left' ? '左手' : '右手';
      return {
        accepted: false,
        unavailableHand: missingSide,
        statusMessage: `当前模型未启用${sideLabel}骨骼，仅支持已配置手臂`,
      };
    }

    let anyDeferred = false;
    for (const side of validSides) {
      const st = this.states[side];
      if (st.mode === 'user_dragging') {
        // Never hijack a hand currently held by user; defer latest action until release
        st.pendingAiAction = action;
        anyDeferred = true;
        continue;
      }

      const cap = adapter.getCapability(side);
      if (!cap) continue;

      const durationSec = action.durationMs ? action.durationMs / 1000 : 0.68;
      const targetLocal =
        action.type === 'reach'
          ? resolveReachTargetToCharLocal(
              action.target,
              cap.shoulderOriginLocal,
              cap.armLength
            )
          : cap.restWristLocal.clone();

      // Always transition smoothly from currentWrist (post-release continuity)
      st.animFrom.copy(st.currentWrist);
      st.animTo.copy(targetLocal);
      st.animElapsed = 0;
      st.animDuration = Math.max(0.22, durationSec);
      st.mode = 'animating';
    }

    if (anyDeferred) {
      return {
        accepted: true,
        deferred: true,
        statusMessage: '正牵着这只手，松手后自动响应',
      };
    }

    if (validSides.length < sides.length) {
      const activeLabel = validSides[0] === 'left' ? '左手' : '右手';
      return {
        accepted: true,
        statusMessage: `当前模型仅启用${activeLabel}响应`,
      };
    }

    return { accepted: true };
  }

  public step(deltaSec: number): void {
    const adapter = this.adapter;
    if (!adapter) return;

    const dragFollowAlpha = 1 - Math.exp(-26 * deltaSec);
    for (const side of adapter.supportedHands) {
      const st = this.states[side];
      if (st.mode === 'user_dragging') {
        st.currentWrist.lerp(st.dragTargetWrist, dragFollowAlpha);
        const solved = adapter.solveArmToTarget(side, st.currentWrist);
        if (solved) st.currentWrist.copy(solved);
      } else if (st.mode === 'animating') {
        st.animElapsed = Math.min(st.animDuration, st.animElapsed + deltaSec);
        const rawT = st.animElapsed / Math.max(0.001, st.animDuration);
        const eased = easeInOutCubic(rawT);
        st.currentWrist.lerpVectors(st.animFrom, st.animTo, eased);
        const solved = adapter.solveArmToTarget(side, st.currentWrist);
        if (rawT >= 1) {
          if (solved) st.currentWrist.copy(solved);
          st.mode = 'idle_hold';
        }
      } else {
        adapter.solveArmToTarget(side, st.currentWrist);
      }
    }
  }
}

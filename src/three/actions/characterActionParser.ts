import * as THREE from 'three';

export type ArmSide = 'left' | 'right';

/**
 * Character-local normalized arm target coordinates:
 * - Origin: corresponding shoulder joint of that side
 * - +X: character's RIGHT side (-X in Three.js Root space)
 * - +Y: UP (+Y in Three.js Root space)
 * - +Z: character's FORWARD (+Z in Three.js Root space)
 * - Unit: normalized by that side's total arm length (upperArm + forearm)
 */
export interface ReachTargetNormalized {
  x: number;
  y: number;
  z: number;
}

export interface ReachAction {
  type: 'reach';
  hand: ArmSide;
  target: ReachTargetNormalized;
  durationMs?: number;
}

export interface RelaxArmAction {
  type: 'relax';
  hand: ArmSide | 'both';
  durationMs?: number;
}

/** Reserved extensible schema hooks for future head / torso / full-body poses */
export interface ReservedHeadAction {
  type: 'head';
  lookAt?: ReachTargetNormalized;
  tiltDeg?: number;
}

export interface ReservedTorsoAction {
  type: 'torso';
  lean?: ReachTargetNormalized;
}

export interface ReservedPoseAction {
  type: 'pose';
  name: string;
}

export type CharacterAction =
  | ReachAction
  | RelaxArmAction
  | ReservedHeadAction
  | ReservedTorsoAction
  | ReservedPoseAction;

export type ActiveHandAction = ReachAction | RelaxArmAction;

export interface ParsedAssistantReply {
  /** Clean conversational reply text with any JSON action block stripped out */
  visibleText: string;
  /** Validated actionable command if present; null when chat-only or invalid */
  action: CharacterAction | null;
}

export type RawAssistantReplyInput =
  | string
  | {
      text?: string;
      action?: unknown;
    };

function isFiniteVec3(obj: unknown): obj is ReachTargetNormalized {
  if (!obj || typeof obj !== 'object') return false;
  const v = obj as Record<string, unknown>;
  return (
    typeof v.x === 'number' &&
    Number.isFinite(v.x) &&
    typeof v.y === 'number' &&
    Number.isFinite(v.y) &&
    typeof v.z === 'number' &&
    Number.isFinite(v.z)
  );
}

/**
 * Strictly validates an untrusted JSON object against the CharacterAction schema.
 * Returns null for malformed payloads instead of throwing.
 */
export function validateCharacterAction(raw: unknown): CharacterAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (obj.type === 'reach') {
    if (obj.hand !== 'left' && obj.hand !== 'right') return null;
    if (!isFiniteVec3(obj.target)) return null;
    const durationMs =
      typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs) && obj.durationMs > 0
        ? obj.durationMs
        : undefined;
    return {
      type: 'reach',
      hand: obj.hand,
      target: {
        x: obj.target.x,
        y: obj.target.y,
        z: obj.target.z,
      },
      durationMs,
    };
  }

  if (obj.type === 'relax') {
    if (obj.hand !== 'left' && obj.hand !== 'right' && obj.hand !== 'both') return null;
    const durationMs =
      typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs) && obj.durationMs > 0
        ? obj.durationMs
        : undefined;
    return {
      type: 'relax',
      hand: obj.hand,
      durationMs,
    };
  }

  // Reserved schema hooks — validated safely for future expansion
  if (obj.type === 'head') {
    return { type: 'head' };
  }
  if (obj.type === 'torso') {
    return { type: 'torso' };
  }
  if (obj.type === 'pose' && typeof obj.name === 'string' && obj.name.trim().length > 0) {
    return { type: 'pose', name: obj.name.trim() };
  }

  return null;
}

/**
 * Extracts visible reply text and optional action command from an AI reply payload.
 * Never lets raw action JSON leak into visibleText; safely ignores invalid JSON.
 *
 * Host integration note (闲人机接入点):
 * Pass the assistant's raw message string or `{ text, action }` object into
 * `parseAssistantReply(...)` right when a reply arrives (stream end / message commit),
 * display `visibleText` in the chat bubble, and forward `action` to `DotTouchPanelHandle.enqueueAction(action)`.
 */
export function parseAssistantReply(input: RawAssistantReplyInput): ParsedAssistantReply {
  if (typeof input !== 'string') {
    const cleanText = typeof input.text === 'string' ? input.text.trim() : '';
    const action = validateCharacterAction(input.action);
    return { visibleText: cleanText, action };
  }

  let text = input.trim();
  let parsedAction: CharacterAction | null = null;

  // 1. Check explicit <action>{...}</action> or ```json {...}``` block first
  const tagMatch = text.match(/<action>([\s\S]*?)<\/action>/i);
  if (tagMatch) {
    try {
      parsedAction = validateCharacterAction(JSON.parse(tagMatch[1].trim()));
    } catch {
      parsedAction = null;
    }
    text = text.replace(tagMatch[0], '').trim();
    return { visibleText: text, action: parsedAction };
  }

  const fenceMatch = text.match(/```(?:json|action)?\s*(\{[\s\S]*?\})\s*```/i);
  if (fenceMatch) {
    try {
      const candidate = JSON.parse(fenceMatch[1]);
      if (candidate && typeof candidate === 'object' && 'type' in candidate) {
        parsedAction = validateCharacterAction(candidate);
        text = text.replace(fenceMatch[0], '').trim();
        return { visibleText: text, action: parsedAction };
      }
    } catch {
      // Malformed JSON block: strip fenced action candidate if it looks like an action tag, keep chat text
    }
  }

  // 2. Standalone JSON command string
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj === 'object' && 'type' in obj) {
        return { visibleText: '', action: validateCharacterAction(obj) };
      }
    } catch {
      return { visibleText: '', action: null };
    }
  }

  // 3. Optional trailing inline JSON object at the end of a conversational reply
  if (text.endsWith('}')) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    let outerStart = -1;
    for (let i = text.length - 1; i >= 0; i--) {
      const ch = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '}') depth++;
      else if (ch === '{') {
        depth--;
        if (depth === 0) {
          outerStart = i;
          break;
        }
      }
    }
    if (outerStart > 0) {
      const maybeJson = text.slice(outerStart);
      if (maybeJson.includes('"type"')) {
        const before = text.slice(0, outerStart).trim();
        try {
          const obj = JSON.parse(maybeJson);
          parsedAction = validateCharacterAction(obj);
        } catch {
          parsedAction = null;
        }
        return { visibleText: before, action: parsedAction };
      }
    }
  }

  return { visibleText: text, action: null };
}

/**
 * Converts a shoulder-relative normalized AI reach target into characterRoot local coordinates.
 * AI coordinate frame: +X = character RIGHT (-X in Root), +Y = UP, +Z = FORWARD (+Z in Root).
 */
export function resolveReachTargetToCharLocal(
  target: ReachTargetNormalized,
  shoulderOriginCharLocal: THREE.Vector3,
  armLength: number
): THREE.Vector3 {
  return new THREE.Vector3(
    shoulderOriginCharLocal.x - target.x * armLength,
    shoulderOriginCharLocal.y + target.y * armLength,
    shoulderOriginCharLocal.z + target.z * armLength
  );
}

/**
 * Built-in test commands for standalone preview testing ("测试动作").
 */
export const PREVIEW_TEST_REPLIES = {
  reachRight: {
    label: '测试动作 · 伸右手',
    statusText: 'TA 朝你伸出了右手',
    rawReply:
      '把手递给你。\n<action>{"type":"reach","hand":"right","target":{"x":0.15,"y":-0.25,"z":0.55}}</action>',
  },
  reachNewTarget: {
    label: '新点位',
    statusText: 'TA 把右手抬到了新位置',
    rawReply:
      '换一个舒服一点的位置。\n<action>{"type":"reach","hand":"right","target":{"x":0.28,"y":0.12,"z":0.48}}</action>',
  },
  relaxHands: {
    label: '收回手',
    statusText: 'TA 慢慢收回了手',
    rawReply:
      '好，先把手收回来。\n<action>{"type":"relax","hand":"both"}</action>',
  },
  delayedRightReach: {
    label: '2秒后发指令',
    statusText: 'TA 想把手挪到身侧前方',
    rawReply:
      '先松开的话，我就把手放到这边啦。\n<action>{"type":"reach","hand":"right","target":{"x":-0.10,"y":0.05,"z":0.58}}</action>',
  },
} as const;

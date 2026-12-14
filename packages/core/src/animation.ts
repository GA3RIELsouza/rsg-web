import { parseRsgColor } from "./color.js";

export interface AnimatableNode {
  ref: object;
  tag: string;
  props: Record<string, unknown>;
  children: AnimatableNode[];
}

export interface AnimationHostCallbacks {
  findNodeById: (id: string) => AnimatableNode | undefined;
  applyFieldValue: (target: AnimatableNode, field: string, value: unknown) => void;
  dispatchFieldChange: (nodeRef: object, fieldName: string, value: unknown) => boolean;
}

const EASE_FUNCTIONS: Record<string, (t: number) => number> = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => t * (2 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inQuart: (t) => t * t * t * t,
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  inOutQuart: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
  inSine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  outSine: (t) => Math.sin((t * Math.PI) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  inExpo: (t) => (t === 0 ? 0 : Math.pow(2, 10 * t - 10)),
  outExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutExpo: (t) =>
    t === 0
      ? 0
      : t === 1
        ? 1
        : t < 0.5
          ? Math.pow(2, 20 * t - 10) / 2
          : (2 - Math.pow(2, -20 * t + 10)) / 2,
  inCirc: (t) => 1 - Math.sqrt(1 - t * t),
  outCirc: (t) => Math.sqrt(1 - Math.pow(t - 1, 2)),
  inOutCirc: (t) =>
    t < 0.5
      ? (1 - Math.sqrt(1 - Math.pow(2 * t, 2))) / 2
      : (Math.sqrt(1 - Math.pow(-2 * t + 2, 2)) + 1) / 2,
};

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0:
      return [v, t, p];
    case 1:
      return [q, v, p];
    case 2:
      return [p, v, t];
    case 3:
      return [p, q, v];
    case 4:
      return [t, p, v];
    default:
      return [v, p, q];
  }
}

function parseColorRgba(raw: unknown): [number, number, number, number] | null {
  const css = parseRsgColor(raw as string | number | null | undefined);
  if (!css || !css.startsWith("#")) {
    return null;
  }
  const hex = css.slice(1);
  if (hex.length !== 6 && hex.length !== 8) {
    return null;
  }
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
  return [r, g, b, a];
}

function formatRgbaToRsgHex(r: number, g: number, b: number, a: number): string {
  const byte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `0x${byte(r)}${byte(g)}${byte(b)}${byte(a)}`;
}

export function interpolateColorHsv(fromRaw: unknown, toRaw: unknown, t: number): string | null {
  const from = parseColorRgba(fromRaw);
  const to = parseColorRgba(toRaw);
  if (!from || !to) {
    return null;
  }
  const [h1, s1, v1] = rgbToHsv(from[0], from[1], from[2]);
  const [h2, s2, v2] = rgbToHsv(to[0], to[1], to[2]);
  let dh = h2 - h1;
  if (dh > 0.5) dh -= 1;
  if (dh < -0.5) dh += 1;
  const h = (h1 + dh * t + 1) % 1;
  const s = s1 + (s2 - s1) * t;
  const v = v1 + (v2 - v1) * t;
  const a = from[3] + (to[3] - from[3]) * t;
  const [r, g, b] = hsvToRgb(h, s, v);
  return formatRgbaToRsgHex(r, g, b, a);
}

function sampleKeyframes<T>(keys: number[], values: T[], progress: number): [T, T, number] {
  if (keys.length === 0 || values.length === 0) {
    throw new Error("Empty keyframes");
  }
  if (progress <= keys[0] || keys.length === 1) {
    return [values[0], values[0], 0];
  }
  const last = Math.min(keys.length, values.length) - 1;
  if (progress >= keys[last]) {
    return [values[last], values[last], 1];
  }
  for (let i = 0; i < last; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    if (progress >= k0 && progress <= k1) {
      const span = k1 - k0;
      const localT = span > 0 ? (progress - k0) / span : 1;
      return [values[i], values[i + 1], localT];
    }
  }
  return [values[last], values[last], 1];
}

function applyInterpolator(
  interp: AnimatableNode,
  fraction: number,
  callbacks: AnimationHostCallbacks
): void {
  const targetExpr = typeof interp.props.fieldToInterp === "string" ? interp.props.fieldToInterp : "";
  const dot = targetExpr.indexOf(".");
  if (dot <= 0 || dot === targetExpr.length - 1) {
    return;
  }

  const targetId = targetExpr.slice(0, dot);
  const field = targetExpr.slice(dot + 1);
  const directTarget =
    interp.props.__targetNode &&
    typeof interp.props.__targetNode === "object" &&
    "props" in interp.props.__targetNode
      ? (interp.props.__targetNode as AnimatableNode)
      : undefined;
  const target = callbacks.findNodeById(targetId) ?? directTarget;
  if (!target) {
    return;
  }

  const keys = Array.isArray(interp.props.key)
    ? (interp.props.key as unknown[]).filter((v): v is number => typeof v === "number")
    : [];
  const values = Array.isArray(interp.props.keyValue) ? (interp.props.keyValue as unknown[]) : [];
  if (keys.length === 0 || values.length === 0) {
    return;
  }

  const [v0, v1, localT] = sampleKeyframes(keys, values, fraction);

  if (interp.tag === "floatFieldInterpolator") {
    if (typeof v0 === "number" && typeof v1 === "number") {
      callbacks.applyFieldValue(target, field, v0 + (v1 - v0) * localT);
    }
  } else if (interp.tag === "vector2dFieldInterpolator") {
    if (
      Array.isArray(v0) &&
      Array.isArray(v1) &&
      typeof v0[0] === "number" &&
      typeof v0[1] === "number" &&
      typeof v1[0] === "number" &&
      typeof v1[1] === "number"
    ) {
      callbacks.applyFieldValue(target, field, [
        v0[0] + (v1[0] - v0[0]) * localT,
        v0[1] + (v1[1] - v0[1]) * localT,
      ]);
    }
  } else if (interp.tag === "colorFieldInterpolator") {
    const color = interpolateColorHsv(v0, v1, localT);
    if (color) {
      callbacks.applyFieldValue(target, field, color);
    }
  }
}

interface ActiveAnim {
  node: AnimatableNode;
  state: "running" | "paused" | "stopped";
  startTimeMs: number;
  elapsedBeforePauseMs: number;
  lastControl: string;
}

export interface AnimationController {
  syncAnimationNode: (node: AnimatableNode) => void;
  removeAnimationNode: (node: AnimatableNode) => void;
  dispose: () => void;
}

export function createAnimationController(callbacks: AnimationHostCallbacks): AnimationController {
  const animations = new Map<object, ActiveAnim>();
  let rafId: number | null = null;
  let disposed = false;

  const evalNodeAtElapsed = (node: AnimatableNode, elapsedMs: number): boolean => {
    const delayMs = typeof node.props.delay === "number" && node.props.delay > 0 ? node.props.delay * 1000 : 0;
    const effectiveMs = elapsedMs - delayMs;
    if (effectiveMs < 0) {
      return false;
    }

    if (node.tag === "sequentialAnimation") {
      const childAnims = node.children.filter(
        (c) =>
          c.tag === "animation" || c.tag === "sequentialAnimation" || c.tag === "parallelAnimation"
      );
      const totalDurationMs = childAnims.reduce((acc, c) => acc + getNodeDurationMs(c), 0);
      if (totalDurationMs <= 0) {
        for (const child of childAnims) {
          evalNodeAtElapsed(child, Number.MAX_SAFE_INTEGER);
        }
        return true;
      }
      const repeat = node.props.repeat === true;
      const done = !repeat && effectiveMs >= totalDurationMs;
      let cursor = repeat ? effectiveMs % totalDurationMs : Math.min(effectiveMs, totalDurationMs);
      for (const child of childAnims) {
        const d = getNodeDurationMs(child);
        if (cursor <= d) {
          evalNodeAtElapsed(child, cursor);
          break;
        }
        evalNodeAtElapsed(child, d);
        cursor -= d;
      }
      return done;
    }

    if (node.tag === "parallelAnimation") {
      const childAnims = node.children.filter(
        (c) =>
          c.tag === "animation" || c.tag === "sequentialAnimation" || c.tag === "parallelAnimation"
      );
      const totalDurationMs = childAnims.reduce((acc, c) => Math.max(acc, getNodeDurationMs(c)), 0);
      const repeat = node.props.repeat === true;
      const done = !repeat && effectiveMs >= totalDurationMs;
      const localElapsed =
        repeat && totalDurationMs > 0 ? effectiveMs % totalDurationMs : effectiveMs;
      for (const child of childAnims) {
        evalNodeAtElapsed(child, localElapsed);
      }
      return done;
    }

    const durationSec = typeof node.props.duration === "number" ? node.props.duration : 1;
    const durationMs = Math.max(0, durationSec * 1000);
    const repeat = node.props.repeat === true;
    const easeName = typeof node.props.easeFunction === "string" ? node.props.easeFunction : "linear";
    const ease = EASE_FUNCTIONS[easeName] ?? EASE_FUNCTIONS.linear;

    let rawFraction: number;
    let done = false;
    if (durationMs === 0) {
      rawFraction = 1;
      done = !repeat;
    } else if (repeat) {
      rawFraction = (effectiveMs % durationMs) / durationMs;
    } else if (effectiveMs >= durationMs) {
      rawFraction = 1;
      done = true;
    } else {
      rawFraction = effectiveMs / durationMs;
    }

    const eased = ease(Math.max(0, Math.min(1, rawFraction)));
    for (const child of node.children) {
      if (
        child.tag === "floatFieldInterpolator" ||
        child.tag === "vector2dFieldInterpolator" ||
        child.tag === "colorFieldInterpolator"
      ) {
        applyInterpolator(child, eased, callbacks);
      }
    }
    return done;
  };

  const getNodeDurationMs = (node: AnimatableNode): number => {
    const delayMs = typeof node.props.delay === "number" && node.props.delay > 0 ? node.props.delay * 1000 : 0;
    if (node.tag === "sequentialAnimation") {
      return (
        delayMs +
        node.children.reduce((acc, c) => acc + getNodeDurationMs(c), 0)
      );
    }
    if (node.tag === "parallelAnimation") {
      return (
        delayMs +
        node.children.reduce((acc, c) => Math.max(acc, getNodeDurationMs(c)), 0)
      );
    }
    const dur = typeof node.props.duration === "number" ? node.props.duration : 1;
    return delayMs + Math.max(0, dur * 1000);
  };

  const ensureLoop = () => {
    if (disposed || rafId !== null || typeof requestAnimationFrame === "undefined") {
      return;
    }
    let hasRunning = false;
    for (const anim of animations.values()) {
      if (anim.state === "running") {
        hasRunning = true;
        break;
      }
    }
    if (!hasRunning) {
      return;
    }

    const step = (now: number) => {
      rafId = null;
      if (disposed) {
        return;
      }
      let stillRunning = false;
      for (const anim of animations.values()) {
        if (anim.state !== "running") {
          continue;
        }
        const elapsed = anim.elapsedBeforePauseMs + (now - anim.startTimeMs);
        const done = evalNodeAtElapsed(anim.node, elapsed);
        if (done) {
          anim.state = "stopped";
          callbacks.dispatchFieldChange(anim.node.ref, "state", "stopped");
        } else {
          stillRunning = true;
        }
      }
      if (stillRunning) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
  };

  const syncAnimationNode = (node: AnimatableNode) => {
    const control = typeof node.props.control === "string" ? node.props.control : "";
    let anim = animations.get(node.ref);
    if (!anim) {
      anim = {
        node,
        state: "stopped",
        startTimeMs: 0,
        elapsedBeforePauseMs: 0,
        lastControl: "",
      };
      animations.set(node.ref, anim);
    }

    if (control === anim.lastControl && control !== "") {
      return;
    }
    anim.lastControl = control;

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();

    switch (control) {
      case "start": {
        anim.state = "running";
        anim.startTimeMs = now;
        anim.elapsedBeforePauseMs = 0;
        const done = evalNodeAtElapsed(node, 0);
        if (done) {
          anim.state = "stopped";
          callbacks.dispatchFieldChange(node.ref, "state", "stopped");
        } else {
          callbacks.dispatchFieldChange(node.ref, "state", "running");
          ensureLoop();
        }
        break;
      }
      case "stop": {
        if (anim.state !== "stopped") {
          anim.state = "stopped";
          anim.elapsedBeforePauseMs = 0;
          callbacks.dispatchFieldChange(node.ref, "state", "stopped");
        }
        break;
      }
      case "pause": {
        if (anim.state === "running") {
          anim.elapsedBeforePauseMs += now - anim.startTimeMs;
          anim.state = "paused";
          callbacks.dispatchFieldChange(node.ref, "state", "paused");
        }
        break;
      }
      case "resume": {
        if (anim.state === "paused") {
          anim.startTimeMs = now;
          anim.state = "running";
          callbacks.dispatchFieldChange(node.ref, "state", "running");
          ensureLoop();
        }
        break;
      }
      case "finish": {
        evalNodeAtElapsed(node, getNodeDurationMs(node));
        anim.state = "stopped";
        anim.elapsedBeforePauseMs = 0;
        callbacks.dispatchFieldChange(node.ref, "state", "stopped");
        break;
      }
      default:
        break;
    }
  };

  const removeAnimationNode = (node: AnimatableNode) => {
    animations.delete(node.ref);
  };

  const dispose = () => {
    disposed = true;
    if (rafId !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    animations.clear();
  };

  return {
    syncAnimationNode,
    removeAnimationNode,
    dispose,
  };
}

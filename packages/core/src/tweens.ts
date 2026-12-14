import type { AnimationController } from "./animation.js";
import type { HostNode } from "./nodes.js";
import type { PosterFieldDispatcher } from "./poster.js";

export const TWEEN_NODE_TAGS = new Set<string>([
  "gridTween",
  "floatTween",
  "tweenFloat",
  "gridEngineScaleTween",
  "slideshowTween",
]);

export interface TweenHostCallbacks {
  findNodeById: (id: string) => HostNode | undefined;
  applyFieldValue: (target: HostNode, field: string, value: unknown) => void;
  animationController: AnimationController;
  dispatchFieldChange: PosterFieldDispatcher;
}

export interface TweenController {
  syncTweenNode: (node: HostNode) => void;
  removeTweenNode: (node: HostNode) => void;
  dispose: () => void;
}

interface TweenState {
  lastTargetRef?: object;
  lastTo?: number;
  lastToY?: number;
  lastAxis?: string;
  lastPreserveOther?: number;
  lastStopSignature?: string;
  lastField?: string;
  lastAnimId?: string;
  lastTargetId?: string;
  initialized?: boolean;
}

function asHostNode(value: unknown): HostNode | undefined {
  if (value && typeof value === "object" && "ref" in value && "props" in value && "children" in value) {
    return value as HostNode;
  }
  return undefined;
}

function asNumberTuple(value: unknown, fallback: [number, number]): [number, number] {
  if (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  ) {
    return [value[0], value[1]];
  }
  return fallback;
}

function asNumberArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const nums = value.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return nums.length > 0 ? nums : undefined;
}

function nowRsgTimestamp(): [number, number] {
  const ms = Date.now();
  return [Math.floor(ms / 1000), ms % 1000];
}

function restartAnimation(anim: HostNode, controller: AnimationController): void {
  anim.props.control = "stop";
  controller.syncAnimationNode(anim);
  anim.props.control = "start";
  controller.syncAnimationNode(anim);
}

function stopAnimation(anim: HostNode, controller: AnimationController): void {
  anim.props.control = "stop";
  controller.syncAnimationNode(anim);
}

function bindInterpolatorTarget(interp: HostNode, target: HostNode, field: string): void {
  const targetId = typeof target.props.id === "string" ? target.props.id : "";
  interp.props.fieldToInterp = targetId ? `${targetId}.${field}` : `__direct__.${field}`;
  interp.props.__targetNode = target;
}

export function createTweenController(callbacks: TweenHostCallbacks): TweenController {
  const states = new Map<object, TweenState>();

  const getState = (ref: object): TweenState => {
    let state = states.get(ref);
    if (!state) {
      state = {};
      states.set(ref, state);
    }
    return state;
  };

  const syncGridTween = (node: HostNode) => {
    const target = asHostNode(node.props.targetNode);
    const anim = asHostNode(node.props.animationNode);
    if (!target || !anim) {
      return;
    }
    const interp = anim.children[0];
    if (!interp) {
      return;
    }

    const state = getState(node.ref);
    const axis = typeof node.props.axis === "string" ? node.props.axis : "x";
    const to = typeof node.props.to === "number" ? node.props.to : 0;
    const toY = typeof node.props.toY === "number" ? node.props.toY : 0;
    const preserveOther = typeof node.props.preserveOther === "number" ? node.props.preserveOther : 0;
    const duration = typeof node.props.duration === "number" ? node.props.duration : 0.333;
    const stopCandidates = asNumberArray(node.props.stop);
    const stopSig = stopCandidates ? stopCandidates.join(",") : "";

    const targetChanged = state.lastTargetRef !== target.ref;
    const toChanged =
      !state.initialized ||
      state.lastTo !== to ||
      state.lastToY !== toY ||
      state.lastAxis !== axis ||
      state.lastPreserveOther !== preserveOther;
    const stopChanged = stopSig.length > 0 && stopSig !== state.lastStopSignature;

    state.lastTargetRef = target.ref;
    state.lastTo = to;
    state.lastToY = toY;
    state.lastAxis = axis;
    state.lastPreserveOther = preserveOther;
    state.lastStopSignature = stopSig;
    state.initialized = true;

    bindInterpolatorTarget(interp, target, "translation");

    if (stopChanged && stopCandidates) {
      const kv = Array.isArray(interp.props.keyValue) ? interp.props.keyValue : [];
      const kvFrom = asNumberTuple(kv[0], [0, 0]);
      const kvTo = asNumberTuple(kv[1], [0, 0]);
      const bothAxis = axis === "both";
      let axisIdx = axis === "y" ? 1 : 0;
      if (bothAxis) {
        axisIdx = kvTo[0] !== kvFrom[0] ? 0 : 1;
      }

      const isIncreasing = kvTo[axisIdx] > kvFrom[axisIdx];
      const isStationary = kvTo[axisIdx] === kvFrom[axisIdx];
      const fromVec = asNumberTuple(target.props.translation, [0, 0]);
      const fromPos = fromVec[axisIdx];

      let closestStop = kvTo[axisIdx];
      let bestDist = Number.POSITIVE_INFINITY;
      let chosenIdx = 0;

      if (bothAxis) {
        closestStop = stopCandidates[axisIdx] ?? kvTo[axisIdx];
        chosenIdx = axisIdx;
      } else {
        for (let i = 0; i < stopCandidates.length; i++) {
          const candidate = stopCandidates[i];
          const dist = Math.abs(candidate - fromPos);
          const accept =
            isStationary || (isIncreasing ? candidate >= fromPos : candidate <= fromPos);
          if (accept && dist < bestDist) {
            bestDist = dist;
            closestStop = candidate;
            chosenIdx = i;
          }
        }
      }

      const origDist = Math.abs(kvTo[axisIdx] - kvFrom[axisIdx]);
      const newDist = Math.abs(closestStop - fromPos);
      const origDur = typeof anim.props.duration === "number" ? anim.props.duration : duration;
      let newDur = origDist > 0 ? (origDur * newDist) / origDist : 0.05;
      if (newDur < 0.02) {
        newDur = 0.02;
      }

      const newFromVec: [number, number] =
        axisIdx === 0 ? [fromPos, fromVec[1]] : [fromVec[0], fromPos];
      const toVec: [number, number] =
        axisIdx === 0 ? [closestStop, fromVec[1]] : [fromVec[0], closestStop];

      anim.props.duration = newDur;
      interp.props.keyValue = [newFromVec, toVec];
      restartAnimation(anim, callbacks.animationController);

      const [sec, ms] = nowRsgTimestamp();
      callbacks.dispatchFieldChange(node.ref, "animationStop", [
        chosenIdx,
        closestStop,
        [sec, ms + Math.round(newDur * 1000)],
      ]);
      return;
    }

    if (!toChanged && !(targetChanged && duration > 0 && (axis === "x" || axis === "y"))) {
      return;
    }

    const toVec: [number, number] =
      axis === "both" ? [to, toY] : axis === "y" ? [preserveOther, to] : [to, preserveOther];

    if (duration <= 0) {
      interp.props.keyValue = [toVec, toVec];
      stopAnimation(anim, callbacks.animationController);
      callbacks.applyFieldValue(target, "translation", toVec);
      return;
    }

    const current = asNumberTuple(target.props.translation, [0, 0]);
    const fromVec: [number, number] =
      axis === "both"
        ? [current[0], current[1]]
        : axis === "y"
          ? [preserveOther, current[1]]
          : [current[0], preserveOther];

    anim.props.duration = duration;
    interp.props.keyValue = [fromVec, toVec];
    restartAnimation(anim, callbacks.animationController);
    callbacks.dispatchFieldChange(node.ref, "animationStart", nowRsgTimestamp());
  };

  const syncFloatTween = (node: HostNode) => {
    const target = asHostNode(node.props.targetNode);
    const anim = asHostNode(node.props.animationNode);
    const field = typeof node.props.field === "string" ? node.props.field : "";
    const to = typeof node.props.to === "number" ? node.props.to : undefined;
    if (!target || !anim || !field || to === undefined) {
      return;
    }
    const interp = anim.children[0];
    if (!interp) {
      return;
    }

    const state = getState(node.ref);
    if (
      state.initialized &&
      state.lastTargetRef === target.ref &&
      state.lastField === field &&
      state.lastTo === to
    ) {
      return;
    }
    state.initialized = true;
    state.lastTargetRef = target.ref;
    state.lastField = field;
    state.lastTo = to;

    const duration = typeof node.props.duration === "number" ? node.props.duration : 0.333;
    bindInterpolatorTarget(interp, target, field);

    if (duration <= 0) {
      interp.props.keyValue = [to, to];
      stopAnimation(anim, callbacks.animationController);
      callbacks.applyFieldValue(target, field, to);
      return;
    }

    const fromVal = typeof target.props[field] === "number" ? (target.props[field] as number) : 0;
    anim.props.duration = duration;
    interp.props.keyValue = [fromVal, to];
    restartAnimation(anim, callbacks.animationController);
  };

  const syncTweenFloat = (node: HostNode) => {
    const target = asHostNode(node.props.targetNode);
    const anim = asHostNode(node.props.animationNode);
    const field = typeof node.props.field === "string" ? node.props.field : "";
    const targetValue = typeof node.props.targetValue === "number" ? node.props.targetValue : undefined;
    if (!target || !anim || !field) {
      return;
    }
    const interp = anim.children[0];
    if (!interp) {
      return;
    }

    const state = getState(node.ref);
    const stops = asNumberArray(node.props.proposedStops);
    const stopSig = stops ? stops.join(",") : "";
    const stopChanged = stopSig.length > 0 && stopSig !== state.lastStopSignature;
    const toChanged =
      targetValue !== undefined &&
      (!state.initialized ||
        state.lastTo !== targetValue ||
        state.lastTargetRef !== target.ref ||
        state.lastField !== field);

    state.lastTargetRef = target.ref;
    state.lastField = field;
    if (targetValue !== undefined) {
      state.lastTo = targetValue;
      state.initialized = true;
    }
    state.lastStopSignature = stopSig;

    bindInterpolatorTarget(interp, target, field);

    if (stopChanged && stops) {
      const kv = Array.isArray(interp.props.keyValue) ? interp.props.keyValue : [];
      const kvFrom = typeof kv[0] === "number" ? kv[0] : 0;
      const kvTo = typeof kv[1] === "number" ? kv[1] : targetValue ?? 0;
      const fromVal = typeof target.props[field] === "number" ? (target.props[field] as number) : 0;
      const isIncreasing = kvTo > kvFrom;
      let closestStop = kvTo;
      let minDist = Number.POSITIVE_INFINITY;
      let chosenIdx = 0;

      for (let i = 0; i < stops.length; i++) {
        const val = stops[i];
        const dist = Math.abs(val - fromVal);
        if ((isIncreasing ? val > fromVal : val < fromVal) && dist < minDist) {
          minDist = dist;
          closestStop = val;
          chosenIdx = i;
        }
      }

      const origDur = typeof anim.props.duration === "number" ? anim.props.duration : 0.333;
      const origDist = Math.abs(kvTo - kvFrom);
      const newDist = Math.abs(closestStop - fromVal);
      anim.props.duration = origDist > 0 ? (origDur * newDist) / origDist : origDur;
      interp.props.keyValue = [fromVal, closestStop];
      restartAnimation(anim, callbacks.animationController);
      callbacks.dispatchFieldChange(node.ref, "animationStop", [chosenIdx, closestStop]);
      return;
    }

    if (!toChanged || targetValue === undefined) {
      return;
    }

    const fromVal = typeof target.props[field] === "number" ? (target.props[field] as number) : 0;
    const duration = typeof anim.props.duration === "number" ? anim.props.duration : 0.333;
    if (duration <= 0) {
      interp.props.keyValue = [targetValue, targetValue];
      stopAnimation(anim, callbacks.animationController);
      callbacks.applyFieldValue(target, field, targetValue);
      callbacks.dispatchFieldChange(node.ref, "animationState", ["stopped", targetValue]);
      return;
    }

    interp.props.keyValue = [fromVal, targetValue];
    restartAnimation(anim, callbacks.animationController);
    callbacks.dispatchFieldChange(node.ref, "animationStart", nowRsgTimestamp());
  };

  const syncScaleTween = (node: HostNode) => {
    const target = asHostNode(node.props.targetNode);
    const anim = asHostNode(node.props.animationNode);
    const to = typeof node.props.to === "number" ? node.props.to : undefined;
    if (!target || !anim || to === undefined) {
      return;
    }
    const interp = anim.children[0];
    if (!interp) {
      return;
    }

    const state = getState(node.ref);
    if (state.initialized && state.lastTargetRef === target.ref && state.lastTo === to) {
      return;
    }
    state.initialized = true;
    state.lastTargetRef = target.ref;
    state.lastTo = to;

    const duration = typeof node.props.duration === "number" ? node.props.duration : 0.333;
    bindInterpolatorTarget(interp, target, "scale");
    const toVec: [number, number] = [to, to];

    if (duration <= 0) {
      interp.props.keyValue = [toVec, toVec];
      stopAnimation(anim, callbacks.animationController);
      callbacks.applyFieldValue(target, "scale", toVec);
      return;
    }

    const fromVec = asNumberTuple(target.props.scale, [1, 1]);
    anim.props.duration = duration;
    interp.props.keyValue = [fromVec, toVec];
    restartAnimation(anim, callbacks.animationController);
  };

  const syncSlideshowTween = (node: HostNode) => {
    const targetId = typeof node.props.targetId === "string" ? node.props.targetId : "";
    const animationId = typeof node.props.animationId === "string" ? node.props.animationId : "";
    const to = typeof node.props.to === "number" ? node.props.to : undefined;
    if (!targetId || !animationId || to === undefined) {
      return;
    }

    const target = callbacks.findNodeById(targetId);
    const anim = callbacks.findNodeById(animationId);
    if (!target || !anim) {
      return;
    }
    const interp = anim.children[0];
    if (!interp) {
      return;
    }

    const state = getState(node.ref);
    if (
      state.initialized &&
      state.lastTargetId === targetId &&
      state.lastAnimId === animationId &&
      state.lastTo === to
    ) {
      return;
    }
    state.initialized = true;
    state.lastTargetId = targetId;
    state.lastAnimId = animationId;
    state.lastTo = to;

    const current = asNumberTuple(target.props.translation, [0, 0]);
    if (current[0] === to) {
      return;
    }

    bindInterpolatorTarget(interp, target, "translation");
    const duration = typeof anim.props.duration === "number" ? anim.props.duration : 0.333;
    if (duration <= 0) {
      interp.props.keyValue = [
        [to, current[1]],
        [to, current[1]],
      ];
      stopAnimation(anim, callbacks.animationController);
      callbacks.applyFieldValue(target, "translation", [to, current[1]]);
      return;
    }

    interp.props.keyValue = [
      [current[0], 0],
      [to, 0],
    ];
    restartAnimation(anim, callbacks.animationController);
  };

  const syncTweenNode = (node: HostNode) => {
    switch (node.tag) {
      case "gridTween":
        syncGridTween(node);
        break;
      case "floatTween":
        syncFloatTween(node);
        break;
      case "tweenFloat":
        syncTweenFloat(node);
        break;
      case "gridEngineScaleTween":
        syncScaleTween(node);
        break;
      case "slideshowTween":
        syncSlideshowTween(node);
        break;
      default:
        break;
    }
  };

  const removeTweenNode = (node: HostNode) => {
    states.delete(node.ref);
  };

  const dispose = () => {
    states.clear();
  };

  return {
    syncTweenNode,
    removeTweenNode,
    dispose,
  };
}

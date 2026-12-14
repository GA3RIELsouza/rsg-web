import { type BoundingRect, measureNodeInParent } from "./layoutGroup.js";
import type { HostNode } from "./nodes.js";
import type { PosterFieldDispatcher } from "./poster.js";
import { DEFAULT_STAGE_HEIGHT, DEFAULT_STAGE_WIDTH } from "./stage.js";

export interface BoundingTrackerContext {
  stage: HTMLElement;
  stageWidth?: number;
  stageHeight?: number;
  dispatchFieldChange: PosterFieldDispatcher;
  onChildResize?: (trackerNode: HostNode) => void;
}

interface TrackerState {
  lastBounds: BoundingRect | null;
  observer: ResizeObserver | null;
  observed: Set<HTMLElement>;
}

const trackerStates = new WeakMap<object, TrackerState>();

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

function rectsEqual(a: BoundingRect | null, b: BoundingRect): boolean {
  if (!a) {
    return false;
  }
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function collectVisibleDomRects(node: HostNode, out: DOMRect[]): void {
  if (node.isMetadata || !node.element || node.props.visible === false) {
    return;
  }
  const rect = node.element.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) {
    out.push(rect);
  }
  for (const child of node.children) {
    collectVisibleDomRects(child, out);
  }
}

export function measureBoundingTrackerRect(
  node: HostNode,
  stage: HTMLElement,
  stageWidth = DEFAULT_STAGE_WIDTH,
  stageHeight = DEFAULT_STAGE_HEIGHT
): BoundingRect {
  if (!node.element || node.props.visible === false) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const domRects: DOMRect[] = [];
  collectVisibleDomRects(node, domRects);

  if (domRects.length > 0) {
    const stageRect = stage.getBoundingClientRect();
    const scaleX = stageRect.width > 0 ? stageWidth / stageRect.width : 1;
    const scaleY = stageRect.height > 0 ? stageHeight / stageRect.height : 1;
    const parentEl = node.parent?.element ?? stage;
    const parentRect = parentEl.getBoundingClientRect();

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const r of domRects) {
      minX = Math.min(minX, (r.left - parentRect.left) * scaleX);
      minY = Math.min(minY, (r.top - parentRect.top) * scaleY);
      maxX = Math.max(maxX, (r.right - parentRect.left) * scaleX);
      maxY = Math.max(maxY, (r.bottom - parentRect.top) * scaleY);
    }

    return {
      x: roundCoord(minX),
      y: roundCoord(minY),
      width: roundCoord(Math.max(0, maxX - minX)),
      height: roundCoord(Math.max(0, maxY - minY)),
    };
  }

  // Fallback for headless test environments (e.g. happy-dom) where getBoundingClientRect returns zeros.
  const measured = measureNodeInParent(node);
  return {
    x: roundCoord(measured.x),
    y: roundCoord(measured.y),
    width: roundCoord(measured.width),
    height: roundCoord(measured.height),
  };
}

export function syncBoundingTracker(node: HostNode, context: BoundingTrackerContext): BoundingRect {
  let state = trackerStates.get(node.ref);
  if (!state) {
    state = { lastBounds: null, observer: null, observed: new Set() };
    trackerStates.set(node.ref, state);
  }

  if (typeof ResizeObserver !== "undefined" && context.onChildResize) {
    if (!state.observer) {
      state.observer = new ResizeObserver(() => {
        context.onChildResize?.(node);
      });
    }
    const nextElements = new Set<HTMLElement>();
    if (node.element) {
      nextElements.add(node.element);
    }
    for (const child of node.children) {
      if (!child.isMetadata && child.element && child.props.visible !== false) {
        nextElements.add(child.element);
      }
    }
    for (const prevEl of state.observed) {
      if (!nextElements.has(prevEl)) {
        state.observer.unobserve(prevEl);
        state.observed.delete(prevEl);
      }
    }
    for (const el of nextElements) {
      if (!state.observed.has(el)) {
        state.observer.observe(el);
        state.observed.add(el);
      }
    }
  }

  const rect = measureBoundingTrackerRect(
    node,
    context.stage,
    context.stageWidth ?? DEFAULT_STAGE_WIDTH,
    context.stageHeight ?? DEFAULT_STAGE_HEIGHT
  );

  if (!rectsEqual(state.lastBounds, rect)) {
    const dispatched = context.dispatchFieldChange(node.ref, "boundsChange", rect);
    if (dispatched) {
      state.lastBounds = rect;
    }
  }

  return rect;
}

export function cleanupBoundingTracker(node: HostNode): void {
  const state = trackerStates.get(node.ref);
  if (state) {
    state.observer?.disconnect();
    state.observed.clear();
    trackerStates.delete(node.ref);
  }
}

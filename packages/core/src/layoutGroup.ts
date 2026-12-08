import type { HostNode } from "./nodes";
import { syncNodeTransform } from "./nodes";

export interface BoundingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const layoutObservers = new WeakMap<
  object,
  { observer: ResizeObserver; observed: Set<HTMLElement> }
>();

function asNumberTuple(value: unknown): [number, number] | undefined {
  if (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  ) {
    return [value[0], value[1]];
  }
  return undefined;
}

function getExplicitSize(node: HostNode): { width: number; height: number } {
  const { props, tag } = node;
  let width = 0;
  let height = 0;

  if (tag === "scrollingLabel") {
    if (typeof props.maxWidth === "number" && props.maxWidth > 0) {
      width = props.maxWidth;
    } else if (typeof props.width === "number" && props.width > 0) {
      width = props.width;
    }
  } else if (typeof props.width === "number" && props.width > 0) {
    width = props.width;
  }

  if (typeof props.height === "number" && props.height > 0) {
    height = props.height;
  }

  return { width, height };
}

function applyScaleToLocalRect(node: HostNode, local: BoundingRect): BoundingRect {
  const scale = asNumberTuple(node.props.scale);
  if (!scale || (scale[0] === 1 && scale[1] === 1)) {
    return local;
  }
  const center = asNumberTuple(node.props.scaleRotateCenter) ?? [0, 0];
  const x0 = center[0] + (local.x - center[0]) * scale[0];
  const x1 = center[0] + (local.x + local.width - center[0]) * scale[0];
  const y0 = center[1] + (local.y - center[1]) * scale[1];
  const y1 = center[1] + (local.y + local.height - center[1]) * scale[1];
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

export function measureNodeLocalBounds(node: HostNode): BoundingRect {
  if (node.isMetadata || !node.element || node.props.visible === false) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  if (node.tag === "layoutGroup" && node.layoutBounds) {
    return node.layoutBounds;
  }

  const { tag, element } = node;
  const { width: explicitW, height: explicitH } = getExplicitSize(node);

  if (
    tag === "rectangle" ||
    tag === "poster" ||
    tag === "label" ||
    tag === "simpleLabel" ||
    tag === "multiStyleLabel" ||
    tag === "scrollingLabel" ||
    tag === "scrollableText" ||
    tag === "busySpinner" ||
    tag === "blendedBusySpinner" ||
    tag === "video"
  ) {
    let w = explicitW > 0 ? explicitW : element.offsetWidth;
    let h = explicitH > 0 ? explicitH : element.offsetHeight;

    if (
      (tag === "label" || tag === "simpleLabel" || tag === "multiStyleLabel") &&
      node.measuredTextBounds
    ) {
      if (w === 0) {
        w = node.measuredTextBounds.width;
      }
      if (h === 0) {
        h = node.measuredTextBounds.height;
      }
    }

    if (tag === "busySpinner" || tag === "blendedBusySpinner") {
      if (w === 0) {
        w = 120;
      }
      if (h === 0) {
        h = 120;
      }
    }

    if (tag === "poster" && (w === 0 || h === 0)) {
      const img = element.querySelector<HTMLImageElement>(":scope > [data-rsg-poster-img]");
      if (img) {
        if (w === 0 && img.naturalWidth > 0) {
          w = img.naturalWidth;
        }
        if (h === 0 && img.naturalHeight > 0) {
          h = img.naturalHeight;
        }
      }
    }

    return { x: 0, y: 0, width: w, height: h };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const child of node.children) {
    if (child.isMetadata || !child.element || child.props.visible === false) {
      continue;
    }
    const rect = measureNodeInParent(child);
    if (rect.width === 0 && rect.height === 0 && child.children.length === 0) {
      continue;
    }
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }

  if (Number.isFinite(minX) && Number.isFinite(minY)) {
    return {
      x: minX,
      y: minY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    };
  }

  return {
    x: 0,
    y: 0,
    width: explicitW > 0 ? explicitW : element.offsetWidth,
    height: explicitH > 0 ? explicitH : element.offsetHeight,
  };
}

export function measureNodeInParent(node: HostNode): BoundingRect {
  if (node.isMetadata || !node.element || node.props.visible === false) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const scaled = applyScaleToLocalRect(node, measureNodeLocalBounds(node));
  const translation = node.layoutTranslation ?? asNumberTuple(node.props.translation) ?? [0, 0];
  return {
    x: translation[0] + scaled.x,
    y: translation[1] + scaled.y,
    width: scaled.width,
    height: scaled.height,
  };
}

export function measureNodeInStage(node: HostNode): BoundingRect {
  if (node.isMetadata || !node.element || node.props.visible === false) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const local = applyScaleToLocalRect(node, measureNodeLocalBounds(node));
  let offsetX = 0;
  let offsetY = 0;
  let current: HostNode | null = node;
  while (current && current.tag !== "anchor") {
    const t = current.layoutTranslation ?? asNumberTuple(current.props.translation) ?? [0, 0];
    offsetX += t[0];
    offsetY += t[1];
    current = current.parent;
  }

  return {
    x: offsetX + local.x,
    y: offsetY + local.y,
    width: local.width,
    height: local.height,
  };
}

function getSpacingAt(spacings: number[], index: number): number {
  if (spacings.length === 0) {
    return 0;
  }
  return spacings[Math.min(index, spacings.length - 1)] ?? 0;
}

function isEmptyGroupPlaceholder(node: HostNode): boolean {
  if (node.tag !== "group") {
    return false;
  }
  const { width, height } = getExplicitSize(node);
  if (width > 0 || height > 0) {
    return false;
  }
  return !node.children.some((c) => !c.isMetadata && c.props.visible !== false);
}

export function syncLayoutGroup(
  node: HostNode,
  onChildResize?: (layoutNode: HostNode) => void
): void {
  if (node.tag !== "layoutGroup" || !node.element) {
    return;
  }

  const props = node.props;
  const isHoriz = props.layoutDirection === "horiz";

  let horizAlign = typeof props.horizAlignment === "string" ? props.horizAlignment : "left";
  let vertAlign = typeof props.vertAlignment === "string" ? props.vertAlignment : "top";
  // SceneGraph coerces "custom" on the main layout axis back to the default start alignment.
  if (isHoriz && horizAlign === "custom") {
    horizAlign = "left";
  }
  if (!isHoriz && vertAlign === "custom") {
    vertAlign = "top";
  }

  const itemSpacings = Array.isArray(props.itemSpacings)
    ? (props.itemSpacings as unknown[]).filter((v): v is number => typeof v === "number")
    : [];
  const addAfter = props.addItemSpacingAfterChild !== false;

  const visibleChildren: HostNode[] = [];
  for (const child of node.children) {
    if (child.isMetadata || !child.element) {
      continue;
    }
    // @roku-sdk/solid emits empty <group> anchors for <Show>/conditional markers; skip them along with hidden nodes.
    if (child.props.visible === false || isEmptyGroupPlaceholder(child)) {
      if (child.layoutTranslation) {
        child.layoutTranslation = null;
        syncNodeTransform(child);
      }
      continue;
    }
    visibleChildren.push(child);
  }

  if (typeof ResizeObserver !== "undefined" && onChildResize) {
    let entry = layoutObservers.get(node.ref);
    if (!entry) {
      const observer = new ResizeObserver(() => {
        onChildResize(node);
      });
      entry = { observer, observed: new Set() };
      layoutObservers.set(node.ref, entry);
    }
    const nextElements = new Set(visibleChildren.map((c) => c.element!));
    for (const prevEl of entry.observed) {
      if (!nextElements.has(prevEl)) {
        entry.observer.unobserve(prevEl);
        entry.observed.delete(prevEl);
      }
    }
    for (const el of nextElements) {
      if (!entry.observed.has(el)) {
        entry.observer.observe(el);
        entry.observed.add(el);
      }
    }
  }

  if (visibleChildren.length === 0) {
    node.layoutBounds = { x: 0, y: 0, width: 0, height: 0 };
    return;
  }

  const measured = visibleChildren.map((child) =>
    applyScaleToLocalRect(child, measureNodeLocalBounds(child))
  );

  let totalMain = 0;
  for (let i = 0; i < visibleChildren.length; i++) {
    const box = measured[i];
    totalMain += isHoriz ? box.width : box.height;
    if (i < visibleChildren.length - 1 || addAfter) {
      totalMain += getSpacingAt(itemSpacings, i);
    }
  }

  let cursor = 0;
  if (isHoriz) {
    if (horizAlign === "center") {
      cursor = -totalMain / 2;
    } else if (horizAlign === "right") {
      cursor = -totalMain;
    }
  } else {
    if (vertAlign === "center") {
      cursor = -totalMain / 2;
    } else if (vertAlign === "bottom") {
      cursor = -totalMain;
    }
  }

  const startMain = cursor;
  let minCross = Number.POSITIVE_INFINITY;
  let maxCross = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < visibleChildren.length; i++) {
    const child = visibleChildren[i];
    const box = measured[i];
    const ownTranslation = asNumberTuple(child.props.translation) ?? [0, 0];
    let tx: number;
    let ty: number;

    if (isHoriz) {
      tx = cursor - box.x;
      if (vertAlign === "center") {
        ty = -box.height / 2 - box.y;
      } else if (vertAlign === "bottom") {
        ty = -box.height - box.y;
      } else if (vertAlign === "custom") {
        ty = ownTranslation[1];
      } else {
        ty = -box.y;
      }

      const placedTop = ty + box.y;
      minCross = Math.min(minCross, placedTop);
      maxCross = Math.max(maxCross, placedTop + box.height);

      cursor += box.width + (i < visibleChildren.length - 1 || addAfter ? getSpacingAt(itemSpacings, i) : 0);
    } else {
      ty = cursor - box.y;
      if (horizAlign === "center") {
        tx = -box.width / 2 - box.x;
      } else if (horizAlign === "right") {
        tx = -box.width - box.x;
      } else if (horizAlign === "custom") {
        tx = ownTranslation[0];
      } else {
        tx = -box.x;
      }

      const placedLeft = tx + box.x;
      minCross = Math.min(minCross, placedLeft);
      maxCross = Math.max(maxCross, placedLeft + box.width);

      cursor += box.height + (i < visibleChildren.length - 1 || addAfter ? getSpacingAt(itemSpacings, i) : 0);
    }

    child.layoutTranslation = [tx, ty];
    syncNodeTransform(child);
  }

  const crossStart = Number.isFinite(minCross) ? minCross : 0;
  const crossSpan = Number.isFinite(maxCross) ? Math.max(0, maxCross - crossStart) : 0;

  node.layoutBounds = isHoriz
    ? { x: startMain, y: crossStart, width: totalMain, height: crossSpan }
    : { x: crossStart, y: startMain, width: crossSpan, height: totalMain };
}

export function cleanupLayoutGroup(node: HostNode): void {
  const entry = layoutObservers.get(node.ref);
  if (entry) {
    entry.observer.disconnect();
    entry.observed.clear();
    layoutObservers.delete(node.ref);
  }
  node.layoutBounds = undefined;
}

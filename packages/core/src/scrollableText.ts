import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import {
  DEFAULT_SYSTEM_FONT_FAMILY,
  resolveFontProp,
  type FontLoadErrorHandler,
} from "./fonts.js";
import type { HostNode } from "./nodes.js";
import { computeLabelLayout } from "./textLayout.js";

const DEFAULT_LINE_SPACING = 8;
const SCROLLBAR_WIDTH = 10;
const SCROLLBAR_GAP = 12;
const MIN_THUMB_HEIGHT = 24;

interface ScrollableTextState {
  node: HostNode;
  scrollOffset: number;
  maxScroll: number;
  viewportHeight: number;
  contentHeight: number;
  lineStep: number;
  lastPropOffset?: number;
  wheelHandler?: (event: WheelEvent) => void;
}

interface DocKeyRegistry {
  nodes: Set<ScrollableTextState>;
  onKeyDown: (event: KeyboardEvent) => void;
}

const states = new Map<object, ScrollableTextState>();
const docKeyRegistries = new WeakMap<Document, DocKeyRegistry>();

function isModalDialogVisible(el: HTMLElement): boolean {
  const stage = el.closest("[data-rsg-stage]");
  return Boolean(stage?.querySelector("[data-rsg-dialog]"));
}

function getOrCreateDocKeyRegistry(doc: Document): DocKeyRegistry {
  let reg = docKeyRegistries.get(doc);
  if (reg) {
    return reg;
  }

  const nodes = new Set<ScrollableTextState>();
  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "PageDown" &&
      event.key !== "PageUp"
    ) {
      return;
    }

    for (const state of nodes) {
      const { node } = state;
      if (!node.focused || node.props.visible === false || !node.element?.isConnected) {
        continue;
      }
      if (isModalDialogVisible(node.element)) {
        continue;
      }
      if (state.maxScroll <= 0) {
        continue;
      }

      const delta =
        event.key === "ArrowDown"
          ? state.lineStep
          : event.key === "ArrowUp"
            ? -state.lineStep
            : event.key === "PageDown"
              ? Math.max(state.lineStep, state.viewportHeight - state.lineStep)
              : -Math.max(state.lineStep, state.viewportHeight - state.lineStep);

      const next = clampOffset(state.scrollOffset + delta, state.maxScroll);
      if (next !== state.scrollOffset) {
        state.scrollOffset = next;
        applyScrollPositionToDom(state);
        event.preventDefault();
      }
    }
  };

  const target = doc.defaultView ?? doc;
  target.addEventListener("keydown", onKeyDown as EventListener);

  reg = { nodes, onKeyDown };
  docKeyRegistries.set(doc, reg);
  return reg;
}

function clampOffset(offset: number, maxScroll: number): number {
  if (!Number.isFinite(offset) || maxScroll <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(maxScroll, Math.round(offset)));
}

function applyScrollPositionToDom(state: ScrollableTextState): void {
  const el = state.node.element;
  if (!el) {
    return;
  }

  const contentEl = el.querySelector<HTMLDivElement>(
    ":scope > [data-rsg-scrollable-viewport] > [data-rsg-scrollable-content]"
  );
  const thumbEl = el.querySelector<HTMLDivElement>(
    ":scope > [data-rsg-scrollbar-track] > [data-rsg-scrollbar-thumb]"
  );

  el.dataset.rsgScrollOffset = String(state.scrollOffset);
  el.dataset.rsgMaxScroll = String(state.maxScroll);
  el.dataset.rsgHasScrollbar = state.maxScroll > 0 ? "true" : "false";

  if (contentEl) {
    if (state.maxScroll > 0) {
      contentEl.style.transform = `translateY(${-state.scrollOffset}px)`;
    } else {
      const vertAlign = typeof state.node.props.vertAlign === "string" ? state.node.props.vertAlign : "top";
      let offsetY = 0;
      if (vertAlign === "center" && state.viewportHeight > state.contentHeight) {
        offsetY = Math.round((state.viewportHeight - state.contentHeight) / 2);
      } else if (vertAlign === "bottom" && state.viewportHeight > state.contentHeight) {
        offsetY = Math.round(state.viewportHeight - state.contentHeight);
      }
      contentEl.style.transform = offsetY !== 0 ? `translateY(${offsetY}px)` : "";
    }
  }

  if (thumbEl && state.maxScroll > 0 && state.viewportHeight > 0 && state.contentHeight > 0) {
    const thumbHeight = Math.max(
      MIN_THUMB_HEIGHT,
      Math.min(
        state.viewportHeight,
        Math.round((state.viewportHeight / state.contentHeight) * state.viewportHeight)
      )
    );
    const trackSpan = Math.max(0, state.viewportHeight - thumbHeight);
    const thumbTop = Math.round((state.scrollOffset / state.maxScroll) * trackSpan);
    thumbEl.style.height = `${thumbHeight}px`;
    thumbEl.style.transform = `translateY(${thumbTop}px)`;
  }
}

export function setScrollableTextOffset(node: HostNode, offset: number): number {
  const state = states.get(node.ref);
  if (!state) {
    return 0;
  }
  state.scrollOffset = clampOffset(offset, state.maxScroll);
  applyScrollPositionToDom(state);
  return state.scrollOffset;
}

export function scrollScrollableTextBy(node: HostNode, deltaY: number): number {
  const state = states.get(node.ref);
  if (!state) {
    return 0;
  }
  state.scrollOffset = clampOffset(state.scrollOffset + deltaY, state.maxScroll);
  applyScrollPositionToDom(state);
  return state.scrollOffset;
}

export function getScrollableTextState(
  node: HostNode
): { scrollOffset: number; maxScroll: number; hasScrollbar: boolean } | undefined {
  const state = states.get(node.ref);
  if (!state) {
    return undefined;
  }
  return {
    scrollOffset: state.scrollOffset,
    maxScroll: state.maxScroll,
    hasScrollbar: state.maxScroll > 0,
  };
}

export function syncScrollableTextNode(
  node: HostNode,
  options: {
    pkgBaseUrl: string;
    defaultFontFamily?: string;
    onFontLoaded?: () => void;
    onFontError?: FontLoadErrorHandler;
  }
): void {
  const el = node.element;
  if (!el) {
    return;
  }

  const doc = el.ownerDocument;
  const { props } = node;
  const defaultFontFamily = options.defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY;

  const font = resolveFontProp(
    props.font,
    doc,
    options.pkgBaseUrl,
    options.onFontLoaded,
    defaultFontFamily,
    options.onFontError
  );
  const resolvedFont = font ?? {
    fontFamily: defaultFontFamily,
    fontSize: 28,
    fontWeight: "400",
  };
  const cssColor =
    parseRsgColor(props.color as string | number | null | undefined) ?? "#ddddddff";

  const width = typeof props.width === "number" && props.width > 0 ? props.width : 0;
  const height = typeof props.height === "number" && props.height > 0 ? props.height : 0;
  const lineSpacing =
    typeof props.lineSpacing === "number" ? props.lineSpacing : DEFAULT_LINE_SPACING;
  const horizAlign = typeof props.horizAlign === "string" ? props.horizAlign : "left";
  const text = typeof props.text === "string" ? props.text : "";

  el.style.display = "flex";
  el.style.flexDirection = "row";
  el.style.alignItems = "stretch";
  el.style.overflow = "hidden";
  el.style.fontFamily = resolvedFont.fontFamily;
  el.style.fontSize = `${resolvedFont.fontSize}px`;
  el.style.fontWeight = resolvedFont.fontWeight ?? "400";
  el.style.color = cssColor;
  if (width > 0) {
    el.style.width = `${width}px`;
  }
  if (height > 0) {
    el.style.height = `${height}px`;
  }

  // First pass without scrollbar; if text overflows viewport height, reserve scrollbar width.
  let layout = computeLabelLayout(
    { text, width, height: 0, wrap: width > 0, lineSpacing },
    resolvedFont,
    doc,
    { defaultFontFamily }
  );
  const viewportHeight = height > 0 ? height : layout.height;
  let hasScrollbar = height > 0 && layout.height > height;

  if (hasScrollbar && width > SCROLLBAR_WIDTH + SCROLLBAR_GAP) {
    layout = computeLabelLayout(
      {
        text,
        width: width - SCROLLBAR_WIDTH - SCROLLBAR_GAP,
        height: 0,
        wrap: true,
        lineSpacing,
      },
      resolvedFont,
      doc,
      { defaultFontFamily }
    );
    hasScrollbar = layout.height > height;
  }

  let viewport = el.querySelector<HTMLDivElement>(":scope > [data-rsg-scrollable-viewport]");
  if (!viewport) {
    viewport = doc.createElement("div");
    viewport.dataset.rsgScrollableViewport = "";
    Object.assign(viewport.style, {
      position: "relative",
      flex: "1 1 auto",
      minWidth: "0",
      height: "100%",
      overflow: "hidden",
    });
    el.appendChild(viewport);
  }

  let content = viewport.querySelector<HTMLDivElement>(":scope > [data-rsg-scrollable-content]");
  if (!content) {
    content = doc.createElement("div");
    content.dataset.rsgScrollableContent = "";
    Object.assign(content.style, {
      display: "flex",
      flexDirection: "column",
      width: "100%",
      willChange: "transform",
    });
    viewport.appendChild(content);
  }

  content.style.gap = `${layout.lineSpacing}px`;
  content.style.textAlign =
    horizAlign === "center" ? "center" : horizAlign === "right" ? "right" : "left";
  content.textContent = "";

  for (const line of layout.drawnLines) {
    const lineEl = doc.createElement("span");
    lineEl.dataset.rsgLabelLine = "";
    lineEl.style.display = "block";
    lineEl.style.width = "100%";
    lineEl.style.height = `${layout.lineHeight}px`;
    lineEl.style.lineHeight = `${layout.lineHeight}px`;
    lineEl.style.whiteSpace = "pre";
    lineEl.textContent = line;
    content.appendChild(lineEl);
  }

  let track = el.querySelector<HTMLDivElement>(":scope > [data-rsg-scrollbar-track]");
  if (hasScrollbar) {
    if (!track) {
      track = doc.createElement("div");
      track.dataset.rsgScrollbarTrack = "";
      Object.assign(track.style, {
        position: "relative",
        flex: "0 0 auto",
        width: `${SCROLLBAR_WIDTH}px`,
        marginLeft: `${SCROLLBAR_GAP}px`,
        height: "100%",
        borderRadius: `${Math.round(SCROLLBAR_WIDTH / 2)}px`,
        backgroundColor: "rgba(148, 163, 184, 0.22)",
        overflow: "hidden",
      });
      el.appendChild(track);
    }

    const trackUri =
      typeof props.scrollbarTrackBitmapUri === "string" && props.scrollbarTrackBitmapUri.length > 0
        ? resolveAssetUrl(props.scrollbarTrackBitmapUri, options.pkgBaseUrl)
        : "";
    if (trackUri) {
      track.style.backgroundImage = `url(${JSON.stringify(trackUri)})`;
      track.style.backgroundSize = "100% 100%";
      track.style.backgroundColor = "transparent";
    } else {
      track.style.backgroundImage = "";
      track.style.backgroundColor = "rgba(148, 163, 184, 0.22)";
    }

    let thumb = track.querySelector<HTMLDivElement>(":scope > [data-rsg-scrollbar-thumb]");
    if (!thumb) {
      thumb = doc.createElement("div");
      thumb.dataset.rsgScrollbarThumb = "";
      Object.assign(thumb.style, {
        position: "absolute",
        left: "0",
        top: "0",
        width: "100%",
        borderRadius: `${Math.round(SCROLLBAR_WIDTH / 2)}px`,
        backgroundColor: "rgba(226, 232, 240, 0.85)",
      });
      track.appendChild(thumb);
    }

    const thumbUri =
      typeof props.scrollbarThumbBitmapUri === "string" && props.scrollbarThumbBitmapUri.length > 0
        ? resolveAssetUrl(props.scrollbarThumbBitmapUri, options.pkgBaseUrl)
        : "";
    if (thumbUri) {
      thumb.style.backgroundImage = `url(${JSON.stringify(thumbUri)})`;
      thumb.style.backgroundSize = "100% 100%";
      thumb.style.backgroundColor = "transparent";
    } else {
      thumb.style.backgroundImage = "";
      thumb.style.backgroundColor = node.focused
        ? "rgba(248, 250, 252, 0.95)"
        : "rgba(203, 213, 225, 0.72)";
    }
  } else {
    track?.remove();
  }

  const contentHeight = layout.height;
  const maxScroll = Math.max(0, Math.ceil(contentHeight - viewportHeight));
  const lineStep =
    typeof props.scrollSpeed === "number" && props.scrollSpeed > 0
      ? props.scrollSpeed
      : layout.lineHeight + layout.lineSpacing;

  let state = states.get(node.ref);
  if (!state) {
    state = {
      node,
      scrollOffset: 0,
      maxScroll,
      viewportHeight,
      contentHeight,
      lineStep,
    };
    const wheelHandler = (event: WheelEvent) => {
      if (state!.maxScroll <= 0) {
        return;
      }
      const next = clampOffset(state!.scrollOffset + event.deltaY, state!.maxScroll);
      if (next !== state!.scrollOffset) {
        state!.scrollOffset = next;
        applyScrollPositionToDom(state!);
        event.preventDefault();
      }
    };
    state.wheelHandler = wheelHandler;
    el.addEventListener("wheel", wheelHandler, { passive: false });
    states.set(node.ref, state);
    getOrCreateDocKeyRegistry(doc).nodes.add(state);
  } else {
    state.maxScroll = maxScroll;
    state.viewportHeight = viewportHeight;
    state.contentHeight = contentHeight;
    state.lineStep = lineStep;
  }

  const propOffset =
    typeof props.scrollOffset === "number" && Number.isFinite(props.scrollOffset)
      ? props.scrollOffset
      : undefined;
  if (propOffset !== undefined && propOffset !== state.lastPropOffset) {
    state.lastPropOffset = propOffset;
    state.scrollOffset = clampOffset(propOffset, maxScroll);
  } else {
    state.scrollOffset = clampOffset(state.scrollOffset, maxScroll);
  }

  applyScrollPositionToDom(state);
}

export function cleanupScrollableTextNode(node: HostNode): void {
  const state = states.get(node.ref);
  if (!state) {
    return;
  }
  states.delete(node.ref);
  if (node.element && state.wheelHandler) {
    node.element.removeEventListener("wheel", state.wheelHandler);
  }
  const doc = node.element?.ownerDocument;
  if (doc) {
    const reg = docKeyRegistries.get(doc);
    if (reg) {
      reg.nodes.delete(state);
      if (reg.nodes.size === 0) {
        const target = doc.defaultView ?? doc;
        target.removeEventListener("keydown", reg.onKeyDown as EventListener);
        docKeyRegistries.delete(doc);
      }
    }
  }
}

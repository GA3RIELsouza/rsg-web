import { DEFAULT_SYSTEM_FONT_FAMILY } from "./fonts.js";

export const DEFAULT_STAGE_WIDTH = 1920;
export const DEFAULT_STAGE_HEIGHT = 1080;
export const HD_STAGE_WIDTH = 1280;
export const HD_STAGE_HEIGHT = 720;

export interface StageOptions {
  width?: number;
  height?: number;
  backgroundColor?: string;
  fontFamily?: string;
}

export interface StageHandle {
  wrapper: HTMLDivElement;
  stage: HTMLDivElement;
  root: HTMLDivElement;
  readonly width: number;
  readonly height: number;
  fontFamily: string;
  updateScale: () => number;
  setResolution: (width: number, height: number) => void;
  onResolutionChange: (listener: (width: number, height: number) => void) => () => void;
  destroy: () => void;
}

const styledDocs = new WeakSet<Document>();

function ensureStageStylesheet(doc: Document): void {
  if (styledDocs.has(doc)) {
    return;
  }
  styledDocs.add(doc);
  const style = doc.createElement("style");
  style.dataset.rsgStageStyles = "";
  // SceneGraph visible=false hides the entire subtree; CSS visibility:hidden allows visible descendants to leak through.
  style.textContent = `[data-rsg-visible="false"] { display: none !important; }\n`;
  (doc.head ?? doc.documentElement).appendChild(style);
}

export function createStage(container: HTMLElement, options: StageOptions = {}): StageHandle {
  let width = options.width ?? DEFAULT_STAGE_WIDTH;
  let height = options.height ?? DEFAULT_STAGE_HEIGHT;
  const backgroundColor = options.backgroundColor ?? "#000000";
  const fontFamily = options.fontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY;
  const doc = container.ownerDocument;
  ensureStageStylesheet(doc);
  const resolutionListeners = new Set<(w: number, h: number) => void>();

  const wrapper = doc.createElement("div");
  wrapper.dataset.rsgStageWrapper = "";
  Object.assign(wrapper.style, {
    position: "relative",
    width: "100%",
    height: "100%",
    overflow: "hidden",
    backgroundColor: "#0a0a0c",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  });

  const viewport = doc.createElement("div");
  viewport.dataset.rsgStageViewport = "";
  Object.assign(viewport.style, {
    position: "relative",
    overflow: "hidden",
    backgroundColor,
    boxShadow: "0 20px 60px rgba(0, 0, 0, 0.55)",
  });

  const stage = doc.createElement("div");
  stage.dataset.rsgStage = `${width}x${height}`;
  Object.assign(stage.style, {
    position: "relative",
    width: `${width}px`,
    height: `${height}px`,
    overflow: "hidden",
    transformOrigin: "top left",
    backgroundColor,
    color: "#ffffff",
    fontFamily,
    userSelect: "none",
  });

  const root = doc.createElement("div");
  root.dataset.rsgNode = "anchor";
  Object.assign(root.style, {
    position: "absolute",
    inset: "0",
  });

  stage.appendChild(root);
  viewport.appendChild(stage);
  wrapper.appendChild(viewport);
  container.appendChild(wrapper);

  const updateScale = (): number => {
    const rect = wrapper.getBoundingClientRect();
    const availableW = rect.width || width;
    const availableH = rect.height || height;
    const scale = Math.min(availableW / width, availableH / height);
    viewport.style.width = `${Math.round(width * scale)}px`;
    viewport.style.height = `${Math.round(height * scale)}px`;
    stage.style.transform = `scale(${scale})`;
    return scale;
  };

  const setResolution = (nextWidth: number, nextHeight: number): void => {
    if (!Number.isFinite(nextWidth) || !Number.isFinite(nextHeight) || nextWidth <= 0 || nextHeight <= 0) {
      return;
    }
    const normalizedW = Math.round(nextWidth);
    const normalizedH = Math.round(nextHeight);
    if (normalizedW === width && normalizedH === height) {
      updateScale();
      return;
    }
    width = normalizedW;
    height = normalizedH;
    stage.dataset.rsgStage = `${width}x${height}`;
    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    updateScale();
    for (const listener of resolutionListeners) {
      try {
        listener(width, height);
      } catch {
        // Keep stage updates resilient to observer errors.
      }
    }
  };

  let resizeObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      updateScale();
    });
    resizeObserver.observe(wrapper);
  }

  updateScale();

  return {
    wrapper,
    stage,
    root,
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    fontFamily,
    updateScale,
    setResolution,
    onResolutionChange: (listener) => {
      resolutionListeners.add(listener);
      return () => {
        resolutionListeners.delete(listener);
      };
    },
    destroy: () => {
      resolutionListeners.clear();
      resizeObserver?.disconnect();
      wrapper.remove();
    },
  };
}

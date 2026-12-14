import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import { DEFAULT_SYSTEM_FONT_FAMILY } from "./fonts.js";
import type { HostNode, HostPropValue } from "./nodes.js";
import { DEFAULT_STAGE_WIDTH } from "./stage.js";

export const MEDIA_HELPER_VISUAL_TAGS = new Set<string>([
  "bifDisplay",
  "trickPlayBar",
  "progressBar",
]);

export const MEDIA_HELPER_ALL_TAGS = new Set<string>([
  "soundEffect",
  "bifDisplay",
  "trickPlayBar",
  "progressBar",
]);

export function isMediaHelperVisualTag(tag: string): boolean {
  return MEDIA_HELPER_VISUAL_TAGS.has(tag);
}

export function isMediaHelperTag(tag: string): boolean {
  return MEDIA_HELPER_ALL_TAGS.has(tag);
}

export type MediaHelperFieldDispatcher = (
  nodeRef: object,
  fieldName: string,
  value: unknown
) => boolean;

export type SoundEffectState =
  | "none"
  | "playing"
  | "stopped"
  | "finished"
  | "toomanysounds"
  | "notready";

export type SoundEffectLoadStatus = "none" | "loading" | "ready" | "failed" | "flushed";

export interface MediaHelpersControllerOptions {
  pkgBaseUrl: string;
  stageWidth?: number;
  defaultFontFamily?: string;
  dispatchFieldChange: MediaHelperFieldDispatcher;
}

export interface MediaHelpersController {
  syncNode: (node: HostNode) => void;
  notifyPropWritten: (node: HostNode, propName: string, value: HostPropValue) => void;
  removeNode: (node: HostNode) => void;
  setStageSize: (width: number) => void;
  getActiveSoundCount: () => number;
  dispose: () => void;
}

const MAX_SIMULTANEOUS_SOUNDS = 4;

interface SoundEffectEntry {
  node: HostNode;
  audio: HTMLAudioElement | null;
  state: SoundEffectState;
  loadStatus: SoundEffectLoadStatus;
  lastUri: string;
  lastControlProp: string;
  pendingControl: string | null;
  finishTimer: ReturnType<typeof setTimeout> | null;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asPositiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function colorOr(value: unknown, fallback: string): string {
  return parseRsgColor(value as string | number | null | undefined) ?? fallback;
}

function getOrCreateHelperRoot(el: HTMLElement): HTMLDivElement {
  let root = el.querySelector<HTMLDivElement>(":scope > [data-rsg-media-helper-root]");
  if (!root) {
    root = el.ownerDocument.createElement("div");
    root.dataset.rsgMediaHelperRoot = "";
    Object.assign(root.style, {
      position: "relative",
      width: "100%",
      height: "100%",
      boxSizing: "border-box",
    });
    el.insertBefore(root, el.firstChild);
  }
  return root;
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function createMediaHelpersController(
  options: MediaHelpersControllerOptions
): MediaHelpersController {
  const { pkgBaseUrl, dispatchFieldChange } = options;
  let stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;
  const defaultFontFamily = options.defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY;

  const soundEffects = new Map<object, SoundEffectEntry>();
  const playingSounds = new Set<object>();
  const lastBifRequest = new Map<object, number>();

  const isHd = () => stageWidth <= 1280;

  const clearSoundTimer = (entry: SoundEffectEntry) => {
    if (entry.finishTimer !== null) {
      clearTimeout(entry.finishTimer);
      entry.finishTimer = null;
    }
  };

  const setSoundState = (entry: SoundEffectEntry, next: SoundEffectState, force = false) => {
    if (next === "playing") {
      playingSounds.add(entry.node.ref);
    } else {
      playingSounds.delete(entry.node.ref);
    }
    if (entry.state !== next || force) {
      entry.state = next;
      dispatchFieldChange(entry.node.ref, "state", next);
    }
  };

  const setSoundLoadStatus = (entry: SoundEffectEntry, next: SoundEffectLoadStatus) => {
    if (entry.loadStatus !== next) {
      entry.loadStatus = next;
      dispatchFieldChange(entry.node.ref, "loadStatus", next);
    }
  };

  const getOrCreateSoundEntry = (node: HostNode): SoundEffectEntry => {
    let entry = soundEffects.get(node.ref);
    if (!entry) {
      entry = {
        node,
        audio: null,
        state: "none",
        loadStatus: "none",
        lastUri: "",
        lastControlProp: "none",
        pendingControl: null,
        finishTimer: null,
      };
      soundEffects.set(node.ref, entry);
    }
    return entry;
  };

  const applySoundVolume = (entry: SoundEffectEntry) => {
    if (!entry.audio) {
      return;
    }
    const vol = Math.max(0, Math.min(100, asNumber(entry.node.props.volume, 50)));
    entry.audio.volume = vol / 100;
  };

  const executeSoundControl = (entry: SoundEffectEntry, cmd: string) => {
    if (cmd === "stop") {
      clearSoundTimer(entry);
      if (entry.audio) {
        try {
          entry.audio.pause();
          entry.audio.currentTime = 0;
        } catch {
          // Ignore media reset failures in headless environments.
        }
      }
      if (entry.state === "playing") {
        setSoundState(entry, "stopped");
      }
      return;
    }

    if (cmd !== "play") {
      return;
    }

    // Hardware-verified on Roku OS 16.0.4: playing with empty URI leaves state="none".
    if (!entry.lastUri) {
      return;
    }

    if (entry.loadStatus !== "ready") {
      setSoundState(entry, "notready", true);
      return;
    }

    const alreadyPlaying = playingSounds.has(entry.node.ref);
    if (!alreadyPlaying && playingSounds.size >= MAX_SIMULTANEOUS_SOUNDS) {
      setSoundState(entry, "toomanysounds", true);
      return;
    }

    clearSoundTimer(entry);
    applySoundVolume(entry);

    if (entry.audio) {
      try {
        entry.audio.currentTime = 0;
      } catch {
        // Ignore seek failures before decode.
      }
      try {
        const result = entry.audio.play();
        if (result && typeof result.catch === "function") {
          result.catch(() => {
            // Autoplay-blocked or headless DOM; transition deterministically via fallback timer.
          });
        }
      } catch {
        // Headless DOM without HTMLMediaElement.play().
      }
    }

    setSoundState(entry, "playing", alreadyPlaying);
  };

  const syncSoundEffectNode = (node: HostNode): void => {
    const entry = getOrCreateSoundEntry(node);
    const rawUri = typeof node.props.uri === "string" ? node.props.uri.trim() : "";

    if (rawUri !== entry.lastUri) {
      clearSoundTimer(entry);
      playingSounds.delete(node.ref);
      if (entry.audio) {
        try {
          entry.audio.pause();
          entry.audio.src = "";
        } catch {
          // Ignore cleanup errors.
        }
        entry.audio = null;
      }
      entry.lastUri = rawUri;

      if (!rawUri) {
        setSoundLoadStatus(entry, "none");
        setSoundState(entry, "none");
      } else {
        setSoundLoadStatus(entry, "loading");
        const resolved = resolveAssetUrl(rawUri, pkgBaseUrl);

        if (typeof Audio !== "undefined") {
          try {
            const audio = new Audio(resolved);
            audio.preload = "auto";
            audio.addEventListener("ended", () => {
              if (entry.state === "playing") {
                setSoundState(entry, "finished");
              }
            });
            audio.addEventListener("error", () => {
              if (entry.lastUri === rawUri) {
                setSoundLoadStatus(entry, "failed");
              }
            });
            entry.audio = audio;
            applySoundVolume(entry);
          } catch {
            entry.audio = null;
          }
        }

        setSoundLoadStatus(entry, "ready");
      }
    } else {
      applySoundVolume(entry);
    }

    const propControl =
      typeof node.props.control === "string" ? node.props.control.toLowerCase() : "none";
    const pending = entry.pendingControl;
    entry.pendingControl = null;

    if (pending !== null) {
      entry.lastControlProp = pending;
      if (pending === "play" || pending === "stop") {
        executeSoundControl(entry, pending);
      }
    } else if (propControl !== entry.lastControlProp) {
      entry.lastControlProp = propControl;
      if (propControl === "play" || propControl === "stop") {
        executeSoundControl(entry, propControl);
      }
    }
  };

  const syncProgressBarNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const hd = isHd();
    const props = node.props;
    const width = asPositiveNumber(props.width) ?? (hd ? 420 : 630);
    const height = asPositiveNumber(props.height) ?? (hd ? 12 : 18);
    const rawPct = asNumber(props.percentage, 0);
    // Roku ProgressBar.percentage is 0.0..100.0; clamp safely into [0, 100].
    const pct = Math.max(0, Math.min(100, rawPct));

    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    el.dataset.rsgProgressPercentage = String(pct);
    node.layoutBounds = { x: 0, y: 0, width, height };

    const root = getOrCreateHelperRoot(el);
    root.innerHTML = "";

    const trackBg = colorOr(
      props.trackBlendColor ?? props.emptyBarBlendColor,
      "rgba(255, 255, 255, 0.22)"
    );
    const trackUri =
      typeof props.trackImageUri === "string" && props.trackImageUri
        ? resolveAssetUrl(props.trackImageUri, pkgBaseUrl)
        : typeof props.emptyBarImageUri === "string" && props.emptyBarImageUri
          ? resolveAssetUrl(props.emptyBarImageUri, pkgBaseUrl)
          : "";
    const fillBg = colorOr(props.filledBarBlendColor, "#38bdf8ff");
    const fillUri =
      typeof props.filledBarImageUri === "string" && props.filledBarImageUri
        ? resolveAssetUrl(props.filledBarImageUri, pkgBaseUrl)
        : "";

    const radius = `${Math.round(height / 2)}px`;
    Object.assign(root.style, {
      borderRadius: radius,
      overflow: "hidden",
      backgroundColor: trackBg,
      backgroundImage: trackUri ? `url("${trackUri}")` : "",
      backgroundSize: trackUri ? "100% 100%" : "",
    });

    const fill = el.ownerDocument.createElement("div");
    fill.dataset.rsgProgressFill = "";
    Object.assign(fill.style, {
      width: `${pct}%`,
      height: "100%",
      borderRadius: radius,
      backgroundColor: fillBg,
      backgroundImage: fillUri ? `url("${fillUri}")` : "",
      backgroundSize: fillUri ? "100% 100%" : "",
    });
    root.appendChild(fill);
  };

  const syncTrickPlayBarNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const hd = isHd();
    const props = node.props;
    const width = asPositiveNumber(props.width) ?? Math.round(stageWidth * 0.85);
    const height = asPositiveNumber(props.height) ?? (hd ? 64 : 96);

    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    node.layoutBounds = { x: 0, y: 0, width, height };

    const position = Math.max(0, asNumber(props.position, 0));
    const duration = Math.max(0, asNumber(props.duration, 100));
    const pct = duration > 0 ? Math.max(0, Math.min(100, (position / duration) * 100)) : 0;

    const root = getOrCreateHelperRoot(el);
    root.innerHTML = "";

    const trackBg = colorOr(props.trackBlendColor, "rgba(255, 255, 255, 0.25)");
    const fillBg = colorOr(props.filledBarBlendColor, "#38bdf8ff");
    const thumbBg = colorOr(props.thumbBlendColor, "#ffffffff");
    const markerBg = colorOr(props.currentTimeMarkerBlendColor, "#f8fafcff");
    const textColor = colorOr(props.textColor, "#e2e8f0ff");
    const trackUri =
      typeof props.trackImageUri === "string" && props.trackImageUri
        ? resolveAssetUrl(props.trackImageUri, pkgBaseUrl)
        : "";
    const fillUri =
      typeof props.filledBarImageUri === "string" && props.filledBarImageUri
        ? resolveAssetUrl(props.filledBarImageUri, pkgBaseUrl)
        : "";

    Object.assign(root.style, {
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      gap: `${hd ? 8 : 12}px`,
      padding: `0 ${hd ? 16 : 24}px`,
      fontFamily: defaultFontFamily,
    });

    const track = el.ownerDocument.createElement("div");
    track.dataset.rsgTrickplayTrack = "";
    const barHeight = hd ? 10 : 14;
    Object.assign(track.style, {
      position: "relative",
      width: "100%",
      height: `${barHeight}px`,
      borderRadius: `${Math.round(barHeight / 2)}px`,
      backgroundColor: trackBg,
      backgroundImage: trackUri ? `url("${trackUri}")` : "",
      backgroundSize: trackUri ? "100% 100%" : "",
    });

    const fill = el.ownerDocument.createElement("div");
    fill.dataset.rsgTrickplayFill = "";
    Object.assign(fill.style, {
      width: `${pct}%`,
      height: "100%",
      borderRadius: `${Math.round(barHeight / 2)}px`,
      backgroundColor: fillBg,
      backgroundImage: fillUri ? `url("${fillUri}")` : "",
      backgroundSize: fillUri ? "100% 100%" : "",
    });
    track.appendChild(fill);

    const thumbSize = hd ? 18 : 24;
    const thumb = el.ownerDocument.createElement("div");
    thumb.dataset.rsgTrickplayThumb = "";
    Object.assign(thumb.style, {
      position: "absolute",
      left: `${pct}%`,
      top: "50%",
      width: `${thumbSize}px`,
      height: `${thumbSize}px`,
      transform: "translate(-50%, -50%)",
      borderRadius: "50%",
      backgroundColor: thumbBg,
      border: `2px solid ${markerBg}`,
    });
    track.appendChild(thumb);

    const timeRow = el.ownerDocument.createElement("div");
    timeRow.dataset.rsgTrickplayTime = "";
    Object.assign(timeRow.style, {
      display: "flex",
      justifyContent: "space-between",
      color: textColor,
      fontSize: `${hd ? 16 : 22}px`,
      fontVariantNumeric: "tabular-nums",
    });
    const posSpan = el.ownerDocument.createElement("span");
    posSpan.textContent = formatSeconds(position);
    const durSpan = el.ownerDocument.createElement("span");
    durSpan.textContent = formatSeconds(duration);
    timeRow.appendChild(posSpan);
    timeRow.appendChild(durSpan);

    root.appendChild(track);
    root.appendChild(timeRow);
  };

  const syncBifDisplayNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const hd = isHd();
    const props = node.props;
    const width = asPositiveNumber(props.width) ?? (hd ? 320 : 480);
    const height = asPositiveNumber(props.height) ?? (hd ? 180 : 270);

    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    node.layoutBounds = { x: 0, y: 0, width, height };

    const root = getOrCreateHelperRoot(el);
    root.innerHTML = "";

    const bgColor = colorOr(props.frameBgBlendColor, "rgba(15, 23, 42, 0.85)");
    const bgUri =
      typeof props.frameBgImageUri === "string" && props.frameBgImageUri
        ? resolveAssetUrl(props.frameBgImageUri, pkgBaseUrl)
        : "";
    const lastOffset = lastBifRequest.get(node.ref);

    Object.assign(root.style, {
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: "6px",
      backgroundColor: bgColor,
      backgroundImage: bgUri ? `url("${bgUri}")` : "",
      backgroundSize: bgUri ? "cover" : "",
      border: "2px solid rgba(255, 255, 255, 0.25)",
      color: "#e2e8f0",
      fontFamily: defaultFontFamily,
      fontSize: `${hd ? 16 : 22}px`,
    });

    const label = el.ownerDocument.createElement("span");
    label.dataset.rsgBifLabel = "";
    label.textContent =
      lastOffset !== undefined ? `BIF ${formatSeconds(lastOffset)}` : "BIF Frame";
    root.appendChild(label);
  };

  const syncNode = (node: HostNode): void => {
    switch (node.tag) {
      case "soundEffect":
        syncSoundEffectNode(node);
        break;
      case "progressBar":
        syncProgressBarNode(node);
        break;
      case "trickPlayBar":
        syncTrickPlayBarNode(node);
        break;
      case "bifDisplay":
        syncBifDisplayNode(node);
        break;
    }
  };

  const notifyPropWritten = (node: HostNode, propName: string, value: HostPropValue): void => {
    if (node.tag === "soundEffect" && propName === "control") {
      const entry = getOrCreateSoundEntry(node);
      entry.pendingControl = typeof value === "string" ? value.toLowerCase() : "none";
      return;
    }

    if (node.tag === "bifDisplay" && propName === "getNearestFrame") {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        const rounded = Math.round(value);
        lastBifRequest.set(node.ref, rounded);
        dispatchFieldChange(node.ref, "nearestFrame", `memory://BIF_${rounded}`);
      }
    }
  };

  const removeNode = (node: HostNode): void => {
    const entry = soundEffects.get(node.ref);
    if (entry) {
      clearSoundTimer(entry);
      if (entry.audio) {
        try {
          entry.audio.pause();
          entry.audio.src = "";
        } catch {
          // Ignore cleanup errors.
        }
      }
      playingSounds.delete(node.ref);
      soundEffects.delete(node.ref);
    }
    lastBifRequest.delete(node.ref);
  };

  const setStageSize = (width: number): void => {
    stageWidth = width;
  };

  const dispose = (): void => {
    for (const entry of soundEffects.values()) {
      clearSoundTimer(entry);
      if (entry.audio) {
        try {
          entry.audio.pause();
          entry.audio.src = "";
        } catch {
          // Ignore cleanup errors.
        }
      }
    }
    soundEffects.clear();
    playingSounds.clear();
    lastBifRequest.clear();
  };

  return {
    syncNode,
    notifyPropWritten,
    removeNode,
    setStageSize,
    getActiveSoundCount: () => playingSounds.size,
    dispose,
  };
}

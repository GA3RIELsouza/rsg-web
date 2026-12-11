import { resolveAssetUrl } from "./assets";
import { parseRsgColor } from "./color";
import type { HostNode } from "./nodes";
import { DEFAULT_STAGE_HEIGHT, DEFAULT_STAGE_WIDTH } from "./stage";

export type VideoFieldDispatcher = (nodeRef: object, fieldName: string, value: unknown) => boolean;

export type VideoPlaybackState =
  | "none"
  | "buffering"
  | "playing"
  | "paused"
  | "stopping"
  | "stopped"
  | "finished"
  | "error";

export interface VideoController {
  syncVideoNode: (node: HostNode) => void;
  removeVideoNode: (node: HostNode) => void;
  setStageSize: (width: number, height: number) => void;
  dispose: () => void;
}

interface ResolvedVideoContent {
  url: string;
  rawUrl: string;
  streamFormat: string;
  title: string;
  length: number;
  playStart: number;
  hasDrmConfig: boolean;
}

interface VideoPlaceholderDom {
  root: HTMLDivElement;
  playCircle: HTMLDivElement;
  formatBadge: HTMLSpanElement;
  stateBadge: HTMLSpanElement;
  muteBadge: HTMLSpanElement;
  titleEl: HTMLDivElement;
  subtitleEl: HTMLDivElement;
  uiBar: HTMLDivElement;
  progressFill: HTMLDivElement;
  timecodeEl: HTMLSpanElement;
}

interface ActiveVideo {
  node: HostNode;
  videoEl: HTMLVideoElement;
  placeholder: VideoPlaceholderDom;
  state: VideoPlaybackState;
  position: number;
  duration: number;
  lastControl: string;
  lastSeek: number | undefined;
  lastUrl: string;
  nativePlayable: boolean;
  nativeFrameReady: boolean;
  timerId: ReturnType<typeof setInterval> | null;
}

const DEFAULT_PREVIEW_DURATION_SEC = 120;

function inferStreamFormat(rawUrl: string, explicitFormat?: unknown): string {
  if (typeof explicitFormat === "string" && explicitFormat.trim().length > 0) {
    return explicitFormat.trim().toLowerCase();
  }
  const cleanUrl = rawUrl.split(/[?#]/)[0]?.toLowerCase() ?? "";
  if (cleanUrl.endsWith(".m3u8")) {
    return "hls";
  }
  if (cleanUrl.endsWith(".mpd")) {
    return "dash";
  }
  if (cleanUrl.endsWith(".ism") || cleanUrl.includes(".ism/")) {
    return "ism";
  }
  if (cleanUrl.endsWith(".webm")) {
    return "webm";
  }
  if (cleanUrl.endsWith(".mkv")) {
    return "mkv";
  }
  if (cleanUrl.endsWith(".mp4") || cleanUrl.endsWith(".m4v") || cleanUrl.endsWith(".mov")) {
    return "mp4";
  }
  return "";
}

function getContentNodeProps(node: HostNode): Record<string, unknown> | null {
  const contentProp = node.props.content as { props?: Record<string, unknown> } | undefined;
  if (contentProp && typeof contentProp === "object" && contentProp.props) {
    return contentProp.props;
  }
  const childContent = node.children.find((c) => c.tag === "contentNode");
  if (childContent) {
    return childContent.props;
  }
  return null;
}

function resolveVideoContent(node: HostNode, pkgBaseUrl: string): ResolvedVideoContent {
  const contentProps = getContentNodeProps(node);
  if (!contentProps) {
    return {
      url: "",
      rawUrl: "",
      streamFormat: "",
      title: "",
      length: 0,
      playStart: 0,
      hasDrmConfig: false,
    };
  }

  let rawUrl = "";
  if (typeof contentProps.url === "string" && contentProps.url.length > 0) {
    rawUrl = contentProps.url;
  } else if (
    contentProps.stream &&
    typeof contentProps.stream === "object" &&
    typeof (contentProps.stream as { url?: unknown }).url === "string"
  ) {
    rawUrl = (contentProps.stream as { url: string }).url;
  } else if (Array.isArray(contentProps.streams) && contentProps.streams.length > 0) {
    const first = contentProps.streams[0] as { url?: unknown } | undefined;
    if (first && typeof first.url === "string") {
      rawUrl = first.url;
    }
  }

  const url = rawUrl ? resolveAssetUrl(rawUrl, pkgBaseUrl) : "";
  const streamFormat = inferStreamFormat(rawUrl, contentProps.streamFormat);
  const title = typeof contentProps.title === "string" ? contentProps.title : "";
  const length =
    typeof contentProps.length === "number" && contentProps.length > 0
      ? contentProps.length
      : typeof contentProps.playDuration === "number" && contentProps.playDuration > 0
        ? contentProps.playDuration
        : 0;
  const playStart =
    typeof contentProps.playStart === "number" && contentProps.playStart > 0
      ? contentProps.playStart
      : 0;
  const hasDrmConfig = Boolean(
    contentProps.encodingType || contentProps.encodingKey || contentProps.drmParams
  );

  return {
    url,
    rawUrl,
    streamFormat,
    title,
    length,
    playStart,
    hasDrmConfig,
  };
}

function canPlayNatively(
  videoEl: HTMLVideoElement,
  url: string,
  streamFormat: string,
  hasDrmConfig: boolean
): boolean {
  if (!url || hasDrmConfig || typeof videoEl.canPlayType !== "function") {
    return false;
  }
  if (streamFormat === "dash" || streamFormat === "ism") {
    return false;
  }
  if (streamFormat === "hls") {
    return videoEl.canPlayType("application/vnd.apple.mpegurl") !== "";
  }
  if (streamFormat === "webm") {
    return videoEl.canPlayType("video/webm") !== "";
  }
  if (streamFormat === "mp4" || streamFormat === "") {
    return videoEl.canPlayType("video/mp4") !== "";
  }
  return false;
}

function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function createPlaceholderOverlay(doc: Document): VideoPlaceholderDom {
  const root = doc.createElement("div");
  root.dataset.rsgVideoPlaceholder = "";
  Object.assign(root.style, {
    position: "absolute",
    inset: "0",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    padding: "20px 24px",
    boxSizing: "border-box",
    background: "linear-gradient(145deg, #0f172a 0%, #1e1b4b 55%, #090d1a 100%)",
    color: "#e2e8f0",
    pointerEvents: "none",
  });

  const topRow = doc.createElement("div");
  Object.assign(topRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
  });

  const leftBadges = doc.createElement("div");
  Object.assign(leftBadges.style, {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  });

  const formatBadge = doc.createElement("span");
  formatBadge.dataset.rsgVideoFormat = "";
  Object.assign(formatBadge.style, {
    padding: "4px 10px",
    borderRadius: "6px",
    fontSize: "13px",
    fontWeight: "700",
    letterSpacing: "0.06em",
    backgroundColor: "rgba(99, 102, 241, 0.28)",
    border: "1px solid rgba(129, 140, 248, 0.45)",
    color: "#c7d2fe",
  });

  const muteBadge = doc.createElement("span");
  muteBadge.dataset.rsgVideoMuted = "";
  muteBadge.textContent = "MUTED";
  Object.assign(muteBadge.style, {
    display: "none",
    padding: "4px 10px",
    borderRadius: "6px",
    fontSize: "13px",
    fontWeight: "700",
    letterSpacing: "0.06em",
    backgroundColor: "rgba(245, 158, 11, 0.22)",
    border: "1px solid rgba(251, 191, 36, 0.45)",
    color: "#fde68a",
  });

  leftBadges.appendChild(formatBadge);
  leftBadges.appendChild(muteBadge);

  const stateBadge = doc.createElement("span");
  stateBadge.dataset.rsgVideoStateBadge = "";
  Object.assign(stateBadge.style, {
    padding: "4px 10px",
    borderRadius: "999px",
    fontSize: "13px",
    fontWeight: "700",
    letterSpacing: "0.06em",
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    border: "1px solid rgba(148, 163, 184, 0.35)",
    color: "#f8fafc",
  });

  topRow.appendChild(leftBadges);
  topRow.appendChild(stateBadge);

  const center = doc.createElement("div");
  Object.assign(center.style, {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    gap: "8px",
    padding: "0 16px",
  });

  const playCircle = doc.createElement("div");
  Object.assign(playCircle.style, {
    width: "56px",
    height: "56px",
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    border: "2px solid rgba(255, 255, 255, 0.35)",
    marginBottom: "4px",
  });
  const playTriangle = doc.createElement("div");
  Object.assign(playTriangle.style, {
    width: "0",
    height: "0",
    marginLeft: "4px",
    borderTop: "10px solid transparent",
    borderBottom: "10px solid transparent",
    borderLeft: "16px solid #f8fafc",
  });
  playCircle.appendChild(playTriangle);

  const titleEl = doc.createElement("div");
  titleEl.dataset.rsgVideoTitle = "";
  Object.assign(titleEl.style, {
    fontSize: "22px",
    fontWeight: "700",
    color: "#f8fafc",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  });

  const subtitleEl = doc.createElement("div");
  subtitleEl.dataset.rsgVideoSubtitle = "";
  Object.assign(subtitleEl.style, {
    fontSize: "14px",
    color: "#94a3b8",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  });

  center.appendChild(playCircle);
  center.appendChild(titleEl);
  center.appendChild(subtitleEl);

  const uiBar = doc.createElement("div");
  uiBar.dataset.rsgVideoUi = "";
  Object.assign(uiBar.style, {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  });

  const progressTrack = doc.createElement("div");
  Object.assign(progressTrack.style, {
    width: "100%",
    height: "6px",
    borderRadius: "3px",
    backgroundColor: "rgba(148, 163, 184, 0.28)",
    overflow: "hidden",
  });
  const progressFill = doc.createElement("div");
  progressFill.dataset.rsgVideoProgress = "";
  Object.assign(progressFill.style, {
    width: "0%",
    height: "100%",
    borderRadius: "3px",
    backgroundColor: "#38bdf8",
  });
  progressTrack.appendChild(progressFill);

  const timecodeEl = doc.createElement("span");
  timecodeEl.dataset.rsgVideoTimecode = "";
  Object.assign(timecodeEl.style, {
    fontSize: "13px",
    fontVariantNumeric: "tabular-nums",
    color: "#cbd5e1",
    alignSelf: "flex-end",
  });

  uiBar.appendChild(progressTrack);
  uiBar.appendChild(timecodeEl);

  root.appendChild(topRow);
  root.appendChild(center);
  root.appendChild(uiBar);

  return {
    root,
    playCircle,
    formatBadge,
    stateBadge,
    muteBadge,
    titleEl,
    subtitleEl,
    uiBar,
    progressFill,
    timecodeEl,
  };
}

export function createVideoController(
  pkgBaseUrl: string,
  dispatchFieldChange: VideoFieldDispatcher,
  options: { stageWidth?: number; stageHeight?: number } = {}
): VideoController {
  let stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;
  let stageHeight = options.stageHeight ?? DEFAULT_STAGE_HEIGHT;
  const instances = new Map<object, ActiveVideo>();

  const stopTimer = (entry: ActiveVideo) => {
    if (entry.timerId !== null) {
      clearInterval(entry.timerId);
      entry.timerId = null;
    }
  };

  const setPlaybackState = (entry: ActiveVideo, next: VideoPlaybackState) => {
    const changed = entry.state !== next;
    entry.state = next;
    if (entry.node.element) {
      entry.node.element.dataset.rsgVideoState = next;
    }
    if (changed) {
      dispatchFieldChange(entry.node.ref, "state", next);
    }
  };

  const setDuration = (entry: ActiveVideo, next: number) => {
    if (!Number.isFinite(next) || next < 0) {
      return;
    }
    if (entry.duration !== next) {
      entry.duration = next;
      dispatchFieldChange(entry.node.ref, "duration", next);
    }
  };

  const setPosition = (entry: ActiveVideo, next: number, forceDispatch = false) => {
    const safe = Number.isFinite(next) && next >= 0 ? next : 0;
    const clamped = entry.duration > 0 ? Math.min(entry.duration, safe) : safe;
    const changed = entry.position !== clamped;
    entry.position = clamped;
    if (changed || forceDispatch) {
      dispatchFieldChange(entry.node.ref, "position", clamped);
    }
  };

  const updatePlaceholderUi = (entry: ActiveVideo, content: ResolvedVideoContent) => {
    const { placeholder, node } = entry;
    const el = node.element;
    if (!el) {
      return;
    }

    const showPlaceholder = !entry.nativeFrameReady;
    placeholder.root.style.display = showPlaceholder ? "flex" : "none";
    el.dataset.rsgVideoMode = showPlaceholder ? "placeholder" : "native";

    const boxHeight =
      typeof node.props.height === "number" && node.props.height > 0
        ? node.props.height
        : stageHeight;
    const isCompact = boxHeight < 260;
    placeholder.root.style.padding = isCompact ? "12px 18px" : "20px 24px";
    placeholder.playCircle.style.display = isCompact ? "none" : "flex";
    placeholder.titleEl.style.fontSize = isCompact ? "18px" : "22px";

    const fmtLabel = content.hasDrmConfig
      ? "NON-DRM PREVIEW"
      : content.streamFormat
        ? content.streamFormat.toUpperCase()
        : content.url
          ? "VIDEO"
          : "NO STREAM";
    placeholder.formatBadge.textContent = fmtLabel;
    placeholder.stateBadge.textContent = entry.state.toUpperCase();
    placeholder.muteBadge.style.display = node.props.mute === true ? "inline-block" : "none";
    placeholder.titleEl.textContent =
      content.title || (content.url ? "Video Preview" : "No Video Content");
    placeholder.subtitleEl.textContent = content.hasDrmConfig
      ? "DRM metadata detected — clean-room placeholder preview active"
      : content.rawUrl || "Attach a <ContentNode url=... /> to preview playback";

    const enableUi = node.props.enableUI !== false;
    placeholder.uiBar.style.display = enableUi ? "flex" : "none";

    const pct =
      entry.duration > 0
        ? Math.max(0, Math.min(100, (entry.position / entry.duration) * 100))
        : 0;
    placeholder.progressFill.style.width = `${pct.toFixed(1)}%`;
    placeholder.timecodeEl.textContent = `${formatTimecode(entry.position)} / ${formatTimecode(entry.duration)}`;

    const trickBar = node.props.trickPlayBar as { props?: Record<string, unknown> } | undefined;
    if (trickBar && typeof trickBar === "object" && trickBar.props) {
      const fillColor = parseRsgColor(trickBar.props.filledBarBlendColor as string | undefined);
      const trackColor = parseRsgColor(trickBar.props.trackBlendColor as string | undefined);
      const textColor = parseRsgColor(trickBar.props.textColor as string | undefined);
      if (fillColor) {
        placeholder.progressFill.style.backgroundColor = fillColor;
      }
      if (trackColor && placeholder.progressFill.parentElement) {
        placeholder.progressFill.parentElement.style.backgroundColor = trackColor;
      }
      if (textColor) {
        placeholder.timecodeEl.style.color = textColor;
      }
    }
  };

  const startPositionTimer = (entry: ActiveVideo, content: ResolvedVideoContent) => {
    stopTimer(entry);
    const intervalSec =
      typeof entry.node.props.notificationInterval === "number"
        ? entry.node.props.notificationInterval
        : 0.5;
    if (intervalSec <= 0) {
      return;
    }
    const intervalMs = Math.max(100, Math.round(intervalSec * 1000));
    entry.timerId = setInterval(() => {
      if (entry.state !== "playing") {
        stopTimer(entry);
        return;
      }

      if (entry.nativeFrameReady && Number.isFinite(entry.videoEl.currentTime)) {
        setPosition(entry, entry.videoEl.currentTime);
      } else {
        const nextPos = entry.position + intervalMs / 1000;
        if (entry.duration > 0 && nextPos >= entry.duration) {
          if (entry.node.props.loop === true) {
            setPosition(entry, 0, true);
          } else {
            setPosition(entry, entry.duration);
            stopTimer(entry);
            setPlaybackState(entry, "finished");
          }
        } else {
          setPosition(entry, nextPos);
        }
      }
      updatePlaceholderUi(entry, content);
    }, intervalMs);
  };

  const ensureVideoInstance = (node: HostNode): ActiveVideo | null => {
    const el = node.element;
    if (!el) {
      return null;
    }

    let entry = instances.get(node.ref);
    if (entry) {
      return entry;
    }

    const doc = el.ownerDocument;
    el.style.overflow = "hidden";
    el.style.backgroundColor = "#000000";

    const videoEl = doc.createElement("video");
    videoEl.dataset.rsgVideoElement = "";
    videoEl.playsInline = true;
    Object.assign(videoEl.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      objectFit: "contain",
      display: "block",
      backgroundColor: "#000000",
    });

    const placeholder = createPlaceholderOverlay(doc);
    el.insertBefore(placeholder.root, el.firstChild);
    el.insertBefore(videoEl, placeholder.root);

    entry = {
      node,
      videoEl,
      placeholder,
      state: "none",
      position: 0,
      duration: 0,
      lastControl: "",
      lastSeek: undefined,
      lastUrl: "",
      nativePlayable: false,
      nativeFrameReady: false,
      timerId: null,
    };

    const currentEntry = entry;
    videoEl.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        setDuration(currentEntry, videoEl.duration);
      }
      updatePlaceholderUi(currentEntry, resolveVideoContent(node, pkgBaseUrl));
    });
    videoEl.addEventListener("loadeddata", () => {
      if (currentEntry.nativePlayable) {
        currentEntry.nativeFrameReady = true;
        updatePlaceholderUi(currentEntry, resolveVideoContent(node, pkgBaseUrl));
      }
    });
    videoEl.addEventListener("playing", () => {
      if (currentEntry.nativePlayable) {
        setPlaybackState(currentEntry, "playing");
        updatePlaceholderUi(currentEntry, resolveVideoContent(node, pkgBaseUrl));
      }
    });
    videoEl.addEventListener("waiting", () => {
      if (currentEntry.nativePlayable && currentEntry.state === "playing") {
        setPlaybackState(currentEntry, "buffering");
        updatePlaceholderUi(currentEntry, resolveVideoContent(node, pkgBaseUrl));
      }
    });
    videoEl.addEventListener("pause", () => {
      if (
        currentEntry.nativePlayable &&
        currentEntry.state === "playing" &&
        !videoEl.ended
      ) {
        setPlaybackState(currentEntry, "paused");
        updatePlaceholderUi(currentEntry, resolveVideoContent(node, pkgBaseUrl));
      }
    });
    videoEl.addEventListener("ended", () => {
      if (currentEntry.nativePlayable) {
        stopTimer(currentEntry);
        setPlaybackState(currentEntry, "finished");
        updatePlaceholderUi(currentEntry, resolveVideoContent(node, pkgBaseUrl));
      }
    });
    videoEl.addEventListener("error", () => {
      // Fall back cleanly to placeholder mode rather than crashing preview UI when browser cannot decode stream.
      currentEntry.nativeFrameReady = false;
      currentEntry.nativePlayable = false;
      updatePlaceholderUi(currentEntry, resolveVideoContent(node, pkgBaseUrl));
    });

    el.dataset.rsgVideoState = "none";
    el.dataset.rsgVideoMode = "placeholder";

    instances.set(node.ref, entry);
    return entry;
  };

  const syncVideoNode = (node: HostNode) => {
    const el = node.element;
    if (!el) {
      return;
    }

    const width =
      typeof node.props.width === "number" && node.props.width > 0 ? node.props.width : stageWidth;
    const height =
      typeof node.props.height === "number" && node.props.height > 0
        ? node.props.height
        : stageHeight;
    el.style.width = `${width}px`;
    el.style.height = `${height}px`;

    const entry = ensureVideoInstance(node);
    if (!entry) {
      return;
    }

    const content = resolveVideoContent(node, pkgBaseUrl);

    entry.videoEl.muted = node.props.mute === true;
    entry.videoEl.loop = node.props.loop === true;

    if (content.url !== entry.lastUrl) {
      entry.lastUrl = content.url;
      entry.nativeFrameReady = false;
      entry.nativePlayable = canPlayNatively(
        entry.videoEl,
        content.url,
        content.streamFormat,
        content.hasDrmConfig
      );

      if (entry.nativePlayable) {
        entry.videoEl.src = content.url;
      } else {
        entry.videoEl.removeAttribute("src");
      }

      const fallbackDuration =
        content.length > 0 ? content.length : content.url ? DEFAULT_PREVIEW_DURATION_SEC : 0;
      setDuration(entry, fallbackDuration);
    } else if (content.length > 0 && !entry.nativeFrameReady && entry.duration !== content.length) {
      setDuration(entry, content.length);
    }

    // Handle explicit seek updates.
    if (
      typeof node.props.seek === "number" &&
      Number.isFinite(node.props.seek) &&
      node.props.seek !== entry.lastSeek
    ) {
      entry.lastSeek = node.props.seek;
      const clamped =
        entry.duration > 0
          ? Math.max(0, Math.min(entry.duration, node.props.seek))
          : Math.max(0, node.props.seek);
      if (entry.nativePlayable) {
        try {
          entry.videoEl.currentTime = clamped;
        } catch {
          // Ignore seek errors before media metadata is ready.
        }
      }
      setPosition(entry, clamped, true);
    }

    const control = typeof node.props.control === "string" ? node.props.control : "";
    if (control && control !== entry.lastControl) {
      entry.lastControl = control;

      switch (control) {
        case "none": {
          stopTimer(entry);
          setPlaybackState(entry, "none");
          break;
        }
        case "prebuffer": {
          if (!content.url) {
            setPlaybackState(entry, "error");
          } else {
            if (entry.nativePlayable) {
              entry.videoEl.preload = "auto";
              entry.videoEl.load?.();
            }
            setPlaybackState(entry, "buffering");
          }
          break;
        }
        case "play":
        case "replay": {
          if (!content.url) {
            stopTimer(entry);
            setPlaybackState(entry, "error");
            break;
          }
          const startPos = control === "replay" ? 0 : content.playStart;
          setPlaybackState(entry, "buffering");
          if (entry.duration > 0) {
            dispatchFieldChange(node.ref, "duration", entry.duration);
          }
          setPosition(entry, startPos, true);

          if (entry.nativePlayable) {
            try {
              entry.videoEl.currentTime = startPos;
            } catch {
              // Ignore unready currentTime assignment.
            }
            const playResult = entry.videoEl.play?.();
            if (playResult && typeof playResult.catch === "function") {
              playResult.catch(() => {
                // Keep preview playback state moving even if browser autoplay blocks unmuted video.
                setPlaybackState(entry, "playing");
              });
            }
          }
          setPlaybackState(entry, "playing");
          startPositionTimer(entry, content);
          break;
        }
        case "pause": {
          stopTimer(entry);
          if (entry.nativePlayable) {
            entry.videoEl.pause?.();
          }
          setPlaybackState(entry, "paused");
          break;
        }
        case "resume": {
          if (!content.url) {
            setPlaybackState(entry, "error");
            break;
          }
          if (entry.nativePlayable) {
            const playResult = entry.videoEl.play?.();
            if (playResult && typeof playResult.catch === "function") {
              playResult.catch(() => {});
            }
          }
          setPlaybackState(entry, "playing");
          startPositionTimer(entry, content);
          break;
        }
        case "stop": {
          stopTimer(entry);
          if (entry.nativePlayable) {
            entry.videoEl.pause?.();
            try {
              entry.videoEl.currentTime = 0;
            } catch {
              // Ignore reset errors.
            }
          }
          setPosition(entry, 0);
          if (node.props.asyncStopSemantics === true) {
            setPlaybackState(entry, "stopping");
          }
          setPlaybackState(entry, "stopped");
          break;
        }
        default:
          break;
      }
    }

    updatePlaceholderUi(entry, content);
  };

  const removeVideoNode = (node: HostNode) => {
    const entry = instances.get(node.ref);
    if (!entry) {
      return;
    }
    stopTimer(entry);
    entry.videoEl.pause?.();
    entry.videoEl.removeAttribute("src");
    instances.delete(node.ref);
  };

  const dispose = () => {
    for (const entry of instances.values()) {
      stopTimer(entry);
      entry.videoEl.pause?.();
      entry.videoEl.removeAttribute("src");
    }
    instances.clear();
  };

  return {
    syncVideoNode,
    removeVideoNode,
    setStageSize: (width: number, height: number) => {
      if (Number.isFinite(width) && width > 0) {
        stageWidth = width;
      }
      if (Number.isFinite(height) && height > 0) {
        stageHeight = height;
      }
    },
    dispose,
  };
}

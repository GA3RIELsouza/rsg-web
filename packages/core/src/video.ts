import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import type { HostNode, HostPropValue } from "./nodes.js";
import { DEFAULT_STAGE_HEIGHT, DEFAULT_STAGE_WIDTH } from "./stage.js";
import type {
  StreamingSegmentHdrModeValue,
  StreamingSegmentTypeValue,
  VideoAdapterSession,
  VideoAudioTrack,
  VideoDownloadedSegment,
  VideoErrorInfo,
  VideoStreamInfo,
  VideoStreamingAdapter,
  VideoStreamingSegment,
  VideoSubtitleTrack,
} from "./videoAdapters.js";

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

export type VideoCaptionMode = "Inherit" | "On" | "Off" | "Instant replay" | "When mute";
export type VideoGlobalCaptionMode = "Off" | "On" | "Instant replay" | "When mute";
export type VideoTrickPlayMode = "none" | "fwd" | "rev";

export interface VideoBufferingStatus {
  actualStart: number;
  isUnderrun: boolean;
  percentage: number;
  prebufferDone: boolean;
}

export interface VideoPositionInfo {
  audio: number;
  clip_id: number;
  epoch: number;
  video: number;
}

export interface VideoPlayStartInfo {
  drm_lic_acq_dur: number;
  drm_lic_acq_start: number;
  drm_load_dur: number;
  drm_load_start: number;
  manifest_dur: number;
  manifest_start: number;
  prebuf_dur: number;
  prebuf_start: number;
  start_type: string;
  total_dur: number;
}

export interface VideoDecoderStats {
  frameDropCount: number;
  renderCount: number;
  repeatCount: number;
  streamErrorCount: number;
}

export interface VideoTimedMetaData {
  position: number;
  [key: string]: unknown;
}

export interface VideoTimedMetaData2 {
  data: Record<string, unknown>;
  pts: number;
}

export const STANDARD_VIDEO_ERROR_MESSAGES: Record<number, string> = {
  [-1]: "There was an error in the HTTP response.  This could mean that malformed HTTP headers or an HTTP error code was returned.",
  [-2]: "There was a timeout in the network request.",
  [-3]: "An unexpected problem (but not server timeout or HTTP error) has been detected.",
  [-4]: "There are no streams in the content list to play.",
  [-5]: "Media error; the content format is not supported or media decode failed.",
  [-6]: "DRM error.",
};

export interface InjectVideoBufferingOptions {
  percentage?: number;
  isUnderrun?: boolean;
  prebufferDone?: boolean;
  actualStart?: number;
}

export interface InjectVideoErrorOptions {
  errorCode: number;
  errorMsg?: string;
  errorStr?: string;
  errorInfo?: Partial<VideoErrorInfo>;
  /**
   * When true, mirrors Roku firmware emitting `state="finished"` immediately after
   * `state="error"` when no further playlist item can be played. Default: `false`.
   */
  finishAfterError?: boolean;
}

export interface InjectVideoBitrateChangeOptions {
  bitrateBps: number;
  measuredBitrate?: number;
  width?: number;
  height?: number;
  segSequence?: number;
  segStartTime?: number;
  segDurationMs?: number;
  segSize?: number;
  downloadDurationMs?: number;
  segUrl?: string;
  segType?: number;
  segTypeStr?: StreamingSegmentTypeValue;
  hdrMode?: number;
  hdrModeStr?: StreamingSegmentHdrModeValue;
  path?: string;
  status?: number;
}

export interface InjectTimedMetaDataOptions {
  position?: number;
  /** When true, dispatches even if `timedMetaDataSelectionKeys` does not match. */
  bypassSelectionKeys?: boolean;
}

export interface VideoTestSnapshot {
  id: string;
  state: VideoPlaybackState;
  position: number;
  duration: number;
  clipStart: number;
  clipEnd: number;
  clipId: number;
  contentIndex: number;
  nextContentIndex: number;
  playlistLength: number;
  playbackSpeed: number;
  trickPlayMode: VideoTrickPlayMode;
  trickPlayPosition: number;
  errorCode: number;
  errorMsg: string;
  errorStr: string;
  errorInfo: VideoErrorInfo | null;
  bufferingStatus: VideoBufferingStatus | null;
  streamInfo: VideoStreamInfo | null;
  streamingSegment: VideoStreamingSegment | null;
  downloadedSegment: VideoDownloadedSegment | null;
  availableAudioTracks: VideoAudioTrack[];
  audioTrack: string;
  currentAudioTrack: string;
  availableSubtitleTracks: VideoSubtitleTrack[];
  subtitleTrack: string;
  currentSubtitleTrack: string;
  captionMode: VideoCaptionMode;
  globalCaptionMode: VideoGlobalCaptionMode;
  timedMetaData: VideoTimedMetaData | null;
  timedMetaData2: VideoTimedMetaData2 | null;
  timeToStartStreaming: number;
  positionInfo: VideoPositionInfo | null;
  playStartInfo: VideoPlayStartInfo | null;
  decoderStats: VideoDecoderStats | null;
  activeAdapter: string | null;
  streamUrl: string;
  streamFormat: string;
}

export interface VideoTestHandle {
  readonly node: HostNode;
  getSnapshot: () => VideoTestSnapshot;
  injectBufferingStall: (options?: InjectVideoBufferingOptions) => void;
  updateBufferingProgress: (percentage: number, options?: InjectVideoBufferingOptions) => void;
  resolveBufferingStall: (options?: { timeToStartStreaming?: number }) => void;
  injectError: (options: InjectVideoErrorOptions) => void;
  injectStreamInfo: (info: Partial<VideoStreamInfo>) => void;
  injectBitrateChange: (options: InjectVideoBitrateChangeOptions) => void;
  injectDownloadedSegment: (segment: Partial<VideoDownloadedSegment>) => void;
  injectStreamingSegment: (segment: Partial<VideoStreamingSegment>) => void;
  setAvailableAudioTracks: (tracks: VideoAudioTrack[], currentTrackId?: string) => void;
  selectAudioTrack: (trackId: string) => void;
  setAvailableSubtitleTracks: (tracks: VideoSubtitleTrack[], currentTrackId?: string) => void;
  selectSubtitleTrack: (trackId: string) => void;
  setCaptionMode: (mode: VideoCaptionMode) => void;
  setGlobalCaptionMode: (mode: VideoGlobalCaptionMode) => void;
  injectTimedMetaData: (
    cue: Record<string, unknown>,
    options?: InjectTimedMetaDataOptions
  ) => boolean;
  advancePosition: (deltaSeconds: number, options?: { applyPlaybackSpeed?: boolean }) => void;
  setPosition: (positionSeconds: number) => void;
  setDuration: (durationSeconds: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  finishCurrentClip: () => void;
  injectDecoderStats: (stats: Partial<VideoDecoderStats>) => void;
}

export interface VideoControllerOptions {
  stageWidth?: number;
  stageHeight?: number;
  adapters?: VideoStreamingAdapter[];
}

export interface VideoController {
  syncVideoNode: (node: HostNode) => void;
  notifyPropWritten: (node: HostNode, propName: string, value: HostPropValue) => void;
  handleKeyEvent: (node: HostNode, key: string, press: boolean) => boolean;
  removeVideoNode: (node: HostNode) => void;
  setStageSize: (width: number, height: number) => void;
  getTestHandle: (target?: string | object | HostNode) => VideoTestHandle | null;
  listVideoNodes: () => HostNode[];
  dispose: () => void;
}

interface ResolvedVideoContent {
  url: string;
  rawUrl: string;
  streamFormat: string;
  title: string;
  length: number;
  playStart: number;
  playDuration: number;
  clipStart: number;
  clipEnd: number;
  live: boolean;
  hasDrmConfig: boolean;
  ignoreStreamErrors: boolean;
  subtitleTracks: VideoSubtitleTrack[];
  subtitleConfigTrackName: string;
}

interface VideoPlaceholderDom {
  root: HTMLDivElement;
  playCircle: HTMLDivElement;
  formatBadge: HTMLSpanElement;
  stateBadge: HTMLSpanElement;
  muteBadge: HTMLSpanElement;
  speedBadge: HTMLSpanElement;
  captionBadge: HTMLSpanElement;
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
  clipStart: number;
  clipEnd: number;
  clipId: number;
  contentIndex: number;
  nextContentIndex: number;
  playlistLength: number;
  playbackSpeed: number;
  trickPlayMode: VideoTrickPlayMode;
  trickPlayPosition: number;
  errorCode: number;
  errorMsg: string;
  errorStr: string;
  errorInfo: VideoErrorInfo | null;
  bufferingStatus: VideoBufferingStatus | null;
  streamInfo: VideoStreamInfo | null;
  streamingSegment: VideoStreamingSegment | null;
  downloadedSegment: VideoDownloadedSegment | null;
  availableAudioTracks: VideoAudioTrack[];
  audioTrack: string;
  currentAudioTrack: string;
  availableSubtitleTracks: VideoSubtitleTrack[];
  subtitleTrack: string;
  currentSubtitleTrack: string;
  captionMode: VideoCaptionMode;
  globalCaptionMode: VideoGlobalCaptionMode;
  timedMetaData: VideoTimedMetaData | null;
  timedMetaData2: VideoTimedMetaData2 | null;
  timeToStartStreaming: number;
  positionInfo: VideoPositionInfo | null;
  playStartInfo: VideoPlayStartInfo | null;
  decoderStats: VideoDecoderStats | null;
  lastControl: string;
  pendingControl: string | null;
  lastSeek: number | undefined;
  pendingSeek: number | undefined;
  lastNextContentIndexProp: number;
  lastAudioTrackProp: string;
  lastSubtitleTrackProp: string;
  lastCaptionModeProp: string;
  lastGlobalCaptionModeProp: string;
  lastPlaybackSpeedProp: number | undefined;
  lastUrl: string;
  lastContentIdentity: string;
  nativePlayable: boolean;
  nativeFrameReady: boolean;
  adapterSession: VideoAdapterSession | null;
  adapterGeneration: number;
  activeContent: ResolvedVideoContent;
  timerId: ReturnType<typeof setInterval> | null;
  wasUnderrunBuffering: boolean;
}

const DEFAULT_PREVIEW_DURATION_SEC = 120;
const FWD_SPEED_STEPS = [2, 4, 8, 16];
const REV_SPEED_STEPS = [-2, -4, -8, -16];
const VOD_LATENCY_SENTINEL = 2147483647;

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

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseSubtitleTracksFromContent(raw: unknown): VideoSubtitleTrack[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: VideoSubtitleTrack[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Record<string, unknown>;
    const trackName = typeof rec.TrackName === "string" ? rec.TrackName : "";
    if (!trackName) {
      continue;
    }
    result.push({
      Description: typeof rec.Description === "string" ? rec.Description : trackName,
      Language: typeof rec.Language === "string" ? rec.Language : "und",
      TrackName: trackName,
      HasAccessibilityDescription: rec.HasAccessibilityDescription === true,
      HasAccessibilityCaption: rec.HasAccessibilityCaption === true,
      HasAccessibilitySign: rec.HasAccessibilitySign === true,
    });
  }
  return result;
}

function resolveSingleContentProps(
  contentProps: Record<string, unknown> | null,
  pkgBaseUrl: string
): ResolvedVideoContent {
  if (!contentProps) {
    return {
      url: "",
      rawUrl: "",
      streamFormat: "",
      title: "",
      length: 0,
      playStart: 0,
      playDuration: 0,
      clipStart: 0,
      clipEnd: 0,
      live: false,
      hasDrmConfig: false,
      ignoreStreamErrors: false,
      subtitleTracks: [],
      subtitleConfigTrackName: "",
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
  } else if (Array.isArray(contentProps.streamUrls) && contentProps.streamUrls.length > 0) {
    const first = contentProps.streamUrls[0];
    if (typeof first === "string") {
      rawUrl = first;
    }
  }

  const url = rawUrl ? resolveAssetUrl(rawUrl, pkgBaseUrl) : "";
  const streamFormat = inferStreamFormat(rawUrl, contentProps.streamFormat);
  const title = typeof contentProps.title === "string" ? contentProps.title : "";
  const length = asFiniteNumber(contentProps.length, 0);
  const playStart = Math.max(0, asFiniteNumber(contentProps.playStart, 0));
  const playDuration = Math.max(0, asFiniteNumber(contentProps.playDuration, 0));
  const rawClipStart = Math.max(0, asFiniteNumber(contentProps.clipStart, 0));
  const rawClipEnd = Math.max(0, asFiniteNumber(contentProps.clipEnd, 0));

  const clipStart = rawClipStart > 0 ? rawClipStart : playStart;
  const clipEnd =
    rawClipEnd > clipStart
      ? rawClipEnd
      : playDuration > 0
        ? clipStart + playDuration
        : 0;

  const hasDrmConfig = Boolean(
    contentProps.encodingType || contentProps.encodingKey || contentProps.drmParams
  );
  const subtitleTracks = parseSubtitleTracksFromContent(contentProps.subtitleTracks);
  const subtitleConfig = contentProps.subtitleConfig as { TrackName?: unknown } | undefined;
  const subtitleConfigTrackName =
    subtitleConfig && typeof subtitleConfig.TrackName === "string" ? subtitleConfig.TrackName : "";

  return {
    url,
    rawUrl,
    streamFormat,
    title,
    length: length > 0 ? length : playDuration > 0 && clipStart === 0 ? playDuration : 0,
    playStart,
    playDuration,
    clipStart,
    clipEnd,
    live: contentProps.live === true,
    hasDrmConfig,
    ignoreStreamErrors: contentProps.ignoreStreamErrors === true,
    subtitleTracks,
    subtitleConfigTrackName,
  };
}

function getContentRootNode(node: HostNode): HostNode | null {
  const contentProp = node.props.content as HostNode | undefined;
  if (contentProp && typeof contentProp === "object" && "props" in contentProp) {
    return contentProp;
  }
  const childContent = node.children.find((c) => c.tag === "contentNode");
  return childContent ?? null;
}

function resolvePlaylistItems(node: HostNode, pkgBaseUrl: string): ResolvedVideoContent[] {
  const isPlaylist = node.props.contentIsPlaylist === true;
  const contentRoot = getContentRootNode(node);

  if (!isPlaylist) {
    return [resolveSingleContentProps(contentRoot?.props ?? null, pkgBaseUrl)];
  }

  if (contentRoot) {
    const childItems = contentRoot.children.filter((c) => c.tag === "contentNode");
    if (childItems.length > 0) {
      return childItems.map((child) => resolveSingleContentProps(child.props, pkgBaseUrl));
    }
    const single = resolveSingleContentProps(contentRoot.props, pkgBaseUrl);
    return single.rawUrl ? [single] : [];
  }

  const directChildren = node.children.filter((c) => c.tag === "contentNode");
  if (directChildren.length > 0) {
    return directChildren.map((child) => resolveSingleContentProps(child.props, pkgBaseUrl));
  }
  return [];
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

function defaultErrorMessageForCode(code: number): string {
  return (
    STANDARD_VIDEO_ERROR_MESSAGES[code] ??
    "An unexpected problem (but not server timeout or HTTP error) has been detected."
  );
}

function normalizeCaptionMode(raw: unknown): VideoCaptionMode {
  if (
    raw === "Inherit" ||
    raw === "On" ||
    raw === "Off" ||
    raw === "Instant replay" ||
    raw === "When mute"
  ) {
    return raw;
  }
  return "Inherit";
}

function normalizeGlobalCaptionMode(raw: unknown): VideoGlobalCaptionMode {
  if (raw === "Off" || raw === "On" || raw === "Instant replay" || raw === "When mute") {
    return raw;
  }
  return "Off";
}

function isCaptionsEffectiveOn(entry: ActiveVideo): boolean {
  if (entry.node.props.suppressCaptions === true) {
    return false;
  }
  const effective = entry.captionMode === "Inherit" ? entry.globalCaptionMode : entry.captionMode;
  if (effective === "On") {
    return true;
  }
  if (effective === "When mute") {
    return entry.node.props.mute === true;
  }
  return false;
}

function buildStreamingSegment(
  partial: Partial<VideoStreamingSegment>,
  fallbackUrl: string
): VideoStreamingSegment {
  const segStartTime = asFiniteNumber(partial.segStartTime ?? partial.segStart, 0);
  const segType = asFiniteNumber(partial.segType, 0);
  const segTypeStr: StreamingSegmentTypeValue =
    partial.segTypeStr ??
    (segType === 1 ? "audio" : segType === 2 ? "video" : segType === 3 ? "captions" : "mux");
  const hdrMode = asFiniteNumber(partial.hdrMode, 0);
  const hdrModeStr: StreamingSegmentHdrModeValue =
    partial.hdrModeStr ?? (hdrMode === 1 ? "none" : "unknown");

  return {
    hdrMode,
    hdrModeStr,
    height: asFiniteNumber(partial.height, 0),
    latency: asFiniteNumber(partial.latency, VOD_LATENCY_SENTINEL),
    path: typeof partial.path === "string" ? partial.path : "",
    segBitrateBps: asFiniteNumber(partial.segBitrateBps, 0),
    segSequence: asFiniteNumber(partial.segSequence, 0),
    segStartTime,
    segStart: segStartTime,
    segType,
    segTypeStr,
    segUrl: typeof partial.segUrl === "string" && partial.segUrl ? partial.segUrl : fallbackUrl,
    width: asFiniteNumber(partial.width, 0),
  };
}

function buildDownloadedSegment(
  partial: Partial<VideoDownloadedSegment>,
  fallbackUrl: string
): VideoDownloadedSegment {
  const bitrateBps = asFiniteNumber(partial.bitrateBps ?? partial.bitrateBPS, 0);
  const segStartTime = asFiniteNumber(partial.segStartTime ?? partial.segStart, 0);
  return {
    bitrateBps,
    bitrateBPS: bitrateBps,
    bufferLevel: asFiniteNumber(partial.bufferLevel, 0),
    bufferSize: asFiniteNumber(partial.bufferSize, 0),
    downloadDuration: asFiniteNumber(partial.downloadDuration, 0),
    hdrMode: asFiniteNumber(partial.hdrMode, 0),
    height: asFiniteNumber(partial.height, 0),
    ipAddress: typeof partial.ipAddress === "string" ? partial.ipAddress : "",
    path: typeof partial.path === "string" ? partial.path : "",
    segDuration: asFiniteNumber(partial.segDuration, 0),
    segSequence: asFiniteNumber(partial.segSequence, 0),
    segSize: asFiniteNumber(partial.segSize, 0),
    segStartTime,
    segStart: segStartTime,
    segStreamBandwidth: asFiniteNumber(
      partial.segStreamBandwidth,
      bitrateBps > 0 ? Math.floor(bitrateBps / 1000) : 0
    ),
    segType: asFiniteNumber(partial.segType, 0),
    segUrl: typeof partial.segUrl === "string" && partial.segUrl ? partial.segUrl : fallbackUrl,
    status: asFiniteNumber(partial.status, 0),
    width: asFiniteNumber(partial.width, 0),
  };
}

function filterTimedMetaData(
  cue: Record<string, unknown>,
  selectionKeys: unknown,
  bypassSelectionKeys: boolean
): Record<string, unknown> | null {
  if (bypassSelectionKeys) {
    return { ...cue };
  }
  const keys = Array.isArray(selectionKeys)
    ? selectionKeys.filter((k): k is string => typeof k === "string" && k.length > 0)
    : [];
  if (keys.length === 0) {
    return null;
  }
  if (keys.includes("*")) {
    return { ...cue };
  }
  const allowed = new Set(keys);
  const filtered: Record<string, unknown> = {};
  let matched = 0;
  for (const [k, v] of Object.entries(cue)) {
    if (allowed.has(k)) {
      filtered[k] = v;
      matched++;
    }
  }
  return matched > 0 ? filtered : null;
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

  const speedBadge = doc.createElement("span");
  speedBadge.dataset.rsgVideoSpeed = "";
  Object.assign(speedBadge.style, {
    display: "none",
    padding: "4px 10px",
    borderRadius: "6px",
    fontSize: "13px",
    fontWeight: "700",
    letterSpacing: "0.06em",
    backgroundColor: "rgba(56, 189, 248, 0.22)",
    border: "1px solid rgba(56, 189, 248, 0.45)",
    color: "#bae6fd",
  });

  const captionBadge = doc.createElement("span");
  captionBadge.dataset.rsgVideoCaptions = "";
  captionBadge.textContent = "CC";
  Object.assign(captionBadge.style, {
    display: "none",
    padding: "4px 8px",
    borderRadius: "6px",
    fontSize: "13px",
    fontWeight: "700",
    letterSpacing: "0.06em",
    backgroundColor: "rgba(34, 197, 94, 0.22)",
    border: "1px solid rgba(74, 222, 128, 0.45)",
    color: "#bbf7d0",
  });

  leftBadges.appendChild(formatBadge);
  leftBadges.appendChild(muteBadge);
  leftBadges.appendChild(speedBadge);
  leftBadges.appendChild(captionBadge);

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
    speedBadge,
    captionBadge,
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
  options: VideoControllerOptions = {}
): VideoController {
  let stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;
  let stageHeight = options.stageHeight ?? DEFAULT_STAGE_HEIGHT;
  const adapters = options.adapters ?? [];
  const instances = new Map<object, ActiveVideo>();
  let nextClipId = 1;

  const stopTimer = (entry: ActiveVideo) => {
    if (entry.timerId !== null) {
      clearInterval(entry.timerId);
      entry.timerId = null;
    }
  };

  const destroyAdapter = (entry: ActiveVideo) => {
    entry.adapterGeneration++;
    if (entry.adapterSession) {
      const session = entry.adapterSession;
      entry.adapterSession = null;
      session.destroy();
    }
  };

  const seedRuntimeDefaults = (entry: ActiveVideo) => {
    const rf = (entry.node.runtimeFields ??= {});
    rf.state = entry.state;
    rf.position = entry.position;
    rf.duration = entry.duration;
    rf.errorCode = entry.errorCode;
    rf.errorMsg = entry.errorMsg;
    rf.errorStr = entry.errorStr;
    rf.errorInfo = entry.errorInfo;
    rf.bufferingStatus = entry.bufferingStatus;
    rf.streamInfo = entry.streamInfo;
    rf.streamingSegment = entry.streamingSegment;
    rf.downloadedSegment = entry.downloadedSegment;
    rf.availableAudioTracks = entry.availableAudioTracks;
    rf.currentAudioTrack = entry.currentAudioTrack;
    rf.availableSubtitleTracks = entry.availableSubtitleTracks;
    rf.currentSubtitleTrack = entry.currentSubtitleTrack;
    rf.captionMode = entry.captionMode;
    rf.globalCaptionMode = entry.globalCaptionMode;
    rf.timedMetaData = entry.timedMetaData;
    rf.timedMetaData2 = entry.timedMetaData2;
    rf.contentIndex = entry.contentIndex;
    rf.nextContentIndex = entry.nextContentIndex;
    rf.playbackSpeed = entry.playbackSpeed;
    rf.trickPlayMode = entry.trickPlayMode;
    rf.trickPlayPosition = entry.trickPlayPosition;
    rf.clipId = entry.clipId;
    rf.timeToStartStreaming = entry.timeToStartStreaming;
    rf.positionInfo = entry.positionInfo;
    rf.playStartInfo = entry.playStartInfo;
    rf.decoderStats = entry.decoderStats;
  };

  const setPlaybackState = (entry: ActiveVideo, next: VideoPlaybackState, force = false) => {
    const changed = entry.state !== next;
    entry.state = next;
    if (entry.node.element) {
      entry.node.element.dataset.rsgVideoState = next;
    }
    if (changed || force) {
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

  const getEffectiveEnd = (entry: ActiveVideo): number => {
    if (entry.clipEnd > entry.clipStart) {
      return entry.duration > 0 ? Math.min(entry.duration, entry.clipEnd) : entry.clipEnd;
    }
    return entry.duration;
  };

  const emitPositionInfo = (entry: ActiveVideo, pos: number) => {
    const info: VideoPositionInfo = {
      audio: pos,
      clip_id: entry.clipId,
      epoch: 0,
      video: pos,
    };
    entry.positionInfo = info;
    dispatchFieldChange(entry.node.ref, "positionInfo", info);
  };

  const setPosition = (entry: ActiveVideo, next: number, forceDispatch = false) => {
    const safe = Number.isFinite(next) && next >= 0 ? next : 0;
    const upper = entry.duration > 0 ? entry.duration : safe;
    const clamped = Math.min(upper, safe);
    const changed = entry.position !== clamped;
    entry.position = clamped;
    if (changed || forceDispatch) {
      dispatchFieldChange(entry.node.ref, "position", clamped);
      if (entry.state === "playing" || entry.state === "paused") {
        emitPositionInfo(entry, clamped);
      }
    }
  };

  const emitBufferingStatus = (entry: ActiveVideo, status: VideoBufferingStatus | null) => {
    entry.bufferingStatus = status;
    dispatchFieldChange(entry.node.ref, "bufferingStatus", status);
  };

  const emitStreamInfo = (entry: ActiveVideo, partial: Partial<VideoStreamInfo>) => {
    const prev = entry.streamInfo;
    const next: VideoStreamInfo = {
      isResume: partial.isResume ?? prev?.isResume ?? false,
      isUnderrun: partial.isUnderrun ?? prev?.isUnderrun ?? false,
      measuredBitrate: partial.measuredBitrate ?? prev?.measuredBitrate ?? 15_000_000,
      streamBitrate: partial.streamBitrate ?? prev?.streamBitrate ?? 2_500_000,
      streamUrl: partial.streamUrl ?? prev?.streamUrl ?? entry.activeContent.rawUrl,
    };
    entry.streamInfo = next;
    dispatchFieldChange(entry.node.ref, "streamInfo", next);
  };

  const emitStreamingSegment = (entry: ActiveVideo, partial: Partial<VideoStreamingSegment>) => {
    const seg = buildStreamingSegment(partial, entry.activeContent.rawUrl);
    entry.streamingSegment = seg;
    dispatchFieldChange(entry.node.ref, "streamingSegment", seg);
  };

  const emitDownloadedSegment = (entry: ActiveVideo, partial: Partial<VideoDownloadedSegment>) => {
    const seg = buildDownloadedSegment(partial, entry.activeContent.rawUrl);
    entry.downloadedSegment = seg;
    dispatchFieldChange(entry.node.ref, "downloadedSegment", seg);
  };

  const emitPlayStartInfo = (entry: ActiveVideo, startType: string, totalDur: number) => {
    const info: VideoPlayStartInfo = {
      drm_lic_acq_dur: 0,
      drm_lic_acq_start: 0,
      drm_load_dur: 0,
      drm_load_start: 0,
      manifest_dur: entry.activeContent.streamFormat === "hls" || entry.activeContent.streamFormat === "dash" ? 0.02 : 0,
      manifest_start: 0,
      prebuf_dur: Math.min(totalDur, 0.03),
      prebuf_start: 0.01,
      start_type: startType,
      total_dur: totalDur,
    };
    entry.playStartInfo = info;
    dispatchFieldChange(entry.node.ref, "playStartInfo", info);
  };

  const setTimeToStartStreaming = (entry: ActiveVideo, seconds: number) => {
    if (entry.timeToStartStreaming !== seconds) {
      entry.timeToStartStreaming = seconds;
      dispatchFieldChange(entry.node.ref, "timeToStartStreaming", seconds);
    }
  };

  const setPlaybackSpeedInternal = (
    entry: ActiveVideo,
    speed: number,
    explicitMode?: VideoTrickPlayMode
  ) => {
    const safeSpeed = Number.isFinite(speed) && speed !== 0 ? speed : 1;
    const mode: VideoTrickPlayMode =
      explicitMode ?? (safeSpeed > 1 ? "fwd" : safeSpeed < 0 ? "rev" : "none");

    const speedChanged = entry.playbackSpeed !== safeSpeed;
    const modeChanged = entry.trickPlayMode !== mode;
    entry.playbackSpeed = safeSpeed;
    entry.trickPlayMode = mode;

    if (entry.nativePlayable || entry.adapterSession) {
      try {
        entry.videoEl.playbackRate = safeSpeed > 0 ? safeSpeed : 1;
      } catch {
        // Ignore unsupported playbackRate values in headless DOM.
      }
    }

    if (speedChanged) {
      dispatchFieldChange(entry.node.ref, "playbackSpeed", safeSpeed);
    }
    if (modeChanged) {
      dispatchFieldChange(entry.node.ref, "trickPlayMode", mode);
    }
    if (mode !== "none") {
      entry.trickPlayPosition = entry.position;
      dispatchFieldChange(entry.node.ref, "trickPlayPosition", entry.trickPlayPosition);
    }
  };

  const clearErrorFields = (entry: ActiveVideo) => {
    if (entry.errorCode !== 0) {
      entry.errorCode = 0;
      dispatchFieldChange(entry.node.ref, "errorCode", 0);
    }
    if (entry.errorMsg !== "") {
      entry.errorMsg = "";
      dispatchFieldChange(entry.node.ref, "errorMsg", "");
    }
    if (entry.errorStr !== "") {
      entry.errorStr = "";
      dispatchFieldChange(entry.node.ref, "errorStr", "");
    }
    if (entry.errorInfo !== null) {
      entry.errorInfo = null;
      dispatchFieldChange(entry.node.ref, "errorInfo", null);
    }
  };

  const updatePlaceholderUi = (entry: ActiveVideo) => {
    const { placeholder, node } = entry;
    const content = entry.activeContent;
    const el = node.element;
    if (!el) {
      return;
    }

    const showPlaceholder = !entry.nativeFrameReady;
    placeholder.root.style.display = showPlaceholder ? "flex" : "none";
    el.dataset.rsgVideoMode = showPlaceholder
      ? "placeholder"
      : entry.adapterSession
        ? entry.adapterSession.adapterName
        : "native";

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

    if (entry.trickPlayMode !== "none" || entry.playbackSpeed !== 1) {
      const dir = entry.playbackSpeed < 0 ? "REV" : "FWD";
      placeholder.speedBadge.textContent = `${Math.abs(entry.playbackSpeed)}x ${dir}`;
      placeholder.speedBadge.style.display = "inline-block";
    } else {
      placeholder.speedBadge.style.display = "none";
    }

    const ccOn = isCaptionsEffectiveOn(entry);
    placeholder.captionBadge.style.display = ccOn ? "inline-block" : "none";
    placeholder.captionBadge.textContent = entry.currentSubtitleTrack
      ? `CC (${entry.currentSubtitleTrack})`
      : "CC";

    placeholder.titleEl.textContent =
      content.title || (content.url ? "Video Preview" : "No Video Content");
    placeholder.subtitleEl.textContent =
      entry.state === "error" && entry.errorMsg
        ? `Error ${entry.errorCode}: ${entry.errorMsg}`
        : content.hasDrmConfig
          ? "DRM metadata detected — clean-room placeholder preview active"
          : content.rawUrl || "Attach a <ContentNode url=... /> to preview playback";

    const enableUi = node.props.enableUI !== false && content.rawUrl !== "__hidden_ui__";
    placeholder.uiBar.style.display = enableUi ? "flex" : "none";

    const pct =
      entry.duration > 0
        ? Math.max(0, Math.min(100, (entry.position / entry.duration) * 100))
        : 0;
    placeholder.progressFill.style.width = `${pct.toFixed(1)}%`;
    placeholder.timecodeEl.textContent = content.live
      ? `${formatTimecode(entry.position)} / LIVE`
      : `${formatTimecode(entry.position)} / ${formatTimecode(entry.duration)}`;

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

  const setAvailableAudioTracksInternal = (
    entry: ActiveVideo,
    tracks: VideoAudioTrack[],
    activeTrackId?: string
  ) => {
    const cloned = tracks.map((t) => ({ ...t }));
    entry.availableAudioTracks = cloned;
    dispatchFieldChange(entry.node.ref, "availableAudioTracks", cloned);

    const nextActive =
      activeTrackId !== undefined
        ? activeTrackId
        : entry.audioTrack && cloned.some((t) => t.Track === entry.audioTrack)
          ? entry.audioTrack
          : cloned[0]?.Track ?? "";
    if (entry.currentAudioTrack !== nextActive) {
      entry.currentAudioTrack = nextActive;
      dispatchFieldChange(entry.node.ref, "currentAudioTrack", nextActive);
    }
  };

  const setAvailableSubtitleTracksInternal = (
    entry: ActiveVideo,
    tracks: VideoSubtitleTrack[],
    activeTrackId?: string
  ) => {
    const cloned = tracks.map((t) => ({ ...t }));
    entry.availableSubtitleTracks = cloned;
    dispatchFieldChange(entry.node.ref, "availableSubtitleTracks", cloned);

    const preferred =
      activeTrackId !== undefined
        ? activeTrackId
        : entry.subtitleTrack && cloned.some((t) => t.TrackName === entry.subtitleTrack)
          ? entry.subtitleTrack
          : entry.activeContent.subtitleConfigTrackName || cloned[0]?.TrackName || "";
    if (entry.currentSubtitleTrack !== preferred) {
      entry.currentSubtitleTrack = preferred;
      dispatchFieldChange(entry.node.ref, "currentSubtitleTrack", preferred);
    }
  };

  const selectAudioTrackInternal = (entry: ActiveVideo, trackId: string) => {
    entry.audioTrack = trackId;
    entry.adapterSession?.selectAudioTrack?.(trackId);
    const changed = entry.currentAudioTrack !== trackId;
    entry.currentAudioTrack = trackId;
    if (changed) {
      dispatchFieldChange(entry.node.ref, "currentAudioTrack", trackId);
    }

    // Hardware-verified on Roku OS 16.0.4: non-seamless audio track switch rebuffers briefly.
    if (
      changed &&
      trackId &&
      entry.state === "playing" &&
      entry.node.props.seamlessAudioTrackSelection !== true
    ) {
      emitStreamInfo(entry, { isResume: false, isUnderrun: false });
      setTimeToStartStreaming(entry, 0);
      setPlaybackState(entry, "buffering");
      emitBufferingStatus(entry, {
        actualStart: entry.position,
        isUnderrun: false,
        percentage: 100,
        prebufferDone: true,
      });
      setTimeToStartStreaming(entry, 0.05);
      emitBufferingStatus(entry, null);
      setPlaybackState(entry, "playing");
      emitPlayStartInfo(entry, "seek-aud", 0.05);
    }
  };

  const selectSubtitleTrackInternal = (entry: ActiveVideo, trackName: string) => {
    entry.subtitleTrack = trackName;
    entry.adapterSession?.selectSubtitleTrack?.(trackName);
    if (entry.currentSubtitleTrack !== trackName) {
      entry.currentSubtitleTrack = trackName;
      dispatchFieldChange(entry.node.ref, "currentSubtitleTrack", trackName);
    }
    updatePlaceholderUi(entry);
  };

  const emitTimedMetaDataInternal = (
    entry: ActiveVideo,
    cue: Record<string, unknown>,
    options?: InjectTimedMetaDataOptions
  ): boolean => {
    const filtered = filterTimedMetaData(
      cue,
      entry.node.props.timedMetaDataSelectionKeys,
      options?.bypassSelectionKeys === true
    );
    if (!filtered) {
      return false;
    }
    const pos =
      typeof options?.position === "number" && Number.isFinite(options.position)
        ? options.position
        : entry.position;
    const payload: VideoTimedMetaData = {
      ...filtered,
      position: pos,
    };
    const payload2: VideoTimedMetaData2 = {
      data: { ...filtered },
      pts: pos,
    };
    entry.timedMetaData = payload;
    entry.timedMetaData2 = payload2;
    dispatchFieldChange(entry.node.ref, "timedMetaData", payload);
    dispatchFieldChange(entry.node.ref, "timedMetaData2", payload2);
    return true;
  };

  const injectErrorInternal = (entry: ActiveVideo, opts: InjectVideoErrorOptions) => {
    stopTimer(entry);
    const errorCode = opts.errorCode;
    const errorMsg = opts.errorMsg ?? defaultErrorMessageForCode(errorCode);
    const errorStr = opts.errorStr ?? errorMsg;
    const category =
      opts.errorInfo?.category ??
      (errorCode === -1 || errorCode === -2 ? "http" : "mediaplayer");
    const errInfo: VideoErrorInfo = {
      category,
      clipid: opts.errorInfo?.clipid ?? opts.errorInfo?.clipId ?? entry.clipId,
      clipId: opts.errorInfo?.clipId ?? opts.errorInfo?.clipid ?? entry.clipId,
      dbgmsg: opts.errorInfo?.dbgmsg ?? errorStr,
      drmerrcode: opts.errorInfo?.drmerrcode ?? 0,
      errcode: opts.errorInfo?.errcode ?? (errorCode === -1 ? 2 : errorCode === -2 ? 1 : 0),
      ignored: opts.errorInfo?.ignored ?? false,
      source: opts.errorInfo?.source ?? "buffer:reader",
    };

    // Hardware-verified on Roku OS 16.0.4: errorMsg -> errorCode -> errorStr -> errorInfo -> bufferingStatus(null) -> state("error").
    entry.errorMsg = errorMsg;
    entry.errorCode = errorCode;
    entry.errorStr = errorStr;
    entry.errorInfo = errInfo;
    dispatchFieldChange(entry.node.ref, "errorMsg", errorMsg);
    dispatchFieldChange(entry.node.ref, "errorCode", errorCode);
    dispatchFieldChange(entry.node.ref, "errorStr", errorStr);
    dispatchFieldChange(entry.node.ref, "errorInfo", errInfo);

    if (entry.bufferingStatus !== null) {
      emitBufferingStatus(entry, null);
    }

    setPlaybackState(entry, "error", true);

    if (entry.node.props.contentIsPlaylist === true && entry.activeContent.ignoreStreamErrors) {
      if (advancePlaylist(entry, false)) {
        return;
      }
    }

    if (opts.finishAfterError) {
      setPlaybackState(entry, "finished");
    }
    updatePlaceholderUi(entry);
  };

  const attachSourceForContent = (entry: ActiveVideo, content: ResolvedVideoContent) => {
    destroyAdapter(entry);
    entry.nativeFrameReady = false;
    entry.nativePlayable = false;

    if (!content.url || content.hasDrmConfig) {
      entry.videoEl.removeAttribute("src");
      return;
    }

    // Prefer matching opt-in non-DRM streaming adapter (e.g. hls.js, dash.js).
    const matchingAdapter = adapters.find((a) =>
      a.canHandle(content.streamFormat, content.url, entry.videoEl)
    );
    if (matchingAdapter) {
      const gen = ++entry.adapterGeneration;
      const callbacks = {
        onReady: (details?: { duration?: number }) => {
          if (entry.adapterGeneration !== gen) return;
          if (details?.duration && details.duration > 0) {
            setDuration(entry, details.duration);
          }
          entry.nativeFrameReady = true;
          updatePlaceholderUi(entry);
        },
        onStreamInfo: (info: Partial<VideoStreamInfo>) => {
          if (entry.adapterGeneration !== gen) return;
          emitStreamInfo(entry, info);
        },
        onStreamingSegment: (seg: Partial<VideoStreamingSegment>) => {
          if (entry.adapterGeneration !== gen) return;
          emitStreamingSegment(entry, seg);
        },
        onDownloadedSegment: (seg: Partial<VideoDownloadedSegment>) => {
          if (entry.adapterGeneration !== gen) return;
          emitDownloadedSegment(entry, seg);
        },
        onAudioTracks: (tracks: VideoAudioTrack[], currentTrackId?: string) => {
          if (entry.adapterGeneration !== gen) return;
          setAvailableAudioTracksInternal(entry, tracks, currentTrackId);
        },
        onSubtitleTracks: (tracks: VideoSubtitleTrack[], currentTrackId?: string) => {
          if (entry.adapterGeneration !== gen) return;
          setAvailableSubtitleTracksInternal(entry, tracks, currentTrackId);
        },
        onTimedMetaData: (cue: Record<string, unknown>, pos?: number) => {
          if (entry.adapterGeneration !== gen) return;
          emitTimedMetaDataInternal(entry, cue, { position: pos });
        },
        onError: (err: {
          errorCode: number;
          errorMsg?: string;
          errorStr?: string;
          errorInfo?: Partial<VideoErrorInfo>;
        }) => {
          if (entry.adapterGeneration !== gen) return;
          injectErrorInternal(entry, err);
        },
      };

      try {
        const result = matchingAdapter.attach(entry.videoEl, content.url, callbacks);
        if (result && typeof (result as Promise<VideoAdapterSession>).then === "function") {
          void (result as Promise<VideoAdapterSession>)
            .then((session) => {
              if (entry.adapterGeneration !== gen) {
                session.destroy();
                return;
              }
              entry.adapterSession = session;
              entry.nativePlayable = true;
              session.setCaptionMode?.(isCaptionsEffectiveOn(entry));
              updatePlaceholderUi(entry);
            })
            .catch(() => {
              if (entry.adapterGeneration !== gen) return;
              // Fall back cleanly to clean-room placeholder preview if optional adapter is unavailable.
              entry.adapterSession = null;
              entry.nativePlayable = false;
              updatePlaceholderUi(entry);
            });
        } else {
          const session = result as VideoAdapterSession;
          entry.adapterSession = session;
          entry.nativePlayable = true;
          session.setCaptionMode?.(isCaptionsEffectiveOn(entry));
        }
      } catch {
        entry.adapterSession = null;
        entry.nativePlayable = false;
      }
      return;
    }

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
  };

  const applyActiveItemContent = (
    entry: ActiveVideo,
    content: ResolvedVideoContent,
    forceReload: boolean
  ) => {
    entry.activeContent = content;
    entry.clipStart = content.clipStart;
    entry.clipEnd = content.clipEnd;

    const identity = `${content.url}|${content.streamFormat}|${content.hasDrmConfig}|${content.clipStart}|${content.clipEnd}`;
    if (forceReload || content.url !== entry.lastUrl || identity !== entry.lastContentIdentity) {
      entry.lastUrl = content.url;
      entry.lastContentIdentity = identity;
      attachSourceForContent(entry, content);

      const minDuration = content.clipEnd > 0 ? content.clipEnd : 0;
      const fallbackDuration =
        content.length > 0
          ? Math.max(content.length, minDuration)
          : content.url
            ? Math.max(DEFAULT_PREVIEW_DURATION_SEC, minDuration)
            : 0;
      setDuration(entry, fallbackDuration);
    } else if (content.length > 0 && !entry.nativeFrameReady && entry.duration !== content.length) {
      setDuration(entry, content.length);
    }
  };

  const beginPlaybackForCurrentItem = (
    entry: ActiveVideo,
    mode: "play" | "replay" | "skip",
    targetIndex: number
  ) => {
    const playlist = resolvePlaylistItems(entry.node, pkgBaseUrl);
    entry.playlistLength = playlist.length;
    const isPlaylist = entry.node.props.contentIsPlaylist === true;

    if (isPlaylist && playlist.length === 0) {
      injectErrorInternal(entry, {
        errorCode: -4,
        errorStr: "There are no streams in the content list to play.",
        errorInfo: {
          category: "mediaplayer",
          errcode: 8,
          source: "buffer:contentlist",
        },
      });
      return;
    }

    const resolvedIdx = isPlaylist
      ? Math.max(0, Math.min(playlist.length - 1, targetIndex))
      : 0;
    const content = playlist[resolvedIdx] ?? resolveSingleContentProps(null, pkgBaseUrl);

    if (mode === "skip") {
      // Clear tracks from previous playlist item (hardware-verified on Roku OS 16.0.4).
      if (entry.availableAudioTracks.length > 0) {
        setAvailableAudioTracksInternal(entry, [], "");
      }
      if (entry.availableSubtitleTracks.length > 0) {
        setAvailableSubtitleTracksInternal(entry, [], "");
      }
    }

    applyActiveItemContent(entry, content, mode === "skip");

    if (!content.url) {
      entry.clipId = nextClipId++;
      dispatchFieldChange(entry.node.ref, "clipId", entry.clipId);
      injectErrorInternal(entry, {
        errorCode: -3,
        errorStr: "got invalid pathname, load the next one.",
        errorInfo: {
          category: "mediaplayer",
          clipid: entry.clipId,
          clipId: entry.clipId,
          errcode: 8,
          source: "buffer:contentlist",
        },
      });
      return;
    }

    clearErrorFields(entry);
    setPlaybackSpeedInternal(entry, 1, "none");

    if (entry.contentIndex !== resolvedIdx) {
      entry.contentIndex = resolvedIdx;
      dispatchFieldChange(entry.node.ref, "contentIndex", resolvedIdx);
    }

    entry.clipId = nextClipId++;
    dispatchFieldChange(entry.node.ref, "clipId", entry.clipId);

    const startPos = mode === "replay" ? content.clipStart : content.clipStart;
    setTimeToStartStreaming(entry, 0);
    setPlaybackState(entry, "buffering");
    emitBufferingStatus(entry, {
      actualStart: startPos,
      isUnderrun: false,
      percentage: 0,
      prebufferDone: false,
    });

    emitStreamInfo(entry, {
      isResume: false,
      isUnderrun: false,
      streamUrl: content.rawUrl,
    });

    if (content.subtitleTracks.length > 0 && entry.availableSubtitleTracks.length === 0) {
      setAvailableSubtitleTracksInternal(
        entry,
        content.subtitleTracks,
        entry.subtitleTrack || content.subtitleConfigTrackName || content.subtitleTracks[0]?.TrackName
      );
    }

    if (entry.duration > 0) {
      dispatchFieldChange(entry.node.ref, "duration", entry.duration);
    }

    emitBufferingStatus(entry, {
      actualStart: startPos,
      isUnderrun: false,
      percentage: 100,
      prebufferDone: true,
    });
    setTimeToStartStreaming(entry, 0.05);
    emitBufferingStatus(entry, null);

    if (entry.nativePlayable) {
      try {
        entry.videoEl.currentTime = startPos;
      } catch {
        // Ignore unready currentTime assignment.
      }
      const playResult = entry.videoEl.play?.();
      if (playResult && typeof playResult.catch === "function") {
        playResult.catch(() => {
          setPlaybackState(entry, "playing");
        });
      }
    }

    setPlaybackState(entry, "playing");
    setPosition(entry, startPos, true);
    emitStreamingSegment(entry, {
      segBitrateBps: entry.streamInfo?.streamBitrate ?? 2_500_000,
      segSequence: 0,
      segStartTime: startPos,
      segType: content.streamFormat === "hls" || content.streamFormat === "dash" ? 2 : 0,
      segTypeStr: content.streamFormat === "hls" || content.streamFormat === "dash" ? "video" : "mux",
      segUrl: content.rawUrl,
    });
    emitPlayStartInfo(entry, mode === "skip" ? "seek" : "init", 0.05);

    if (entry.node.props.enableDecoderStats === true) {
      const stats: VideoDecoderStats = {
        frameDropCount: 0,
        renderCount: 0,
        repeatCount: 0,
        streamErrorCount: 0,
      };
      entry.decoderStats = stats;
      dispatchFieldChange(entry.node.ref, "decoderStats", stats);
    }

    startPositionTimer(entry);
    updatePlaceholderUi(entry);
  };

  const advancePlaylist = (entry: ActiveVideo, isSkipCommand: boolean): boolean => {
    const isPlaylist = entry.node.props.contentIsPlaylist === true;
    const playlist = resolvePlaylistItems(entry.node, pkgBaseUrl);
    entry.playlistLength = playlist.length;

    if (!isPlaylist || playlist.length === 0) {
      if (isSkipCommand) {
        return false;
      }
      if (entry.node.props.loop === true) {
        setPosition(entry, entry.clipStart, true);
        return true;
      }
      stopTimer(entry);
      setTimeToStartStreaming(entry, 0);
      setPlaybackState(entry, "finished");
      updatePlaceholderUi(entry);
      return false;
    }

    let targetIdx: number;
    if (entry.nextContentIndex >= 0) {
      targetIdx = entry.nextContentIndex;
      entry.nextContentIndex = -1;
      entry.node.props.nextContentIndex = -1;
      entry.lastNextContentIndexProp = -1;
      dispatchFieldChange(entry.node.ref, "nextContentIndex", -1);
    } else {
      targetIdx = (entry.contentIndex >= 0 ? entry.contentIndex : 0) + 1;
    }

    if (targetIdx >= playlist.length) {
      if (entry.node.props.loop === true) {
        targetIdx = 0;
      } else {
        stopTimer(entry);
        setTimeToStartStreaming(entry, 0);
        setPlaybackState(entry, "finished");
        updatePlaceholderUi(entry);
        return false;
      }
    }

    beginPlaybackForCurrentItem(entry, "skip", targetIdx);
    return true;
  };

  const handleClipBoundaryReached = (entry: ActiveVideo) => {
    const effectiveEnd = getEffectiveEnd(entry);
    if (effectiveEnd > 0) {
      setPosition(entry, effectiveEnd);
    }
    setPlaybackSpeedInternal(entry, 1, "none");
    advancePlaylist(entry, false);
  };

  const advancePositionInternal = (
    entry: ActiveVideo,
    deltaSeconds: number,
    applyPlaybackSpeed = false
  ) => {
    if (!Number.isFinite(deltaSeconds)) {
      return;
    }
    const effectiveDelta = applyPlaybackSpeed ? deltaSeconds * entry.playbackSpeed : deltaSeconds;
    const nextPos = entry.position + effectiveDelta;
    const effectiveEnd = getEffectiveEnd(entry);

    if (effectiveDelta < 0 && nextPos <= entry.clipStart) {
      setPosition(entry, entry.clipStart, true);
      if (entry.playbackSpeed < 0) {
        setPlaybackSpeedInternal(entry, 1, "none");
      }
      updatePlaceholderUi(entry);
      return;
    }

    if (effectiveEnd > 0 && nextPos >= effectiveEnd) {
      handleClipBoundaryReached(entry);
      return;
    }

    setPosition(entry, Math.max(entry.clipStart, nextPos));
    if (entry.trickPlayMode !== "none") {
      entry.trickPlayPosition = entry.position;
      dispatchFieldChange(entry.node.ref, "trickPlayPosition", entry.trickPlayPosition);
    }
    updatePlaceholderUi(entry);
  };

  const startPositionTimer = (entry: ActiveVideo) => {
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
        const current = entry.videoEl.currentTime;
        const effectiveEnd = getEffectiveEnd(entry);
        if (entry.clipEnd > entry.clipStart && effectiveEnd > 0 && current >= effectiveEnd) {
          entry.videoEl.pause?.();
          handleClipBoundaryReached(entry);
          return;
        }
        setPosition(entry, current);
        updatePlaceholderUi(entry);
      } else {
        advancePositionInternal(entry, intervalMs / 1000, true);
      }
    }, intervalMs);
  };

  const performSeek = (entry: ActiveVideo, rawTarget: number) => {
    const effectiveEnd = getEffectiveEnd(entry);
    const upper = effectiveEnd > 0 ? effectiveEnd : entry.duration > 0 ? entry.duration : rawTarget;
    const clamped = Math.max(entry.clipStart, Math.min(upper, Math.max(0, rawTarget)));

    const wasActive =
      entry.state === "playing" || entry.state === "paused" || entry.state === "buffering";

    if (wasActive) {
      emitStreamInfo(entry, { isResume: true, isUnderrun: false });
      setTimeToStartStreaming(entry, 0);
    }

    if (entry.nativePlayable) {
      try {
        entry.videoEl.currentTime = clamped;
      } catch {
        // Ignore seek errors before media metadata is ready.
      }
    }

    setPosition(entry, clamped, true);

    if (wasActive) {
      const autoplay =
        entry.node.props.autoplayAfterSeek !== false &&
        entry.node.props.autoPlayAfterSeek !== false;
      setPlaybackState(entry, "buffering");
      emitBufferingStatus(entry, {
        actualStart: clamped,
        isUnderrun: false,
        percentage: 100,
        prebufferDone: true,
      });
      setTimeToStartStreaming(entry, 0.05);
      emitBufferingStatus(entry, null);
      if (autoplay) {
        setPlaybackState(entry, "playing");
        startPositionTimer(entry);
      } else {
        stopTimer(entry);
        setPlaybackState(entry, "paused");
      }
      emitPlayStartInfo(entry, "seek", 0.05);
    }

    updatePlaceholderUi(entry);
  };

  const stepTrickPlay = (entry: ActiveVideo, direction: "fwd" | "rev") => {
    const steps = direction === "fwd" ? FWD_SPEED_STEPS : REV_SPEED_STEPS;
    const currentIdx = steps.indexOf(entry.playbackSpeed);
    const nextSpeed = currentIdx >= 0 ? steps[(currentIdx + 1) % steps.length]! : steps[0]!;
    setPlaybackSpeedInternal(entry, nextSpeed, direction);
    if (entry.state === "paused") {
      setPlaybackState(entry, "playing");
      startPositionTimer(entry);
    }
    updatePlaceholderUi(entry);
  };

  const executeControlCommand = (entry: ActiveVideo, rawControl: string) => {
    const control = rawControl.toLowerCase();
    switch (control) {
      case "none": {
        stopTimer(entry);
        setPlaybackSpeedInternal(entry, 1, "none");
        if (entry.bufferingStatus !== null) {
          emitBufferingStatus(entry, null);
        }
        setPlaybackState(entry, "none");
        break;
      }
      case "prebuffer": {
        const playlist = resolvePlaylistItems(entry.node, pkgBaseUrl);
        const startIdx =
          entry.node.props.contentIsPlaylist === true && entry.nextContentIndex >= 0
            ? entry.nextContentIndex
            : 0;
        const content = playlist[startIdx] ?? resolveSingleContentProps(null, pkgBaseUrl);
        applyActiveItemContent(entry, content, false);
        if (!content.url) {
          injectErrorInternal(entry, {
            errorCode: -3,
            errorStr: "got invalid pathname, load the next one.",
            errorInfo: { category: "mediaplayer", errcode: 8, source: "buffer:contentlist" },
          });
        } else {
          if (entry.nativePlayable) {
            entry.videoEl.preload = "auto";
            entry.videoEl.load?.();
          }
          if (entry.contentIndex !== startIdx) {
            entry.contentIndex = startIdx;
            dispatchFieldChange(entry.node.ref, "contentIndex", startIdx);
          }
          setPlaybackState(entry, "buffering");
          emitBufferingStatus(entry, {
            actualStart: content.clipStart,
            isUnderrun: false,
            percentage: 100,
            prebufferDone: true,
          });
          emitStreamInfo(entry, { isResume: false, isUnderrun: false, streamUrl: content.rawUrl });
        }
        break;
      }
      case "play":
      case "replay": {
        let targetIdx = 0;
        if (entry.node.props.contentIsPlaylist === true && entry.nextContentIndex >= 0) {
          targetIdx = entry.nextContentIndex;
          entry.nextContentIndex = -1;
          entry.node.props.nextContentIndex = -1;
          entry.lastNextContentIndexProp = -1;
          dispatchFieldChange(entry.node.ref, "nextContentIndex", -1);
        }
        beginPlaybackForCurrentItem(entry, control === "replay" ? "replay" : "play", targetIdx);
        break;
      }
      case "skipcontent": {
        advancePlaylist(entry, true);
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
        if (!entry.activeContent.url) {
          injectErrorInternal(entry, {
            errorCode: -3,
            errorStr: "got invalid pathname, load the next one.",
            errorInfo: { category: "mediaplayer", errcode: 8, source: "buffer:contentlist" },
          });
          break;
        }
        setPlaybackSpeedInternal(entry, 1, "none");
        if (entry.nativePlayable) {
          const playResult = entry.videoEl.play?.();
          if (playResult && typeof playResult.catch === "function") {
            playResult.catch(() => {});
          }
        }
        setPlaybackState(entry, "playing");
        startPositionTimer(entry);
        break;
      }
      case "fwd":
      case "fastforward": {
        stepTrickPlay(entry, "fwd");
        break;
      }
      case "rev":
      case "rewind": {
        stepTrickPlay(entry, "rev");
        break;
      }
      case "stop": {
        stopTimer(entry);
        setPlaybackSpeedInternal(entry, 1, "none");
        if (entry.bufferingStatus !== null) {
          emitBufferingStatus(entry, null);
        }
        if (entry.nativePlayable) {
          entry.videoEl.pause?.();
          try {
            entry.videoEl.currentTime = 0;
          } catch {
            // Ignore reset errors.
          }
        }
        setTimeToStartStreaming(entry, 0);
        setPosition(entry, 0);
        if (entry.node.props.asyncStopSemantics === true) {
          setPlaybackState(entry, "stopping");
        }
        setPlaybackState(entry, "stopped");
        break;
      }
      default:
        break;
    }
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

    const initialGlobalCaptionMode = normalizeGlobalCaptionMode(node.props.globalCaptionMode);
    const initialCaptionMode = normalizeCaptionMode(node.props.captionMode);

    entry = {
      node,
      videoEl,
      placeholder,
      state: "none",
      position: 0,
      duration: 0,
      clipStart: 0,
      clipEnd: 0,
      clipId: 0,
      contentIndex: -1,
      nextContentIndex: -1,
      playlistLength: 0,
      playbackSpeed: 1,
      trickPlayMode: "none",
      trickPlayPosition: 0,
      errorCode: 0,
      errorMsg: "",
      errorStr: "",
      errorInfo: null,
      bufferingStatus: null,
      streamInfo: null,
      streamingSegment: null,
      downloadedSegment: null,
      availableAudioTracks: [],
      audioTrack: "",
      currentAudioTrack: "",
      availableSubtitleTracks: [],
      subtitleTrack: "",
      currentSubtitleTrack: "",
      captionMode: initialCaptionMode,
      globalCaptionMode: initialGlobalCaptionMode,
      timedMetaData: null,
      timedMetaData2: null,
      timeToStartStreaming: 0,
      positionInfo: null,
      playStartInfo: null,
      decoderStats: null,
      lastControl: "",
      pendingControl: null,
      lastSeek: undefined,
      pendingSeek: undefined,
      lastNextContentIndexProp: -1,
      lastAudioTrackProp: "",
      lastSubtitleTrackProp: "",
      lastCaptionModeProp: initialCaptionMode,
      lastGlobalCaptionModeProp: initialGlobalCaptionMode,
      lastPlaybackSpeedProp: undefined,
      lastUrl: "",
      lastContentIdentity: "",
      nativePlayable: false,
      nativeFrameReady: false,
      adapterSession: null,
      adapterGeneration: 0,
      activeContent: resolveSingleContentProps(null, pkgBaseUrl),
      timerId: null,
      wasUnderrunBuffering: false,
    };

    const currentEntry = entry;
    videoEl.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        setDuration(currentEntry, videoEl.duration);
      }
      updatePlaceholderUi(currentEntry);
    });
    videoEl.addEventListener("loadeddata", () => {
      if (currentEntry.nativePlayable) {
        currentEntry.nativeFrameReady = true;
        updatePlaceholderUi(currentEntry);
      }
    });
    videoEl.addEventListener("playing", () => {
      if (currentEntry.nativePlayable) {
        if (currentEntry.bufferingStatus !== null) {
          emitBufferingStatus(currentEntry, null);
        }
        setPlaybackState(currentEntry, "playing");
        updatePlaceholderUi(currentEntry);
      }
    });
    videoEl.addEventListener("waiting", () => {
      if (currentEntry.nativePlayable && currentEntry.state === "playing") {
        setPlaybackState(currentEntry, "buffering");
        emitBufferingStatus(currentEntry, {
          actualStart: currentEntry.position,
          isUnderrun: true,
          percentage: 0,
          prebufferDone: false,
        });
        updatePlaceholderUi(currentEntry);
      }
    });
    videoEl.addEventListener("pause", () => {
      if (
        currentEntry.nativePlayable &&
        currentEntry.state === "playing" &&
        !videoEl.ended
      ) {
        setPlaybackState(currentEntry, "paused");
        updatePlaceholderUi(currentEntry);
      }
    });
    videoEl.addEventListener("ended", () => {
      if (currentEntry.nativePlayable) {
        handleClipBoundaryReached(currentEntry);
      }
    });
    videoEl.addEventListener("error", () => {
      // Fall back cleanly to placeholder mode rather than crashing preview UI when browser cannot decode stream.
      currentEntry.nativeFrameReady = false;
      currentEntry.nativePlayable = false;
      updatePlaceholderUi(currentEntry);
    });

    el.dataset.rsgVideoState = "none";
    el.dataset.rsgVideoMode = "placeholder";
    seedRuntimeDefaults(entry);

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

    const playlist = resolvePlaylistItems(node, pkgBaseUrl);
    entry.playlistLength = playlist.length;
    const activeIdx =
      node.props.contentIsPlaylist === true && entry.contentIndex >= 0
        ? Math.min(entry.contentIndex, Math.max(0, playlist.length - 1))
        : 0;
    const content = playlist[activeIdx] ?? resolveSingleContentProps(null, pkgBaseUrl);

    entry.videoEl.muted = node.props.mute === true;
    entry.videoEl.loop = node.props.loop === true && node.props.contentIsPlaylist !== true;

    applyActiveItemContent(entry, content, false);

    if (
      typeof node.props.nextContentIndex === "number" &&
      Number.isInteger(node.props.nextContentIndex) &&
      node.props.nextContentIndex !== entry.lastNextContentIndexProp
    ) {
      entry.lastNextContentIndexProp = node.props.nextContentIndex;
      entry.nextContentIndex = node.props.nextContentIndex;
    }

    if (typeof node.props.captionMode === "string" && node.props.captionMode !== entry.lastCaptionModeProp) {
      entry.lastCaptionModeProp = node.props.captionMode;
      const normalized = normalizeCaptionMode(node.props.captionMode);
      entry.captionMode = normalized;
      dispatchFieldChange(node.ref, "captionMode", normalized);
      entry.adapterSession?.setCaptionMode?.(isCaptionsEffectiveOn(entry));
    }

    if (
      typeof node.props.globalCaptionMode === "string" &&
      node.props.globalCaptionMode !== entry.lastGlobalCaptionModeProp
    ) {
      entry.lastGlobalCaptionModeProp = node.props.globalCaptionMode;
      const normalized = normalizeGlobalCaptionMode(node.props.globalCaptionMode);
      entry.globalCaptionMode = normalized;
      dispatchFieldChange(node.ref, "globalCaptionMode", normalized);
      entry.adapterSession?.setCaptionMode?.(isCaptionsEffectiveOn(entry));
    }

    if (typeof node.props.audioTrack === "string" && node.props.audioTrack !== entry.lastAudioTrackProp) {
      entry.lastAudioTrackProp = node.props.audioTrack;
      selectAudioTrackInternal(entry, node.props.audioTrack);
    }

    if (
      typeof node.props.subtitleTrack === "string" &&
      node.props.subtitleTrack !== entry.lastSubtitleTrackProp
    ) {
      entry.lastSubtitleTrackProp = node.props.subtitleTrack;
      selectSubtitleTrackInternal(entry, node.props.subtitleTrack);
    }

    if (
      typeof node.props.playbackSpeed === "number" &&
      Number.isFinite(node.props.playbackSpeed) &&
      node.props.playbackSpeed !== entry.lastPlaybackSpeedProp
    ) {
      entry.lastPlaybackSpeedProp = node.props.playbackSpeed;
      setPlaybackSpeedInternal(entry, node.props.playbackSpeed);
    }

    // Handle explicit seek updates (including repeated imperative seekTo() calls with the same position).
    const pendingSeek = entry.pendingSeek;
    entry.pendingSeek = undefined;
    if (pendingSeek !== undefined) {
      entry.lastSeek = pendingSeek;
      performSeek(entry, pendingSeek);
    } else if (
      typeof node.props.seek === "number" &&
      Number.isFinite(node.props.seek) &&
      node.props.seek !== entry.lastSeek
    ) {
      entry.lastSeek = node.props.seek;
      performSeek(entry, node.props.seek);
    }

    // Handle control commands (including repeated imperative commands like skipcontent() / play()).
    const pendingControl = entry.pendingControl;
    entry.pendingControl = null;
    const propControl = typeof node.props.control === "string" ? node.props.control : "";
    if (pendingControl !== null) {
      entry.lastControl = pendingControl;
      if (pendingControl) {
        executeControlCommand(entry, pendingControl);
      }
    } else if (propControl && propControl !== entry.lastControl) {
      entry.lastControl = propControl;
      executeControlCommand(entry, propControl);
    }

    updatePlaceholderUi(entry);
  };

  const notifyPropWritten = (node: HostNode, propName: string, value: HostPropValue) => {
    const entry = ensureVideoInstance(node);
    if (!entry) {
      return;
    }
    if (propName === "control") {
      entry.pendingControl = typeof value === "string" ? value : "";
    } else if (propName === "seek" && typeof value === "number" && Number.isFinite(value)) {
      entry.pendingSeek = value;
    } else if (
      propName === "nextContentIndex" &&
      typeof value === "number" &&
      Number.isInteger(value)
    ) {
      entry.lastNextContentIndexProp = value;
      entry.nextContentIndex = value;
      if (entry.node.runtimeFields) {
        entry.node.runtimeFields.nextContentIndex = value;
      }
    }
  };

  const handleKeyEvent = (node: HostNode, key: string, press: boolean): boolean => {
    if (!press || node.props.enableTrickPlay === false) {
      return false;
    }
    const entry = instances.get(node.ref);
    if (!entry) {
      return false;
    }
    const lower = key.toLowerCase();
    if (lower === "fastforward" || lower === "fwd") {
      if (entry.state === "playing" || entry.state === "paused") {
        stepTrickPlay(entry, "fwd");
        return true;
      }
    } else if (lower === "rewind" || lower === "rev") {
      if (entry.state === "playing" || entry.state === "paused") {
        stepTrickPlay(entry, "rev");
        return true;
      }
    } else if (lower === "play") {
      if (entry.trickPlayMode !== "none") {
        setPlaybackSpeedInternal(entry, 1, "none");
        updatePlaceholderUi(entry);
        return true;
      }
      if (entry.state === "playing") {
        executeControlCommand(entry, "pause");
        updatePlaceholderUi(entry);
        return true;
      }
      if (entry.state === "paused") {
        executeControlCommand(entry, "resume");
        updatePlaceholderUi(entry);
        return true;
      }
    } else if (lower === "pause" && entry.state === "playing") {
      executeControlCommand(entry, "pause");
      updatePlaceholderUi(entry);
      return true;
    }
    return false;
  };

  const buildTestHandle = (entry: ActiveVideo): VideoTestHandle => ({
    node: entry.node,
    getSnapshot: () => ({
      id: typeof entry.node.props.id === "string" ? entry.node.props.id : "",
      state: entry.state,
      position: entry.position,
      duration: entry.duration,
      clipStart: entry.clipStart,
      clipEnd: entry.clipEnd,
      clipId: entry.clipId,
      contentIndex: entry.contentIndex,
      nextContentIndex: entry.nextContentIndex,
      playlistLength: entry.playlistLength,
      playbackSpeed: entry.playbackSpeed,
      trickPlayMode: entry.trickPlayMode,
      trickPlayPosition: entry.trickPlayPosition,
      errorCode: entry.errorCode,
      errorMsg: entry.errorMsg,
      errorStr: entry.errorStr,
      errorInfo: entry.errorInfo ? { ...entry.errorInfo } : null,
      bufferingStatus: entry.bufferingStatus ? { ...entry.bufferingStatus } : null,
      streamInfo: entry.streamInfo ? { ...entry.streamInfo } : null,
      streamingSegment: entry.streamingSegment ? { ...entry.streamingSegment } : null,
      downloadedSegment: entry.downloadedSegment ? { ...entry.downloadedSegment } : null,
      availableAudioTracks: entry.availableAudioTracks.map((t) => ({ ...t })),
      audioTrack: entry.audioTrack,
      currentAudioTrack: entry.currentAudioTrack,
      availableSubtitleTracks: entry.availableSubtitleTracks.map((t) => ({ ...t })),
      subtitleTrack: entry.subtitleTrack,
      currentSubtitleTrack: entry.currentSubtitleTrack,
      captionMode: entry.captionMode,
      globalCaptionMode: entry.globalCaptionMode,
      timedMetaData: entry.timedMetaData ? { ...entry.timedMetaData } : null,
      timedMetaData2: entry.timedMetaData2
        ? { data: { ...entry.timedMetaData2.data }, pts: entry.timedMetaData2.pts }
        : null,
      timeToStartStreaming: entry.timeToStartStreaming,
      positionInfo: entry.positionInfo ? { ...entry.positionInfo } : null,
      playStartInfo: entry.playStartInfo ? { ...entry.playStartInfo } : null,
      decoderStats: entry.decoderStats ? { ...entry.decoderStats } : null,
      activeAdapter: entry.adapterSession?.adapterName ?? null,
      streamUrl: entry.activeContent.rawUrl,
      streamFormat: entry.activeContent.streamFormat,
    }),
    injectBufferingStall: (opts = {}) => {
      stopTimer(entry);
      const isUnderrun = opts.isUnderrun ?? true;
      entry.wasUnderrunBuffering = isUnderrun;
      setTimeToStartStreaming(entry, 0);
      setPlaybackState(entry, "buffering");
      emitBufferingStatus(entry, {
        actualStart: opts.actualStart ?? entry.position,
        isUnderrun,
        percentage: Math.max(0, Math.min(100, Math.round(opts.percentage ?? 0))),
        prebufferDone: opts.prebufferDone ?? false,
      });
      updatePlaceholderUi(entry);
    },
    updateBufferingProgress: (percentage, opts = {}) => {
      const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
      if (entry.state !== "buffering") {
        setPlaybackState(entry, "buffering");
      }
      emitBufferingStatus(entry, {
        actualStart: opts.actualStart ?? entry.bufferingStatus?.actualStart ?? entry.position,
        isUnderrun: opts.isUnderrun ?? entry.bufferingStatus?.isUnderrun ?? false,
        percentage: clamped,
        prebufferDone: opts.prebufferDone ?? clamped >= 100,
      });
      updatePlaceholderUi(entry);
    },
    resolveBufferingStall: (opts = {}) => {
      const wasUnderrun = entry.wasUnderrunBuffering;
      entry.wasUnderrunBuffering = false;
      emitBufferingStatus(entry, {
        actualStart: entry.bufferingStatus?.actualStart ?? entry.position,
        isUnderrun: wasUnderrun,
        percentage: 100,
        prebufferDone: true,
      });
      if (wasUnderrun) {
        emitStreamInfo(entry, { isUnderrun: true, isResume: true });
      }
      setTimeToStartStreaming(entry, opts.timeToStartStreaming ?? 0.25);
      emitBufferingStatus(entry, null);
      setPlaybackState(entry, "playing");
      startPositionTimer(entry);
      updatePlaceholderUi(entry);
    },
    injectError: (opts) => {
      injectErrorInternal(entry, opts);
    },
    injectStreamInfo: (info) => {
      emitStreamInfo(entry, info);
      updatePlaceholderUi(entry);
    },
    injectBitrateChange: (opts) => {
      const segStartTime = opts.segStartTime ?? entry.position;
      const segSequence =
        opts.segSequence ?? (entry.downloadedSegment ? entry.downloadedSegment.segSequence + 1 : 1);
      const segUrl = opts.segUrl ?? entry.activeContent.rawUrl;
      const segDurationMs = opts.segDurationMs ?? 4000;
      const segSize = opts.segSize ?? Math.round((opts.bitrateBps / 8) * (segDurationMs / 1000));
      const segType = opts.segType ?? 2;
      const segTypeStr: StreamingSegmentTypeValue = opts.segTypeStr ?? "video";

      emitDownloadedSegment(entry, {
        bitrateBps: opts.bitrateBps,
        bitrateBPS: opts.bitrateBps,
        downloadDuration: opts.downloadDurationMs ?? 120,
        hdrMode: opts.hdrMode ?? 1,
        height: opts.height ?? 0,
        path: opts.path ?? "",
        segDuration: segDurationMs,
        segSequence,
        segSize,
        segStartTime,
        segStart: segStartTime,
        segStreamBandwidth: Math.floor(opts.bitrateBps / 1000),
        segType,
        segUrl,
        status: opts.status ?? 0,
        width: opts.width ?? 0,
      });

      emitStreamingSegment(entry, {
        hdrMode: opts.hdrMode ?? 1,
        hdrModeStr: opts.hdrModeStr ?? "none",
        height: opts.height ?? 0,
        path: opts.path ?? "",
        segBitrateBps: opts.bitrateBps,
        segSequence,
        segStartTime,
        segStart: segStartTime,
        segType,
        segTypeStr,
        segUrl,
        width: opts.width ?? 0,
      });

      emitStreamInfo(entry, {
        streamBitrate: opts.bitrateBps,
        measuredBitrate: opts.measuredBitrate ?? Math.max(opts.bitrateBps * 2, entry.streamInfo?.measuredBitrate ?? 0),
        streamUrl: entry.activeContent.rawUrl,
      });
      updatePlaceholderUi(entry);
    },
    injectDownloadedSegment: (segment) => {
      emitDownloadedSegment(entry, segment);
    },
    injectStreamingSegment: (segment) => {
      emitStreamingSegment(entry, segment);
    },
    setAvailableAudioTracks: (tracks, currentTrackId) => {
      setAvailableAudioTracksInternal(entry, tracks, currentTrackId);
    },
    selectAudioTrack: (trackId) => {
      selectAudioTrackInternal(entry, trackId);
    },
    setAvailableSubtitleTracks: (tracks, currentTrackId) => {
      setAvailableSubtitleTracksInternal(entry, tracks, currentTrackId);
    },
    selectSubtitleTrack: (trackName) => {
      selectSubtitleTrackInternal(entry, trackName);
    },
    setCaptionMode: (mode) => {
      entry.captionMode = mode;
      entry.lastCaptionModeProp = mode;
      dispatchFieldChange(entry.node.ref, "captionMode", mode);
      entry.adapterSession?.setCaptionMode?.(isCaptionsEffectiveOn(entry));
      updatePlaceholderUi(entry);
    },
    setGlobalCaptionMode: (mode) => {
      entry.globalCaptionMode = mode;
      entry.lastGlobalCaptionModeProp = mode;
      dispatchFieldChange(entry.node.ref, "globalCaptionMode", mode);
      entry.adapterSession?.setCaptionMode?.(isCaptionsEffectiveOn(entry));
      updatePlaceholderUi(entry);
    },
    injectTimedMetaData: (cue, opts) => emitTimedMetaDataInternal(entry, cue, opts),
    advancePosition: (deltaSeconds, opts) => {
      advancePositionInternal(entry, deltaSeconds, opts?.applyPlaybackSpeed === true);
    },
    setPosition: (positionSeconds) => {
      setPosition(entry, positionSeconds, true);
      updatePlaceholderUi(entry);
    },
    setDuration: (durationSeconds) => {
      setDuration(entry, durationSeconds);
      updatePlaceholderUi(entry);
    },
    setPlaybackSpeed: (speed) => {
      setPlaybackSpeedInternal(entry, speed);
      updatePlaceholderUi(entry);
    },
    finishCurrentClip: () => {
      handleClipBoundaryReached(entry);
    },
    injectDecoderStats: (stats) => {
      const next: VideoDecoderStats = {
        frameDropCount: stats.frameDropCount ?? entry.decoderStats?.frameDropCount ?? 0,
        renderCount: stats.renderCount ?? entry.decoderStats?.renderCount ?? 0,
        repeatCount: stats.repeatCount ?? entry.decoderStats?.repeatCount ?? 0,
        streamErrorCount: stats.streamErrorCount ?? entry.decoderStats?.streamErrorCount ?? 0,
      };
      entry.decoderStats = next;
      dispatchFieldChange(entry.node.ref, "decoderStats", next);
    },
  });

  const getTestHandle = (target?: string | object | HostNode): VideoTestHandle | null => {
    if (target === undefined) {
      const first = instances.values().next().value;
      return first ? buildTestHandle(first) : null;
    }
    if (typeof target === "string") {
      for (const entry of instances.values()) {
        if (entry.node.props.id === target) {
          return buildTestHandle(entry);
        }
      }
      return null;
    }
    if (typeof target === "object" && target !== null) {
      const maybeRef = "ref" in target ? (target as HostNode).ref : target;
      const entry = instances.get(maybeRef);
      return entry ? buildTestHandle(entry) : null;
    }
    return null;
  };

  const removeVideoNode = (node: HostNode) => {
    const entry = instances.get(node.ref);
    if (!entry) {
      return;
    }
    stopTimer(entry);
    destroyAdapter(entry);
    entry.videoEl.pause?.();
    entry.videoEl.removeAttribute("src");
    instances.delete(node.ref);
  };

  const dispose = () => {
    for (const entry of instances.values()) {
      stopTimer(entry);
      destroyAdapter(entry);
      entry.videoEl.pause?.();
      entry.videoEl.removeAttribute("src");
    }
    instances.clear();
  };

  return {
    syncVideoNode,
    notifyPropWritten,
    handleKeyEvent,
    removeVideoNode,
    setStageSize: (width: number, height: number) => {
      if (Number.isFinite(width) && width > 0) {
        stageWidth = width;
      }
      if (Number.isFinite(height) && height > 0) {
        stageHeight = height;
      }
    },
    getTestHandle,
    listVideoNodes: () => Array.from(instances.values(), (entry) => entry.node),
    dispose,
  };
}

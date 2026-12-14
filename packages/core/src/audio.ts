import { resolveAssetUrl } from "./assets.js";
import type { HostPropValue } from "./nodes.js";
import {
  STANDARD_VIDEO_ERROR_MESSAGES,
  type InjectTimedMetaDataOptions,
  type VideoBufferingStatus,
  type VideoPlaybackState,
  type VideoTimedMetaData,
} from "./video.js";
import type { VideoStreamInfo, VideoStreamingSegment } from "./videoAdapters.js";

export interface AudioContentChildLike {
  tag: string;
  props: Record<string, unknown>;
  children?: AudioContentChildLike[];
}

export interface AudioLikeNode {
  ref: object;
  props: Record<string, unknown>;
  runtimeFields?: Record<string, unknown>;
  children: AudioContentChildLike[];
}

export type AudioFieldDispatcher = (nodeRef: object, fieldName: string, value: unknown) => boolean;

export type AudioPlaybackState = VideoPlaybackState;

export interface AudioTestSnapshot {
  id: string;
  state: AudioPlaybackState;
  position: number;
  duration: number;
  clipStart: number;
  clipEnd: number;
  contentIndex: number;
  nextContentIndex: number;
  playlistLength: number;
  errorCode: number;
  errorMsg: string;
  audioFormat: string;
  bufferingStatus: VideoBufferingStatus | null;
  streamInfo: VideoStreamInfo | null;
  streamingSegment: VideoStreamingSegment | null;
  timedMetaData: VideoTimedMetaData | null;
  timeToStartStreaming: number;
  streamUrl: string;
}

export interface AudioTestHandle {
  readonly node: AudioLikeNode;
  getSnapshot: () => AudioTestSnapshot;
  injectBufferingStall: (options?: {
    percentage?: number;
    isUnderrun?: boolean;
    prebufferDone?: boolean;
    actualStart?: number;
  }) => void;
  resolveBufferingStall: (options?: { timeToStartStreaming?: number }) => void;
  injectError: (options: { errorCode: number; errorMsg?: string; finishAfterError?: boolean }) => void;
  injectStreamInfo: (info: Partial<VideoStreamInfo>) => void;
  injectStreamingSegment: (segment: Partial<VideoStreamingSegment>) => void;
  injectTimedMetaData: (
    cue: Record<string, unknown>,
    options?: InjectTimedMetaDataOptions
  ) => boolean;
  advancePosition: (deltaSeconds: number) => void;
  setPosition: (positionSeconds: number) => void;
  setDuration: (durationSeconds: number) => void;
  finishCurrentTrack: () => void;
}

export interface AudioController {
  syncAudioNode: (node: AudioLikeNode) => void;
  notifyPropWritten: (node: AudioLikeNode, propName: string, value: HostPropValue) => void;
  removeAudioNode: (node: AudioLikeNode) => void;
  getTestHandle: (target?: string | object | AudioLikeNode) => AudioTestHandle | null;
  dispose: () => void;
}

interface ResolvedAudioContent {
  url: string;
  rawUrl: string;
  streamFormat: string;
  length: number;
  clipStart: number;
  clipEnd: number;
  ignoreStreamErrors: boolean;
}

interface ActiveAudio {
  node: AudioLikeNode;
  element: HTMLAudioElement | null;
  state: AudioPlaybackState;
  position: number;
  duration: number;
  clipStart: number;
  clipEnd: number;
  contentIndex: number;
  nextContentIndex: number;
  playlistLength: number;
  errorCode: number;
  errorMsg: string;
  audioFormat: string;
  bufferingStatus: VideoBufferingStatus | null;
  streamInfo: VideoStreamInfo | null;
  streamingSegment: VideoStreamingSegment | null;
  timedMetaData: VideoTimedMetaData | null;
  timeToStartStreaming: number;
  lastControl: string;
  pendingControl: string | null;
  lastSeek: number | undefined;
  pendingSeek: number | undefined;
  lastNextContentIndexProp: number;
  lastUrl: string;
  activeContent: ResolvedAudioContent;
  timerId: ReturnType<typeof setInterval> | null;
  wasUnderrunBuffering: boolean;
}

const DEFAULT_AUDIO_DURATION_SEC = 180;

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function inferAudioFormat(rawUrl: string, explicitFormat?: unknown): string {
  if (typeof explicitFormat === "string" && explicitFormat.trim()) {
    return explicitFormat.trim().toLowerCase();
  }
  const clean = rawUrl.split(/[?#]/)[0]?.toLowerCase() ?? "";
  if (clean.endsWith(".mp3")) return "mp3";
  if (clean.endsWith(".aac") || clean.endsWith(".m4a")) return "aac";
  if (clean.endsWith(".flac")) return "flac";
  if (clean.endsWith(".ogg")) return "vorbis";
  if (clean.endsWith(".wav")) return "pcm";
  if (clean.endsWith(".m3u8")) return "aac";
  return "";
}

function resolveSingleAudioContent(
  props: Record<string, unknown> | null,
  pkgBaseUrl: string
): ResolvedAudioContent {
  if (!props) {
    return {
      url: "",
      rawUrl: "",
      streamFormat: "",
      length: 0,
      clipStart: 0,
      clipEnd: 0,
      ignoreStreamErrors: false,
    };
  }
  const rawUrl = typeof props.url === "string" ? props.url : "";
  const url = rawUrl ? resolveAssetUrl(rawUrl, pkgBaseUrl) : "";
  const streamFormat = inferAudioFormat(rawUrl, props.streamFormat);
  const length = asFiniteNumber(props.length, 0);
  const playStart = Math.max(0, asFiniteNumber(props.playStart, 0));
  const playDuration = Math.max(0, asFiniteNumber(props.playDuration, 0));
  const rawClipStart = Math.max(0, asFiniteNumber(props.clipStart, 0));
  const rawClipEnd = Math.max(0, asFiniteNumber(props.clipEnd, 0));
  const clipStart = rawClipStart > 0 ? rawClipStart : playStart;
  const clipEnd =
    rawClipEnd > clipStart ? rawClipEnd : playDuration > 0 ? clipStart + playDuration : 0;

  return {
    url,
    rawUrl,
    streamFormat,
    length: length > 0 ? length : playDuration > 0 && clipStart === 0 ? playDuration : 0,
    clipStart,
    clipEnd,
    ignoreStreamErrors: props.ignoreStreamErrors === true,
  };
}

function resolveAudioPlaylist(node: AudioLikeNode, pkgBaseUrl: string): ResolvedAudioContent[] {
  const isPlaylist = node.props.contentIsPlaylist === true;
  const contentProp = node.props.content as
    | { props?: Record<string, unknown>; children?: Array<{ tag: string; props: Record<string, unknown> }> }
    | undefined;
  const contentRoot =
    contentProp && typeof contentProp === "object" && contentProp.props
      ? contentProp
      : node.children.find((c) => c.tag === "contentNode");

  if (!isPlaylist) {
    return [resolveSingleAudioContent(contentRoot?.props ?? null, pkgBaseUrl)];
  }

  if (contentRoot && Array.isArray(contentRoot.children)) {
    const childItems = contentRoot.children.filter((c) => c.tag === "contentNode");
    if (childItems.length > 0) {
      return childItems.map((c) => resolveSingleAudioContent(c.props, pkgBaseUrl));
    }
    const single = resolveSingleAudioContent(contentRoot.props ?? null, pkgBaseUrl);
    return single.rawUrl ? [single] : [];
  }

  const direct = node.children.filter((c) => c.tag === "contentNode");
  return direct.map((c) => resolveSingleAudioContent(c.props, pkgBaseUrl));
}

function filterAudioTimedMetaData(
  cue: Record<string, unknown>,
  selectionKeys: unknown,
  bypass: boolean
): Record<string, unknown> | null {
  if (bypass) return { ...cue };
  const keys = Array.isArray(selectionKeys)
    ? selectionKeys.filter((k): k is string => typeof k === "string" && k.length > 0)
    : [];
  if (keys.length === 0) return null;
  if (keys.includes("*")) return { ...cue };
  const allowed = new Set(keys);
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [k, v] of Object.entries(cue)) {
    if (allowed.has(k)) {
      out[k] = v;
      count++;
    }
  }
  return count > 0 ? out : null;
}

export function createAudioController(
  pkgBaseUrl: string,
  dispatchFieldChange: AudioFieldDispatcher
): AudioController {
  const instances = new Map<object, ActiveAudio>();

  const stopTimer = (entry: ActiveAudio) => {
    if (entry.timerId !== null) {
      clearInterval(entry.timerId);
      entry.timerId = null;
    }
  };

  const setState = (entry: ActiveAudio, next: AudioPlaybackState, force = false) => {
    if (entry.state !== next || force) {
      entry.state = next;
      dispatchFieldChange(entry.node.ref, "state", next);
    }
  };

  const setDuration = (entry: ActiveAudio, next: number) => {
    if (!Number.isFinite(next) || next < 0) return;
    if (entry.duration !== next) {
      entry.duration = next;
      dispatchFieldChange(entry.node.ref, "duration", next);
    }
  };

  const getEffectiveEnd = (entry: ActiveAudio): number => {
    if (entry.clipEnd > entry.clipStart) {
      return entry.duration > 0 ? Math.min(entry.duration, entry.clipEnd) : entry.clipEnd;
    }
    return entry.duration;
  };

  const setPosition = (entry: ActiveAudio, next: number, force = false) => {
    const safe = Number.isFinite(next) && next >= 0 ? next : 0;
    const clamped = entry.duration > 0 ? Math.min(entry.duration, safe) : safe;
    if (entry.position !== clamped || force) {
      entry.position = clamped;
      dispatchFieldChange(entry.node.ref, "position", clamped);
    }
  };

  const emitBufferingStatus = (entry: ActiveAudio, status: VideoBufferingStatus | null) => {
    entry.bufferingStatus = status;
    dispatchFieldChange(entry.node.ref, "bufferingStatus", status);
  };

  const emitStreamInfo = (entry: ActiveAudio, partial: Partial<VideoStreamInfo>) => {
    const prev = entry.streamInfo;
    const next: VideoStreamInfo = {
      isResume: partial.isResume ?? prev?.isResume ?? false,
      isUnderrun: partial.isUnderrun ?? prev?.isUnderrun ?? false,
      measuredBitrate: partial.measuredBitrate ?? prev?.measuredBitrate ?? 12_000_000,
      streamBitrate: partial.streamBitrate ?? prev?.streamBitrate ?? 128_000,
      streamUrl: partial.streamUrl ?? prev?.streamUrl ?? entry.activeContent.rawUrl,
    };
    entry.streamInfo = next;
    dispatchFieldChange(entry.node.ref, "streamInfo", next);
  };

  const emitStreamingSegment = (entry: ActiveAudio, partial: Partial<VideoStreamingSegment>) => {
    const segStartTime = asFiniteNumber(partial.segStartTime ?? partial.segStart, entry.position);
    const seg: VideoStreamingSegment = {
      hdrMode: asFiniteNumber(partial.hdrMode, 0),
      hdrModeStr: partial.hdrModeStr ?? "unknown",
      height: 0,
      latency: asFiniteNumber(partial.latency, 2147483647),
      path: typeof partial.path === "string" ? partial.path : "",
      segBitrateBps: asFiniteNumber(partial.segBitrateBps, 128_000),
      segSequence: asFiniteNumber(partial.segSequence, 0),
      segStartTime,
      segStart: segStartTime,
      segType: 1,
      segTypeStr: "audio",
      segUrl: partial.segUrl ?? entry.activeContent.rawUrl,
      width: 0,
    };
    entry.streamingSegment = seg;
    dispatchFieldChange(entry.node.ref, "streamingSegment", seg);
  };

  const setTimeToStartStreaming = (entry: ActiveAudio, seconds: number) => {
    if (entry.timeToStartStreaming !== seconds) {
      entry.timeToStartStreaming = seconds;
      dispatchFieldChange(entry.node.ref, "timeToStartStreaming", seconds);
    }
  };

  const injectErrorInternal = (
    entry: ActiveAudio,
    opts: { errorCode: number; errorMsg?: string; finishAfterError?: boolean }
  ) => {
    stopTimer(entry);
    const errorMsg =
      opts.errorMsg ??
      STANDARD_VIDEO_ERROR_MESSAGES[opts.errorCode] ??
      "An unexpected problem (but not server timeout or HTTP error) has been detected.";
    // Hardware-verified on Roku OS 16.0.4: errorMsg -> errorCode -> bufferingStatus(null) -> state("error").
    entry.errorMsg = errorMsg;
    entry.errorCode = opts.errorCode;
    dispatchFieldChange(entry.node.ref, "errorMsg", errorMsg);
    dispatchFieldChange(entry.node.ref, "errorCode", opts.errorCode);
    if (entry.bufferingStatus !== null) {
      emitBufferingStatus(entry, null);
    }
    setState(entry, "error", true);

    if (entry.node.props.contentIsPlaylist === true && entry.activeContent.ignoreStreamErrors) {
      if (advancePlaylist(entry, false)) {
        return;
      }
    }
    if (opts.finishAfterError) {
      setState(entry, "finished");
    }
  };

  const applyActiveItem = (entry: ActiveAudio, content: ResolvedAudioContent) => {
    entry.activeContent = content;
    entry.clipStart = content.clipStart;
    entry.clipEnd = content.clipEnd;
    if (entry.element) {
      if (content.url && entry.lastUrl !== content.url) {
        entry.lastUrl = content.url;
        entry.element.src = content.url;
      } else if (!content.url) {
        entry.lastUrl = "";
        entry.element.removeAttribute("src");
      }
    } else {
      entry.lastUrl = content.url;
    }

    const minDur = content.clipEnd > 0 ? content.clipEnd : 0;
    const fallbackDur =
      content.length > 0
        ? Math.max(content.length, minDur)
        : content.url
          ? Math.max(DEFAULT_AUDIO_DURATION_SEC, minDur)
          : 0;
    setDuration(entry, fallbackDur);
  };

  const startTimer = (entry: ActiveAudio) => {
    stopTimer(entry);
    const intervalSec =
      typeof entry.node.props.notificationInterval === "number"
        ? entry.node.props.notificationInterval
        : 0.5;
    if (intervalSec <= 0) return;
    const intervalMs = Math.max(100, Math.round(intervalSec * 1000));
    entry.timerId = setInterval(() => {
      if (entry.state !== "playing") {
        stopTimer(entry);
        return;
      }
      advancePositionInternal(entry, intervalMs / 1000);
    }, intervalMs);
  };

  const beginPlayback = (entry: ActiveAudio, targetIndex: number) => {
    const playlist = resolveAudioPlaylist(entry.node, pkgBaseUrl);
    entry.playlistLength = playlist.length;
    const isPlaylist = entry.node.props.contentIsPlaylist === true;
    if (isPlaylist && playlist.length === 0) {
      injectErrorInternal(entry, { errorCode: -4 });
      return;
    }

    const idx = isPlaylist ? Math.max(0, Math.min(playlist.length - 1, targetIndex)) : 0;
    const content = playlist[idx] ?? resolveSingleAudioContent(null, pkgBaseUrl);
    applyActiveItem(entry, content);

    if (!content.url) {
      injectErrorInternal(entry, { errorCode: -3 });
      return;
    }

    if (entry.errorCode !== 0) {
      entry.errorCode = 0;
      dispatchFieldChange(entry.node.ref, "errorCode", 0);
    }
    if (entry.errorMsg !== "") {
      entry.errorMsg = "";
      dispatchFieldChange(entry.node.ref, "errorMsg", "");
    }
    if (entry.contentIndex !== idx) {
      entry.contentIndex = idx;
      dispatchFieldChange(entry.node.ref, "contentIndex", idx);
    }

    setTimeToStartStreaming(entry, 0);
    setState(entry, "buffering");
    emitBufferingStatus(entry, {
      actualStart: content.clipStart,
      isUnderrun: false,
      percentage: 0,
      prebufferDone: false,
    });
    emitStreamInfo(entry, {
      isResume: false,
      isUnderrun: false,
      streamUrl: content.rawUrl,
    });
    if (content.streamFormat && entry.audioFormat !== content.streamFormat) {
      entry.audioFormat = content.streamFormat;
      dispatchFieldChange(entry.node.ref, "audioFormat", content.streamFormat);
    }
    emitBufferingStatus(entry, {
      actualStart: content.clipStart,
      isUnderrun: false,
      percentage: 100,
      prebufferDone: true,
    });
    setTimeToStartStreaming(entry, 0.05);
    emitBufferingStatus(entry, null);

    if (entry.element) {
      try {
        entry.element.currentTime = content.clipStart;
      } catch {
        // Ignore unready seek.
      }
      const promise = entry.element.play?.();
      if (promise && typeof promise.catch === "function") {
        promise.catch(() => {
          setState(entry, "playing");
        });
      }
    }

    setState(entry, "playing");
    setPosition(entry, content.clipStart, true);
    startTimer(entry);
  };

  const advancePlaylist = (entry: ActiveAudio, isSkip: boolean): boolean => {
    const isPlaylist = entry.node.props.contentIsPlaylist === true;
    const playlist = resolveAudioPlaylist(entry.node, pkgBaseUrl);
    entry.playlistLength = playlist.length;

    if (!isPlaylist || playlist.length === 0) {
      if (isSkip) return false;
      if (entry.node.props.loop === true) {
        setPosition(entry, entry.clipStart, true);
        return true;
      }
      stopTimer(entry);
      setTimeToStartStreaming(entry, 0);
      setState(entry, "finished");
      return false;
    }

    let nextIdx: number;
    if (entry.nextContentIndex >= 0) {
      nextIdx = entry.nextContentIndex;
      entry.nextContentIndex = -1;
      entry.node.props.nextContentIndex = -1;
      entry.lastNextContentIndexProp = -1;
      dispatchFieldChange(entry.node.ref, "nextContentIndex", -1);
    } else {
      nextIdx = (entry.contentIndex >= 0 ? entry.contentIndex : 0) + 1;
    }

    if (nextIdx >= playlist.length) {
      if (entry.node.props.loop === true) {
        nextIdx = 0;
      } else {
        stopTimer(entry);
        setTimeToStartStreaming(entry, 0);
        setState(entry, "finished");
        return false;
      }
    }

    beginPlayback(entry, nextIdx);
    return true;
  };

  const advancePositionInternal = (entry: ActiveAudio, deltaSeconds: number) => {
    if (!Number.isFinite(deltaSeconds)) return;
    const nextPos = entry.position + deltaSeconds;
    const effectiveEnd = getEffectiveEnd(entry);
    if (effectiveEnd > 0 && nextPos >= effectiveEnd) {
      setPosition(entry, effectiveEnd);
      advancePlaylist(entry, false);
      return;
    }
    setPosition(entry, Math.max(entry.clipStart, nextPos));
  };

  const ensureAudioElement = (node: AudioLikeNode): ActiveAudio => {
    let entry = instances.get(node.ref);
    if (entry) {
      return entry;
    }

    let element: HTMLAudioElement | null = null;
    if (typeof Audio !== "undefined") {
      try {
        element = new Audio();
      } catch {
        element = null;
      }
    }

    entry = {
      node,
      element,
      state: "none",
      position: 0,
      duration: 0,
      clipStart: 0,
      clipEnd: 0,
      contentIndex: -1,
      nextContentIndex: -1,
      playlistLength: 0,
      errorCode: 0,
      errorMsg: "",
      audioFormat: "",
      bufferingStatus: null,
      streamInfo: null,
      streamingSegment: null,
      timedMetaData: null,
      timeToStartStreaming: 0,
      lastControl: "",
      pendingControl: null,
      lastSeek: undefined,
      pendingSeek: undefined,
      lastNextContentIndexProp: -1,
      lastUrl: "",
      activeContent: resolveSingleAudioContent(null, pkgBaseUrl),
      timerId: null,
      wasUnderrunBuffering: false,
    };

    const currentEntry = entry;
    if (element) {
      element.addEventListener("playing", () => {
        if (currentEntry.bufferingStatus !== null) {
          emitBufferingStatus(currentEntry, null);
        }
        setState(currentEntry, "playing");
      });
      element.addEventListener("pause", () => {
        if (element && element.currentTime > 0 && !element.ended && currentEntry.state === "playing") {
          setState(currentEntry, "paused");
        }
      });
      element.addEventListener("ended", () => {
        advancePlaylist(currentEntry, false);
      });
      element.addEventListener("error", () => {
        // Only surface error if active playback failed in browser.
        if (currentEntry.state === "buffering" || currentEntry.state === "playing") {
          injectErrorInternal(currentEntry, { errorCode: -1 });
        }
      });
    }

    const rf = (node.runtimeFields ??= {});
    rf.state = "none";
    rf.position = 0;
    rf.duration = 0;
    rf.bufferingStatus = null;
    rf.errorCode = 0;
    rf.errorMsg = "";
    rf.audioFormat = "";
    rf.streamInfo = null;
    rf.streamingSegment = null;
    rf.timedMetaData = null;
    rf.contentIndex = -1;
    rf.nextContentIndex = -1;
    rf.timeToStartStreaming = 0;

    instances.set(node.ref, entry);
    return entry;
  };

  const executeControl = (entry: ActiveAudio, rawControl: string) => {
    const control = rawControl.toLowerCase();
    switch (control) {
      case "none": {
        stopTimer(entry);
        if (entry.bufferingStatus !== null) emitBufferingStatus(entry, null);
        setState(entry, "none");
        break;
      }
      case "prebuffer": {
        const playlist = resolveAudioPlaylist(entry.node, pkgBaseUrl);
        const startIdx =
          entry.node.props.contentIsPlaylist === true && entry.nextContentIndex >= 0
            ? entry.nextContentIndex
            : 0;
        const content = playlist[startIdx] ?? resolveSingleAudioContent(null, pkgBaseUrl);
        applyActiveItem(entry, content);
        if (!content.url) {
          injectErrorInternal(entry, { errorCode: -3 });
          break;
        }
        setState(entry, "buffering");
        emitBufferingStatus(entry, {
          actualStart: content.clipStart,
          isUnderrun: false,
          percentage: 100,
          prebufferDone: true,
        });
        emitStreamInfo(entry, { streamUrl: content.rawUrl });
        break;
      }
      case "play":
      case "replay": {
        let idx = 0;
        if (entry.node.props.contentIsPlaylist === true && entry.nextContentIndex >= 0) {
          idx = entry.nextContentIndex;
          entry.nextContentIndex = -1;
          entry.node.props.nextContentIndex = -1;
          entry.lastNextContentIndexProp = -1;
          dispatchFieldChange(entry.node.ref, "nextContentIndex", -1);
        }
        beginPlayback(entry, idx);
        break;
      }
      case "skipcontent": {
        advancePlaylist(entry, true);
        break;
      }
      case "pause": {
        stopTimer(entry);
        entry.element?.pause?.();
        setState(entry, "paused");
        break;
      }
      case "resume": {
        if (!entry.activeContent.url) {
          injectErrorInternal(entry, { errorCode: -3 });
          break;
        }
        const promise = entry.element?.play?.();
        if (promise && typeof promise.catch === "function") {
          promise.catch(() => {});
        }
        setState(entry, "playing");
        startTimer(entry);
        break;
      }
      case "stop": {
        stopTimer(entry);
        if (entry.bufferingStatus !== null) emitBufferingStatus(entry, null);
        if (entry.element) {
          entry.element.pause?.();
          try {
            entry.element.currentTime = 0;
          } catch {
            // Ignore reset errors.
          }
        }
        setTimeToStartStreaming(entry, 0);
        setPosition(entry, 0);
        setState(entry, "stopped");
        break;
      }
      default:
        break;
    }
  };

  const syncAudioNode = (node: AudioLikeNode) => {
    const entry = ensureAudioElement(node);
    const playlist = resolveAudioPlaylist(node, pkgBaseUrl);
    entry.playlistLength = playlist.length;
    const activeIdx =
      node.props.contentIsPlaylist === true && entry.contentIndex >= 0
        ? Math.min(entry.contentIndex, Math.max(0, playlist.length - 1))
        : 0;
    const content = playlist[activeIdx] ?? resolveSingleAudioContent(null, pkgBaseUrl);

    if (entry.element) {
      entry.element.loop = node.props.loop === true && node.props.contentIsPlaylist !== true;
      entry.element.muted = node.props.mute === true;
    }
    applyActiveItem(entry, content);

    if (
      typeof node.props.nextContentIndex === "number" &&
      Number.isInteger(node.props.nextContentIndex) &&
      node.props.nextContentIndex !== entry.lastNextContentIndexProp
    ) {
      entry.lastNextContentIndexProp = node.props.nextContentIndex;
      entry.nextContentIndex = node.props.nextContentIndex;
    }

    const pendingSeek = entry.pendingSeek;
    entry.pendingSeek = undefined;
    const seekTarget =
      pendingSeek !== undefined
        ? pendingSeek
        : typeof node.props.seek === "number" &&
            Number.isFinite(node.props.seek) &&
            node.props.seek !== entry.lastSeek
          ? node.props.seek
          : undefined;
    if (seekTarget !== undefined) {
      entry.lastSeek = seekTarget;
      const effectiveEnd = getEffectiveEnd(entry);
      const upper = effectiveEnd > 0 ? effectiveEnd : entry.duration > 0 ? entry.duration : seekTarget;
      const clamped = Math.max(entry.clipStart, Math.min(upper, Math.max(0, seekTarget)));
      if (entry.element) {
        try {
          entry.element.currentTime = clamped;
        } catch {
          // Ignore unready seek.
        }
      }
      setPosition(entry, clamped, true);
    }

    const pendingControl = entry.pendingControl;
    entry.pendingControl = null;
    const propControl = typeof node.props.control === "string" ? node.props.control : "";
    if (pendingControl !== null) {
      entry.lastControl = pendingControl;
      if (pendingControl) executeControl(entry, pendingControl);
    } else if (propControl && propControl !== entry.lastControl) {
      entry.lastControl = propControl;
      executeControl(entry, propControl);
    }
  };

  const notifyPropWritten = (node: AudioLikeNode, propName: string, value: HostPropValue) => {
    const entry = ensureAudioElement(node);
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

  const buildTestHandle = (entry: ActiveAudio): AudioTestHandle => ({
    node: entry.node,
    getSnapshot: () => ({
      id: typeof entry.node.props.id === "string" ? entry.node.props.id : "",
      state: entry.state,
      position: entry.position,
      duration: entry.duration,
      clipStart: entry.clipStart,
      clipEnd: entry.clipEnd,
      contentIndex: entry.contentIndex,
      nextContentIndex: entry.nextContentIndex,
      playlistLength: entry.playlistLength,
      errorCode: entry.errorCode,
      errorMsg: entry.errorMsg,
      audioFormat: entry.audioFormat,
      bufferingStatus: entry.bufferingStatus ? { ...entry.bufferingStatus } : null,
      streamInfo: entry.streamInfo ? { ...entry.streamInfo } : null,
      streamingSegment: entry.streamingSegment ? { ...entry.streamingSegment } : null,
      timedMetaData: entry.timedMetaData ? { ...entry.timedMetaData } : null,
      timeToStartStreaming: entry.timeToStartStreaming,
      streamUrl: entry.activeContent.rawUrl,
    }),
    injectBufferingStall: (opts = {}) => {
      stopTimer(entry);
      const isUnderrun = opts.isUnderrun ?? true;
      entry.wasUnderrunBuffering = isUnderrun;
      setTimeToStartStreaming(entry, 0);
      setState(entry, "buffering");
      emitBufferingStatus(entry, {
        actualStart: opts.actualStart ?? entry.position,
        isUnderrun,
        percentage: Math.max(0, Math.min(100, Math.round(opts.percentage ?? 0))),
        prebufferDone: opts.prebufferDone ?? false,
      });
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
      setState(entry, "playing");
      startTimer(entry);
    },
    injectError: (opts) => injectErrorInternal(entry, opts),
    injectStreamInfo: (info) => emitStreamInfo(entry, info),
    injectStreamingSegment: (seg) => emitStreamingSegment(entry, seg),
    injectTimedMetaData: (cue, opts) => {
      const filtered = filterAudioTimedMetaData(
        cue,
        entry.node.props.timedMetaDataSelectionKeys,
        opts?.bypassSelectionKeys === true
      );
      if (!filtered) return false;
      const pos =
        typeof opts?.position === "number" && Number.isFinite(opts.position)
          ? opts.position
          : entry.position;
      const payload: VideoTimedMetaData = { ...filtered, position: pos };
      entry.timedMetaData = payload;
      dispatchFieldChange(entry.node.ref, "timedMetaData", payload);
      return true;
    },
    advancePosition: (delta) => advancePositionInternal(entry, delta),
    setPosition: (pos) => setPosition(entry, pos, true),
    setDuration: (dur) => setDuration(entry, dur),
    finishCurrentTrack: () => {
      advancePlaylist(entry, false);
    },
  });

  const getTestHandle = (target?: string | object | AudioLikeNode): AudioTestHandle | null => {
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
      const ref = "ref" in target ? (target as AudioLikeNode).ref : target;
      const entry = instances.get(ref);
      return entry ? buildTestHandle(entry) : null;
    }
    return null;
  };

  const removeAudioNode = (node: AudioLikeNode) => {
    const entry = instances.get(node.ref);
    if (entry) {
      stopTimer(entry);
      if (entry.element) {
        entry.element.pause?.();
        entry.element.src = "";
      }
    }
    instances.delete(node.ref);
  };

  const dispose = () => {
    for (const entry of instances.values()) {
      stopTimer(entry);
      if (entry.element) {
        entry.element.pause?.();
        entry.element.src = "";
      }
    }
    instances.clear();
  };

  return {
    syncAudioNode,
    notifyPropWritten,
    removeAudioNode,
    getTestHandle,
    dispose,
  };
}

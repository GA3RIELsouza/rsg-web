export type StreamingSegmentHdrModeValue =
  | "invalid"
  | "unknown"
  | "none"
  | "hdr10"
  | "dolby_vision"
  | "hlg10"
  | "sl-hdr2";

export type StreamingSegmentTypeValue = "audio" | "video" | "captions" | "mux";

export interface VideoAudioTrack {
  Format: string;
  HasAccessibilityDescription: boolean;
  HasAccessibilityEAI: boolean;
  Language: string;
  Name: string;
  Track: string;
}

export interface VideoSubtitleTrack {
  Description: string;
  HasAccessibilityCaption: boolean;
  HasAccessibilityDescription: boolean;
  HasAccessibilitySign: boolean;
  Language: string;
  TrackName: string;
}

export interface VideoStreamInfo {
  isResume: boolean;
  isUnderrun: boolean;
  measuredBitrate: number;
  streamBitrate: number;
  streamUrl: string;
}

export interface VideoStreamingSegment {
  hdrMode: number;
  hdrModeStr: StreamingSegmentHdrModeValue;
  height: number;
  latency: number;
  path: string;
  segBitrateBps: number;
  segSequence: number;
  segStartTime: number;
  /** Alias matching `@roku-sdk/components` `IStreamingSegmentInfo.segStart`. */
  segStart: number;
  segType: number;
  segTypeStr: StreamingSegmentTypeValue;
  segUrl: string;
  width: number;
}

export interface VideoDownloadedSegment {
  bitrateBps: number;
  /** Alias matching `@roku-sdk/components` `IDownloadedSegmentInfo.bitrateBPS`. */
  bitrateBPS: number;
  bufferLevel: number;
  bufferSize: number;
  downloadDuration: number;
  hdrMode: number;
  height: number;
  ipAddress: string;
  path: string;
  segDuration: number;
  segSequence: number;
  segSize: number;
  segStartTime: number;
  /** Alias matching `@roku-sdk/components` `IDownloadedSegmentInfo.segStart`. */
  segStart: number;
  segStreamBandwidth: number;
  segType: number;
  segUrl: string;
  status: number;
  width: number;
}

export interface VideoErrorInfo {
  category: string;
  clipid: number;
  /** Alias matching `@roku-sdk/components` `VideoErrorInfo.clipId`. */
  clipId: number;
  dbgmsg: string;
  drmerrcode: number;
  errcode: number;
  ignored: boolean;
  source: string;
}

export interface VideoAdapterErrorPayload {
  errorCode: number;
  errorMsg?: string;
  errorStr?: string;
  errorInfo?: Partial<VideoErrorInfo>;
}

export interface VideoAdapterCallbacks {
  onReady: (details?: { duration?: number }) => void;
  onStreamInfo: (info: Partial<VideoStreamInfo>) => void;
  onStreamingSegment: (segment: Partial<VideoStreamingSegment>) => void;
  onDownloadedSegment: (segment: Partial<VideoDownloadedSegment>) => void;
  onAudioTracks: (tracks: VideoAudioTrack[], currentTrackId?: string) => void;
  onSubtitleTracks: (tracks: VideoSubtitleTrack[], currentTrackId?: string) => void;
  onTimedMetaData: (cue: Record<string, unknown>, position?: number) => void;
  onError: (error: VideoAdapterErrorPayload) => void;
}

export interface VideoAdapterSession {
  readonly adapterName: string;
  selectAudioTrack?: (trackId: string) => void;
  selectSubtitleTrack?: (trackId: string) => void;
  setCaptionMode?: (enabled: boolean) => void;
  destroy: () => void;
}

export interface VideoStreamingAdapter {
  readonly name: string;
  canHandle: (streamFormat: string, url: string, videoEl: HTMLVideoElement) => boolean;
  attach: (
    videoEl: HTMLVideoElement,
    url: string,
    callbacks: VideoAdapterCallbacks
  ) => VideoAdapterSession | Promise<VideoAdapterSession>;
}

// ─── Minimal structural types for opt-in hls.js and dash.js ──────────────────

export interface HlsJsInstanceLike {
  on: (event: string, listener: (event: string, data: Record<string, unknown>) => void) => void;
  off?: (event: string, listener: (event: string, data: Record<string, unknown>) => void) => void;
  attachMedia: (media: HTMLMediaElement) => void;
  loadSource: (url: string) => void;
  destroy: () => void;
  audioTracks?: Array<Record<string, unknown>>;
  audioTrack?: number;
  subtitleTracks?: Array<Record<string, unknown>>;
  subtitleTrack?: number;
  subtitleDisplay?: boolean;
  levels?: Array<Record<string, unknown>>;
  currentLevel?: number;
  bandwidthEstimate?: number;
}

export interface HlsJsConstructorLike {
  new (config?: Record<string, unknown>): HlsJsInstanceLike;
  isSupported?: () => boolean;
  Events?: Record<string, string>;
}

export interface HlsJsAdapterOptions {
  /** Explicit `Hls` constructor imported by the consumer (`import Hls from "hls.js"`). */
  Hls?: HlsJsConstructorLike;
  /** Optional async loader when lazily importing `hls.js` on demand. */
  loadHls?: () => Promise<HlsJsConstructorLike | { default: HlsJsConstructorLike }>;
  /** Optional configuration forwarded to `new Hls(config)`. */
  config?: Record<string, unknown>;
  /**
   * When true, prefer `hls.js` even if `HTMLVideoElement.canPlayType("application/vnd.apple.mpegurl")`
   * returns non-empty (e.g. Safari). Default: `true`.
   */
  preferOverNative?: boolean;
}

export interface DashJsPlayerLike {
  initialize: (view?: HTMLElement, source?: string, autoPlay?: boolean) => void;
  on: (event: string, listener: (payload: Record<string, unknown>) => void) => void;
  off?: (event: string, listener: (payload: Record<string, unknown>) => void) => void;
  reset: () => void;
  destroy?: () => void;
  getTracksFor?: (type: string) => Array<Record<string, unknown>>;
  getCurrentTrackFor?: (type: string) => Record<string, unknown> | null;
  setCurrentTrack?: (track: Record<string, unknown>) => void;
  setTextTrack?: (index: number) => void;
  enableText?: (enabled: boolean) => void;
  getBitrateInfoListFor?: (type: string) => Array<Record<string, unknown>>;
  getQualityFor?: (type: string) => number;
  getAverageThroughput?: (type: string) => number;
  duration?: () => number;
  updateSettings?: (settings: Record<string, unknown>) => void;
}

export interface DashJsModuleLike {
  MediaPlayer: () => { create: () => DashJsPlayerLike };
  MediaPlayerEvents?: Record<string, string>;
}

export interface DashJsAdapterOptions {
  /** Explicit `dashjs` module imported by the consumer (`import * as dashjs from "dashjs"`). */
  dashjs?: DashJsModuleLike;
  /** Optional async loader when lazily importing `dashjs` on demand. */
  loadDashJs?: () => Promise<DashJsModuleLike | { default: DashJsModuleLike }>;
  /** Optional settings passed to `player.updateSettings(settings)`. */
  settings?: Record<string, unknown>;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function unwrapDefault<T>(mod: T | { default: T }): T {
  if (mod && typeof mod === "object" && "default" in mod && mod.default) {
    return mod.default;
  }
  return mod as T;
}

function mapHlsAudioTracks(rawTracks: Array<Record<string, unknown>>): VideoAudioTrack[] {
  return rawTracks.map((t, idx) => {
    const id = t.id !== undefined ? String(t.id) : String(idx + 1);
    const attrs = (t.attrs as Record<string, unknown> | undefined) ?? {};
    const characteristics = asString(attrs.CHARACTERISTICS ?? t.characteristics);
    return {
      Format: asString(t.audioCodec ?? t.codec, ""),
      HasAccessibilityDescription: characteristics.includes("describes-video"),
      HasAccessibilityEAI: characteristics.includes("enhanced-audio-intelligibility"),
      Language: asString(t.lang, "und"),
      Name: asString(t.name, `Audio ${idx + 1}`),
      Track: id,
    };
  });
}

function mapHlsSubtitleTracks(rawTracks: Array<Record<string, unknown>>): VideoSubtitleTrack[] {
  return rawTracks.map((t, idx) => {
    const id = t.id !== undefined ? String(t.id) : String(idx + 1);
    const attrs = (t.attrs as Record<string, unknown> | undefined) ?? {};
    const characteristics = asString(attrs.CHARACTERISTICS ?? t.characteristics);
    const rawType = asString(t.type).toLowerCase();
    const prefix = rawType.includes("closed") ? "eia608" : "webvtt";
    return {
      Description: asString(t.name, `Subtitle ${idx + 1}`),
      Language: asString(t.lang, "und"),
      TrackName: `${prefix}/${id}`,
      HasAccessibilityDescription: characteristics.includes("describes-music-and-sound"),
      HasAccessibilityCaption: characteristics.includes("transcribes-spoken-dialog"),
      HasAccessibilitySign: characteristics.includes("sign"),
    };
  });
}

async function resolveHlsConstructor(
  options: HlsJsAdapterOptions
): Promise<HlsJsConstructorLike | null> {
  if (options.Hls) {
    return options.Hls;
  }
  if (options.loadHls) {
    const loaded = await options.loadHls();
    return unwrapDefault(loaded);
  }
  const globalHls = (globalThis as { Hls?: HlsJsConstructorLike }).Hls;
  if (globalHls) {
    return globalHls;
  }
  try {
    const modName = "hls.js";
    const loaded = (await import(/* @vite-ignore */ modName)) as
      | HlsJsConstructorLike
      | { default: HlsJsConstructorLike };
    return unwrapDefault(loaded);
  } catch {
    return null;
  }
}

async function resolveDashJsModule(options: DashJsAdapterOptions): Promise<DashJsModuleLike | null> {
  if (options.dashjs) {
    return options.dashjs;
  }
  if (options.loadDashJs) {
    const loaded = await options.loadDashJs();
    return unwrapDefault(loaded);
  }
  const globalDash = (globalThis as { dashjs?: DashJsModuleLike }).dashjs;
  if (globalDash) {
    return globalDash;
  }
  try {
    const modName = "dashjs";
    const loaded = (await import(/* @vite-ignore */ modName)) as
      | DashJsModuleLike
      | { default: DashJsModuleLike };
    return unwrapDefault(loaded);
  } catch {
    return null;
  }
}

/**
 * Opt-in non-DRM HLS playback adapter powered by `hls.js`.
 *
 * Consumer apps can pass `Hls` directly (`createHlsJsAdapter({ Hls })`), provide a lazy
 * `loadHls: () => import("hls.js")` loader, or rely on `globalThis.Hls` / optional dynamic import.
 */
export function createHlsJsAdapter(options: HlsJsAdapterOptions = {}): VideoStreamingAdapter {
  const preferOverNative = options.preferOverNative !== false;

  return {
    name: "hls.js",
    canHandle(streamFormat, url, videoEl) {
      const cleanUrl = url.split(/[?#]/)[0]?.toLowerCase() ?? "";
      const isHls = streamFormat === "hls" || cleanUrl.endsWith(".m3u8");
      if (!isHls) {
        return false;
      }
      if (!preferOverNative && videoEl.canPlayType?.("application/vnd.apple.mpegurl")) {
        return false;
      }
      if (options.Hls?.isSupported && !options.Hls.isSupported()) {
        return false;
      }
      return true;
    },
    async attach(videoEl, url, callbacks) {
      const HlsCtor = await resolveHlsConstructor(options);
      if (!HlsCtor || (HlsCtor.isSupported && !HlsCtor.isSupported())) {
        throw new Error("hls.js is not available or MediaSource is unsupported in this browser.");
      }

      const Events = HlsCtor.Events ?? {
        MANIFEST_PARSED: "hlsManifestParsed",
        LEVEL_SWITCHED: "hlsLevelSwitched",
        FRAG_LOADED: "hlsFragLoaded",
        FRAG_CHANGED: "hlsFragChanged",
        AUDIO_TRACKS_UPDATED: "hlsAudioTracksUpdated",
        AUDIO_TRACK_SWITCHED: "hlsAudioTrackSwitched",
        SUBTITLE_TRACKS_UPDATED: "hlsSubtitleTracksUpdated",
        SUBTITLE_TRACK_SWITCH: "hlsSubtitleTrackSwitch",
        FRAG_PARSING_METADATA: "hlsFragParsingMetadata",
        ERROR: "hlsError",
      };

      const hls = new HlsCtor({
        enableWorker: true,
        ...options.config,
      });

      let audioTrackIndexById = new Map<string, number>();
      let subtitleTrackIndexByName = new Map<string, number>();
      let destroyed = false;

      const syncAudioTracks = () => {
        if (destroyed) return;
        const raw = Array.isArray(hls.audioTracks) ? hls.audioTracks : [];
        const mapped = mapHlsAudioTracks(raw);
        audioTrackIndexById = new Map(mapped.map((t, i) => [t.Track, i]));
        const curIdx = typeof hls.audioTrack === "number" ? hls.audioTrack : 0;
        const currentId = mapped[curIdx]?.Track ?? mapped[0]?.Track ?? "";
        callbacks.onAudioTracks(mapped, currentId);
      };

      const syncSubtitleTracks = () => {
        if (destroyed) return;
        const raw = Array.isArray(hls.subtitleTracks) ? hls.subtitleTracks : [];
        const mapped = mapHlsSubtitleTracks(raw);
        subtitleTrackIndexByName = new Map(mapped.map((t, i) => [t.TrackName, i]));
        const curIdx = typeof hls.subtitleTrack === "number" ? hls.subtitleTrack : -1;
        const currentId = curIdx >= 0 ? (mapped[curIdx]?.TrackName ?? "") : "";
        callbacks.onSubtitleTracks(mapped, currentId);
      };

      hls.on(Events.MANIFEST_PARSED ?? "hlsManifestParsed", (_evt, data) => {
        if (destroyed) return;
        const levels = Array.isArray(data?.levels)
          ? (data.levels as Array<Record<string, unknown>>)
          : Array.isArray(hls.levels)
            ? hls.levels
            : [];
        const firstLevel = levels[0];
        const streamBitrate = asNumber(firstLevel?.bitrate, 0);
        const measuredBitrate = asNumber(hls.bandwidthEstimate, streamBitrate);
        callbacks.onStreamInfo({
          isResume: false,
          isUnderrun: false,
          measuredBitrate,
          streamBitrate,
          streamUrl: url,
        });
        syncAudioTracks();
        syncSubtitleTracks();
        callbacks.onReady({
          duration: Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : undefined,
        });
      });

      hls.on(Events.AUDIO_TRACKS_UPDATED ?? "hlsAudioTracksUpdated", syncAudioTracks);
      hls.on(Events.AUDIO_TRACK_SWITCHED ?? "hlsAudioTrackSwitched", syncAudioTracks);
      hls.on(Events.SUBTITLE_TRACKS_UPDATED ?? "hlsSubtitleTracksUpdated", syncSubtitleTracks);
      hls.on(Events.SUBTITLE_TRACK_SWITCH ?? "hlsSubtitleTrackSwitch", syncSubtitleTracks);

      hls.on(Events.FRAG_LOADED ?? "hlsFragLoaded", (_evt, data) => {
        if (destroyed) return;
        const frag = (data?.frag as Record<string, unknown> | undefined) ?? {};
        const stats = (data?.frag as { stats?: Record<string, unknown> } | undefined)?.stats ??
          (data?.stats as Record<string, unknown> | undefined) ??
          {};
        const levelIdx = asNumber(frag.level, asNumber(hls.currentLevel, 0));
        const level = Array.isArray(hls.levels) ? hls.levels[levelIdx] : undefined;
        const bitrateBps = asNumber(level?.bitrate, asNumber(hls.bandwidthEstimate, 0));
        const fragType = asString(frag.type, "main").toLowerCase();
        const segType = fragType === "audio" ? 1 : fragType === "subtitle" ? 3 : 0;
        const loading = (stats.loading as Record<string, unknown> | undefined) ?? {};
        const downloadDuration = Math.max(
          0,
          Math.round(asNumber(loading.end, 0) - asNumber(loading.start, 0))
        );
        const segSize = asNumber(stats.loaded, asNumber(stats.total, 0));
        const segDurationMs = Math.round(asNumber(frag.duration, 0) * 1000);
        const segStartTime = asNumber(frag.start, 0);

        callbacks.onDownloadedSegment({
          bitrateBps,
          bitrateBPS: bitrateBps,
          downloadDuration,
          height: asNumber(level?.height, 0),
          width: asNumber(level?.width, 0),
          segDuration: segDurationMs,
          segSequence: asNumber(frag.sn, 0),
          segSize,
          segStartTime,
          segStart: segStartTime,
          segStreamBandwidth: Math.round(bitrateBps / 1000),
          segType,
          segUrl: asString(frag.url, url),
          status: 0,
        });
      });

      hls.on(Events.FRAG_CHANGED ?? "hlsFragChanged", (_evt, data) => {
        if (destroyed) return;
        const frag = (data?.frag as Record<string, unknown> | undefined) ?? {};
        const levelIdx = asNumber(frag.level, asNumber(hls.currentLevel, 0));
        const level = Array.isArray(hls.levels) ? hls.levels[levelIdx] : undefined;
        const bitrateBps = asNumber(level?.bitrate, 0);
        const fragType = asString(frag.type, "main").toLowerCase();
        const segType = fragType === "audio" ? 1 : fragType === "subtitle" ? 3 : 2;
        const segTypeStr: StreamingSegmentTypeValue =
          segType === 1 ? "audio" : segType === 3 ? "captions" : "video";
        const segStartTime = asNumber(frag.start, 0);

        callbacks.onStreamingSegment({
          hdrMode: 1,
          hdrModeStr: "none",
          height: asNumber(level?.height, 0),
          width: asNumber(level?.width, 0),
          segBitrateBps: bitrateBps,
          segSequence: asNumber(frag.sn, 0),
          segStartTime,
          segStart: segStartTime,
          segType,
          segTypeStr,
          segUrl: asString(frag.url, url),
        });
      });

      hls.on(Events.LEVEL_SWITCHED ?? "hlsLevelSwitched", (_evt, data) => {
        if (destroyed) return;
        const levelIdx = asNumber(data?.level, asNumber(hls.currentLevel, 0));
        const level = Array.isArray(hls.levels) ? hls.levels[levelIdx] : undefined;
        const streamBitrate = asNumber(level?.bitrate, 0);
        callbacks.onStreamInfo({
          measuredBitrate: asNumber(hls.bandwidthEstimate, streamBitrate),
          streamBitrate,
          streamUrl: url,
        });
      });

      hls.on(Events.FRAG_PARSING_METADATA ?? "hlsFragParsingMetadata", (_evt, data) => {
        if (destroyed) return;
        const samples = Array.isArray(data?.samples)
          ? (data.samples as Array<Record<string, unknown>>)
          : [];
        for (const sample of samples) {
          const pts = asNumber(sample.pts, videoEl.currentTime || 0);
          const payload: Record<string, unknown> = {};
          if (typeof sample.key === "string" && sample.key) {
            payload[sample.key] = sample.data ?? sample.value ?? "";
          } else if (sample.data && typeof sample.data === "object" && !ArrayBuffer.isView(sample.data)) {
            Object.assign(payload, sample.data as Record<string, unknown>);
          } else {
            payload.ID3 = sample.data ?? "";
          }
          callbacks.onTimedMetaData(payload, pts);
        }
      });

      hls.on(Events.ERROR ?? "hlsError", (_evt, data) => {
        if (destroyed || data?.fatal !== true) return;
        const type = asString(data.type, "otherError");
        const details = asString(data.details, "unknown");
        const responseCode = asNumber(
          (data.response as { code?: unknown } | undefined)?.code,
          0
        );
        const isTimeout = details.toLowerCase().includes("timeout");
        const errorCode = isTimeout
          ? -2
          : type === "networkError"
            ? -1
            : type === "mediaError"
              ? -5
              : -3;
        const category = type === "networkError" ? "http" : "mediaplayer";
        callbacks.onError({
          errorCode,
          errorStr: `hls.js:${type}:${details}${responseCode ? `:(${responseCode})` : ""}`,
          errorInfo: {
            category,
            dbgmsg: `hls.js:${type}:${details}`,
            errcode: responseCode || (isTimeout ? 1 : 2),
            source: "hls.js",
          },
        });
      });

      hls.attachMedia(videoEl);
      hls.loadSource(url);

      return {
        adapterName: "hls.js",
        selectAudioTrack(trackId) {
          const idx = audioTrackIndexById.get(trackId);
          if (idx !== undefined) {
            hls.audioTrack = idx;
          }
        },
        selectSubtitleTrack(trackId) {
          if (!trackId) {
            hls.subtitleTrack = -1;
            return;
          }
          const idx = subtitleTrackIndexByName.get(trackId);
          if (idx !== undefined) {
            hls.subtitleTrack = idx;
          }
        },
        setCaptionMode(enabled) {
          hls.subtitleDisplay = enabled;
        },
        destroy() {
          if (destroyed) return;
          destroyed = true;
          try {
            hls.destroy();
          } catch {
            // Ignore teardown errors from partially initialized hls.js instances.
          }
        },
      };
    },
  };
}

/**
 * Opt-in non-DRM MPEG-DASH playback adapter powered by `dash.js`.
 *
 * Consumer apps can pass `dashjs` directly (`createDashJsAdapter({ dashjs })`), provide a lazy
 * `loadDashJs: () => import("dashjs")` loader, or rely on `globalThis.dashjs` / optional dynamic import.
 */
export function createDashJsAdapter(options: DashJsAdapterOptions = {}): VideoStreamingAdapter {
  return {
    name: "dash.js",
    canHandle(streamFormat, url) {
      const cleanUrl = url.split(/[?#]/)[0]?.toLowerCase() ?? "";
      return streamFormat === "dash" || cleanUrl.endsWith(".mpd");
    },
    async attach(videoEl, url, callbacks) {
      const dashjs = await resolveDashJsModule(options);
      if (!dashjs || typeof dashjs.MediaPlayer !== "function") {
        throw new Error("dash.js is not available in this environment.");
      }

      const Events = dashjs.MediaPlayerEvents ?? {
        STREAM_INITIALIZED: "streamInitialized",
        FRAGMENT_LOADING_COMPLETED: "fragmentLoadingCompleted",
        QUALITY_CHANGE_RENDERED: "qualityChangeRendered",
        TRACK_CHANGE_RENDERED: "trackChangeRendered",
        TEXT_TRACKS_ADDED: "allTextTracksAdded",
        EVENT_MODE_ON_START: "eventModeOnStart",
        ERROR: "error",
      };

      const player = dashjs.MediaPlayer().create();
      if (options.settings && typeof player.updateSettings === "function") {
        player.updateSettings(options.settings);
      }

      let audioTrackById = new Map<string, Record<string, unknown>>();
      let subtitleIndexByName = new Map<string, number>();
      let destroyed = false;

      const syncAudioTracks = () => {
        if (destroyed) return;
        const rawTracks = player.getTracksFor?.("audio") ?? [];
        const currentRaw = player.getCurrentTrackFor?.("audio") ?? null;
        audioTrackById = new Map();
        const mapped: VideoAudioTrack[] = rawTracks.map((t, idx) => {
          const lang = asString(t.lang, "und");
          const codec = asString(t.codec, "AAC");
          const id = `dash/a~${codec}~${lang}~${asString(t.id, String(idx + 1))}`;
          audioTrackById.set(id, t);
          const roles = Array.isArray(t.roles) ? (t.roles as string[]) : [];
          return {
            Format: codec,
            HasAccessibilityDescription: roles.includes("description"),
            HasAccessibilityEAI: roles.includes("enhanced-audio-intelligibility"),
            Language: lang,
            Name: asString(t.label, lang),
            Track: id,
          };
        });
        let currentId = "";
        if (currentRaw) {
          for (const [id, raw] of audioTrackById.entries()) {
            if (raw === currentRaw || (raw.id !== undefined && raw.id === currentRaw.id)) {
              currentId = id;
              break;
            }
          }
        }
        callbacks.onAudioTracks(mapped, currentId || mapped[0]?.Track || "");
      };

      const syncSubtitleTracks = (explicitTracks?: Array<Record<string, unknown>>) => {
        if (destroyed) return;
        const rawTracks = explicitTracks ?? player.getTracksFor?.("text") ?? [];
        subtitleIndexByName = new Map();
        const mapped: VideoSubtitleTrack[] = rawTracks.map((t, idx) => {
          const lang = asString(t.lang, "und");
          const trackName = `dash/t~${lang}~${asString(t.id, String(idx + 1))}`;
          subtitleIndexByName.set(trackName, idx);
          const roles = Array.isArray(t.roles) ? (t.roles as string[]) : [];
          return {
            Description: asString(t.label ?? t.name, lang),
            Language: lang,
            TrackName: trackName,
            HasAccessibilityDescription: roles.includes("description"),
            HasAccessibilityCaption: roles.includes("caption") || roles.includes("subtitle"),
            HasAccessibilitySign: roles.includes("sign"),
          };
        });
        callbacks.onSubtitleTracks(mapped);
      };

      player.on(Events.STREAM_INITIALIZED ?? "streamInitialized", () => {
        if (destroyed) return;
        const bitrates = player.getBitrateInfoListFor?.("video") ?? [];
        const qIdx = player.getQualityFor?.("video") ?? 0;
        const curQuality = bitrates[qIdx] ?? bitrates[0];
        const streamBitrate = asNumber(curQuality?.bitrate, 0);
        const measuredKbps = player.getAverageThroughput?.("video") ?? 0;
        callbacks.onStreamInfo({
          isResume: false,
          isUnderrun: false,
          measuredBitrate: measuredKbps > 0 ? Math.round(measuredKbps * 1000) : streamBitrate,
          streamBitrate,
          streamUrl: url,
        });
        syncAudioTracks();
        syncSubtitleTracks();
        const dur = player.duration?.();
        callbacks.onReady({
          duration: typeof dur === "number" && Number.isFinite(dur) && dur > 0 ? dur : undefined,
        });
      });

      player.on(Events.TRACK_CHANGE_RENDERED ?? "trackChangeRendered", (evt) => {
        if (destroyed) return;
        if (evt?.mediaType === "audio") {
          syncAudioTracks();
        } else if (evt?.mediaType === "text") {
          syncSubtitleTracks();
        }
      });

      player.on(Events.TEXT_TRACKS_ADDED ?? "allTextTracksAdded", (evt) => {
        if (destroyed) return;
        const tracks = Array.isArray(evt?.tracks)
          ? (evt.tracks as Array<Record<string, unknown>>)
          : undefined;
        syncSubtitleTracks(tracks);
      });

      player.on(Events.FRAGMENT_LOADING_COMPLETED ?? "fragmentLoadingCompleted", (evt) => {
        if (destroyed) return;
        const req = (evt?.request as Record<string, unknown> | undefined) ?? {};
        const mediaType = asString(req.mediaType, "video").toLowerCase();
        const segType = mediaType === "audio" ? 1 : mediaType === "text" ? 3 : 2;
        const bitrates = player.getBitrateInfoListFor?.(mediaType) ?? [];
        const qIdx = asNumber(req.quality, player.getQualityFor?.(mediaType) ?? 0);
        const info = bitrates[qIdx];
        const bitrateBps = asNumber(info?.bitrate, 0);
        const segStartTime = asNumber(req.startTime, 0);
        const segDurationMs = Math.round(asNumber(req.duration, 0) * 1000);
        const downloadDuration = Math.max(
          0,
          Math.round(asNumber(req.requestEndDate, 0) - asNumber(req.requestStartDate, 0))
        );
        callbacks.onDownloadedSegment({
          bitrateBps,
          bitrateBPS: bitrateBps,
          downloadDuration,
          height: asNumber(info?.height, 0),
          width: asNumber(info?.width, 0),
          path: asString(req.representationId, ""),
          segDuration: segDurationMs,
          segSequence: asNumber(req.index, 0),
          segSize: asNumber(req.bytesLoaded, asNumber(req.bytesTotal, 0)),
          segStartTime,
          segStart: segStartTime,
          segStreamBandwidth: Math.round(bitrateBps / 1000),
          segType,
          segUrl: asString(req.url, url),
          status: 0,
        });
      });

      player.on(Events.QUALITY_CHANGE_RENDERED ?? "qualityChangeRendered", (evt) => {
        if (destroyed) return;
        const mediaType = asString(evt?.mediaType, "video").toLowerCase();
        const bitrates = player.getBitrateInfoListFor?.(mediaType) ?? [];
        const newQ = asNumber(evt?.newQuality, 0);
        const info = bitrates[newQ];
        const bitrateBps = asNumber(info?.bitrate, 0);
        const segType = mediaType === "audio" ? 1 : 2;
        const segTypeStr: StreamingSegmentTypeValue = mediaType === "audio" ? "audio" : "video";

        callbacks.onStreamingSegment({
          hdrMode: 1,
          hdrModeStr: "none",
          height: asNumber(info?.height, 0),
          width: asNumber(info?.width, 0),
          segBitrateBps: bitrateBps,
          segSequence: newQ,
          segStartTime: videoEl.currentTime || 0,
          segStart: videoEl.currentTime || 0,
          segType,
          segTypeStr,
          segUrl: url,
        });
        callbacks.onStreamInfo({
          streamBitrate: bitrateBps,
          streamUrl: url,
        });
      });

      player.on(Events.EVENT_MODE_ON_START ?? "eventModeOnStart", (evt) => {
        if (destroyed) return;
        const eventObj = (evt?.event as Record<string, unknown> | undefined) ?? evt ?? {};
        const scheme = asString(
          (eventObj.eventStream as { schemeIdUri?: unknown } | undefined)?.schemeIdUri ??
            eventObj.schemeIdUri,
          "emsg"
        );
        const pts = asNumber(eventObj.calculatedPresentationTime, videoEl.currentTime || 0);
        callbacks.onTimedMetaData(
          {
            [scheme]: eventObj.messageData ?? eventObj.data ?? "",
            id: eventObj.id ?? 0,
          },
          pts
        );
      });

      player.on(Events.ERROR ?? "error", (evt) => {
        if (destroyed) return;
        const inner = (evt?.error as Record<string, unknown> | undefined) ?? evt ?? {};
        const msg = asString(inner.message, asString(evt?.error, "DASH playback error"));
        const code = asNumber(inner.code, 0);
        const isHttp = /http|download|network|manifest/i.test(msg);
        const isTimeout = /timeout/i.test(msg);
        const errorCode = isTimeout ? -2 : isHttp ? -1 : -5;
        callbacks.onError({
          errorCode,
          errorStr: `dash.js:${code}:${msg}`,
          errorInfo: {
            category: isHttp || isTimeout ? "http" : "mediaplayer",
            dbgmsg: `dash.js:${code}:${msg}`,
            errcode: code || (isHttp ? 2 : 0),
            source: "dash.js",
          },
        });
      });

      player.initialize(videoEl, url, false);

      return {
        adapterName: "dash.js",
        selectAudioTrack(trackId) {
          const track = audioTrackById.get(trackId);
          if (track && typeof player.setCurrentTrack === "function") {
            player.setCurrentTrack(track);
          }
        },
        selectSubtitleTrack(trackId) {
          if (!trackId) {
            player.setTextTrack?.(-1);
            return;
          }
          const idx = subtitleIndexByName.get(trackId);
          if (idx !== undefined) {
            player.setTextTrack?.(idx);
          }
        },
        setCaptionMode(enabled) {
          player.enableText?.(enabled);
        },
        destroy() {
          if (destroyed) return;
          destroyed = true;
          try {
            if (typeof player.destroy === "function") {
              player.destroy();
            } else {
              player.reset();
            }
          } catch {
            // Ignore dash.js cleanup errors.
          }
        },
      };
    },
  };
}

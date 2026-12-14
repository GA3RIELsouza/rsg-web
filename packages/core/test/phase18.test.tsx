import "../src/runtime/autoInstall";

import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createDashJsAdapter,
  createHlsJsAdapter,
  STANDARD_VIDEO_ERROR_MESSAGES,
  type DashJsModuleLike,
  type HlsJsConstructorLike,
  type VideoAudioTrack,
  type VideoBufferingStatus,
  type VideoDecoderStats,
  type VideoDownloadedSegment,
  type VideoErrorInfo,
  type VideoPlayStartInfo,
  type VideoStreamInfo,
  type VideoStreamingSegment,
  type VideoSubtitleTrack,
  type VideoTimedMetaData,
} from "../src";
import { cleanupRsg, getAudioTestHandle, getVideoTestHandle, renderRsg } from "../src/testing";

describe("Phase 18 — Advanced Non-DRM Media Player & Streaming Test Harness", () => {
  afterEach(() => {
    cleanupRsg();
  });

  // ─── 1. Hardware-verified <Video> lifecycle, fields & event ordering ──────

  it("matches Roku OS 16.0.4 startup, seek, decoderStats, and asyncStopSemantics event ordering", async () => {
    const events: string[] = [];
    const bufferingEvents: Array<VideoBufferingStatus | null> = [];
    const playStartEvents: VideoPlayStartInfo[] = [];
    const streamInfos: VideoStreamInfo[] = [];
    const decoderStatsEvents: VideoDecoderStats[] = [];

    const [control, setControl] = createSignal("none");
    const [seek, setSeek] = createSignal<number | undefined>(undefined);
    const [autoplayAfterSeek, setAutoplayAfterSeek] = createSignal(true);

    const view = await renderRsg(() => (
      <video
        id="main-video"
        width={1280}
        height={720}
        control={control()}
        seek={seek()}
        autoplayAfterSeek={autoplayAfterSeek()}
        asyncStopSemantics={true}
        enableDecoderStats={true}
        notificationInterval={0}
        content={
          <contentNode
            url="https://example.invalid/sintel.mp4"
            streamFormat="mp4"
            title="Sintel Trailer"
            length={52}
          />
        }
        onState={(s: string) => events.push(`state:${s}`)}
        onContentIndex={(idx: number) => events.push(`contentIndex:${idx}`)}
        onClipId={(id: number) => events.push(`clipId:${id}`)}
        onBufferingStatus={(b: VideoBufferingStatus | null) => {
          bufferingEvents.push(b);
          events.push(`buffering:${b === null ? "null" : b.percentage}`);
        }}
        onStreamInfo={(si: VideoStreamInfo) => {
          streamInfos.push(si);
          events.push(`streamInfo:resume=${si.isResume}`);
        }}
        onTimeToStartStreaming={(t: number) => events.push(`ttss:${t > 0 ? ">0" : "0"}`)}
        onPosition={(p: number) => events.push(`pos:${p}`)}
        onPlayStartInfo={(psi: VideoPlayStartInfo) => {
          playStartEvents.push(psi);
          events.push(`playStart:${psi.start_type}`);
        }}
        onDecoderStats={(ds: VideoDecoderStats) => decoderStatsEvents.push(ds)}
      />
    ));

    const handle = getVideoTestHandle(view, "main-video")!;
    expect(handle).not.toBeNull();

    // Hardware-verified Roku OS 16.0.4 defaults before playback.
    const initial = handle.getSnapshot();
    expect(initial.state).toBe("none");
    expect(initial.contentIndex).toBe(-1);
    expect(initial.nextContentIndex).toBe(-1);
    expect(initial.playbackSpeed).toBe(1);
    expect(initial.captionMode).toBe("Inherit");
    expect(initial.errorCode).toBe(0);
    expect(initial.errorMsg).toBe("");
    expect(initial.errorStr).toBe("");
    expect(initial.errorInfo).toBeNull();
    expect(initial.bufferingStatus).toBeNull();

    // Start playback -> exact hardware transition sequence.
    setControl("play");
    await view.waitForTransaction();

    expect(events.indexOf("contentIndex:0")).toBeGreaterThanOrEqual(0);
    expect(events.indexOf("state:buffering")).toBeGreaterThan(events.indexOf("contentIndex:0"));
    expect(events.indexOf("buffering:0")).toBeGreaterThan(events.indexOf("state:buffering"));
    expect(events.indexOf("buffering:null")).toBeGreaterThan(events.indexOf("buffering:100"));
    expect(events.indexOf("state:playing")).toBeGreaterThan(events.indexOf("buffering:null"));
    expect(playStartEvents[0]?.start_type).toBe("init");
    expect(streamInfos[0]?.isResume).toBe(false);
    expect(streamInfos[0]?.streamUrl).toBe("https://example.invalid/sintel.mp4");
    expect(decoderStatsEvents.length).toBeGreaterThanOrEqual(1);
    expect(handle.getSnapshot().bufferingStatus).toBeNull();

    // Seek with autoplayAfterSeek=true -> emits isResume=true, rebuffers, resumes playing.
    events.length = 0;
    setSeek(15);
    await view.waitForTransaction();
    expect(events).toContain("streamInfo:resume=true");
    expect(events).toContain("pos:15");
    expect(events).toContain("state:buffering");
    expect(events).toContain("buffering:null");
    expect(events[events.length - 1]).toBe("playStart:seek");
    expect(handle.getSnapshot().state).toBe("playing");
    expect(handle.getSnapshot().position).toBe(15);

    // Seek with autoplayAfterSeek=false -> settles into paused.
    setAutoplayAfterSeek(false);
    await view.waitForTransaction();
    setSeek(25);
    await view.waitForTransaction();
    expect(handle.getSnapshot().state).toBe("paused");
    expect(handle.getSnapshot().position).toBe(25);

    // Stop with asyncStopSemantics=true -> stopping -> stopped.
    events.length = 0;
    setControl("stop");
    await view.waitForTransaction();
    expect(events.filter((e) => e.startsWith("state:"))).toEqual([
      "state:stopping",
      "state:stopped",
    ]);
    expect(handle.getSnapshot().timeToStartStreaming).toBe(0);
  });

  // ─── 2. Error codes, payload schemas & event ordering ─────────────────────

  it("emits errorMsg -> errorCode -> errorStr -> errorInfo -> bufferingStatus(null) -> state('error')", async () => {
    const order: string[] = [];
    let lastErrorInfo: VideoErrorInfo | null = null;
    let lastErrorCode = 0;
    let lastErrorMsg = "";
    let lastErrorStr = "";

    const view = await renderRsg(() => (
      <video
        id="err-video"
        width={640}
        height={360}
        control="play"
        notificationInterval={0}
        content={<contentNode url="https://example.invalid/live.m3u8" streamFormat="hls" length={60} />}
        onErrorMsg={(m: string) => {
          lastErrorMsg = m;
          order.push("errorMsg");
        }}
        onErrorCode={(c: number) => {
          lastErrorCode = c;
          order.push("errorCode");
        }}
        onErrorStr={(s: string) => {
          lastErrorStr = s;
          order.push("errorStr");
        }}
        onErrorInfo={(info: VideoErrorInfo | null) => {
          lastErrorInfo = info;
          order.push("errorInfo");
        }}
        onBufferingStatus={(b: VideoBufferingStatus | null) => {
          if (b === null) order.push("bufferingStatus:null");
        }}
        onState={(s: string) => order.push(`state:${s}`)}
      />
    ));

    const handle = view.getVideo("err-video")!;
    handle.injectBufferingStall({ percentage: 13, isUnderrun: false });
    order.length = 0;

    handle.injectError({
      errorCode: -1,
      errorStr: "reader pick stream error:HTTP error:(404)",
      errorInfo: { category: "http", errcode: 2, source: "buffer:reader" },
      finishAfterError: true,
    });

    expect(order).toEqual([
      "errorMsg",
      "errorCode",
      "errorStr",
      "errorInfo",
      "bufferingStatus:null",
      "state:error",
      "state:finished",
    ]);
    expect(lastErrorCode).toBe(-1);
    expect(lastErrorMsg).toBe(STANDARD_VIDEO_ERROR_MESSAGES[-1]);
    expect(lastErrorStr).toBe("reader pick stream error:HTTP error:(404)");
    expect(lastErrorInfo).toMatchObject({
      category: "http",
      errcode: 2,
      drmerrcode: 0,
      ignored: false,
      source: "buffer:reader",
    });
  });

  // ─── 3. Tracks, captions & seamless vs non-seamless audio switches ────────

  it("manages audio/subtitle tracks, sideloaded captions, captionMode, and seamlessAudioTrackSelection", async () => {
    const states: string[] = [];
    const currentAudioEvents: string[] = [];
    const currentSubEvents: string[] = [];
    const captionModes: string[] = [];

    const [audioTrack, setAudioTrack] = createSignal("");
    const [subtitleTrack, setSubtitleTrack] = createSignal("");
    const [captionMode, setCaptionMode] = createSignal("Inherit");
    const [globalCaptionMode, setGlobalCaptionMode] = createSignal("Off");
    const [seamless, setSeamless] = createSignal(false);

    const view = await renderRsg(() => (
      <video
        id="tracks-video"
        width={640}
        height={360}
        control="play"
        audioTrack={audioTrack()}
        subtitleTrack={subtitleTrack()}
        captionMode={captionMode()}
        globalCaptionMode={globalCaptionMode()}
        seamlessAudioTrackSelection={seamless()}
        notificationInterval={0}
        content={
          <contentNode
            url="https://example.invalid/bipbop.m3u8"
            streamFormat="hls"
            length={600}
            subtitleTracks={[
              { Language: "en", Description: "English", TrackName: "eia608/CC1" },
              { Language: "es", Description: "Spanish", TrackName: "webvtt/2" },
            ]}
          />
        }
        onState={(s: string) => states.push(s)}
        onCurrentAudioTrack={(t: string) => currentAudioEvents.push(t)}
        onCurrentSubtitleTrack={(t: string) => currentSubEvents.push(t)}
        onCaptionMode={(m: string) => captionModes.push(m)}
      />
    ));

    const handle = view.getVideo("tracks-video")!;
    const videoEl = view.findById("tracks-video");

    // Sideloaded subtitleTracks auto-populated on play.
    expect(handle.getSnapshot().availableSubtitleTracks).toHaveLength(2);
    expect(handle.getSnapshot().currentSubtitleTrack).toBe("eia608/CC1");

    // Inject multi-audio tracks (matching Roku OS 16.0.4 schema).
    const audioTracks: VideoAudioTrack[] = [
      {
        Format: "ISO/IEC 14496-3, Advanced Audio Coding, ADTS container",
        HasAccessibilityDescription: false,
        HasAccessibilityEAI: false,
        Language: "en",
        Name: "English",
        Track: "1",
      },
      {
        Format: "Dolby Digital Plus",
        HasAccessibilityDescription: false,
        HasAccessibilityEAI: false,
        Language: "es",
        Name: "Spanish",
        Track: "2",
      },
    ];
    handle.setAvailableAudioTracks(audioTracks, "1");
    expect(handle.getSnapshot().currentAudioTrack).toBe("1");

    // Non-seamless audio switch rebuffers briefly (matches Roku OS 16.0.4 HLS probe).
    states.length = 0;
    setAudioTrack("2");
    await view.waitForTransaction();
    expect(currentAudioEvents[currentAudioEvents.length - 1]).toBe("2");
    expect(states).toEqual(["buffering", "playing"]);
    expect(handle.getSnapshot().playStartInfo?.start_type).toBe("seek-aud");

    // Seamless audio switch does NOT rebuffer.
    setSeamless(true);
    await view.waitForTransaction();
    states.length = 0;
    setAudioTrack("1");
    await view.waitForTransaction();
    expect(currentAudioEvents[currentAudioEvents.length - 1]).toBe("1");
    expect(states).toEqual([]);

    // Switch subtitle track and captionMode -> updates CC badge.
    setSubtitleTrack("webvtt/2");
    setCaptionMode("On");
    await view.waitForTransaction();
    expect(currentSubEvents[currentSubEvents.length - 1]).toBe("webvtt/2");
    expect(captionModes[captionModes.length - 1]).toBe("On");
    const ccBadge = videoEl.querySelector("[data-rsg-video-captions]") as HTMLElement;
    expect(ccBadge.style.display).toBe("inline-block");
    expect(ccBadge.textContent).toBe("CC (webvtt/2)");

    setCaptionMode("Inherit");
    setGlobalCaptionMode("Off");
    await view.waitForTransaction();
    expect(ccBadge.style.display).toBe("none");
  });

  // ─── 4. Timed metadata (ID3 / SCTE-35) & selection key filtering ──────────

  it("filters timedMetaData cues using timedMetaDataSelectionKeys (empty, specific keys, wildcard)", async () => {
    const received: VideoTimedMetaData[] = [];
    const [keys, setKeys] = createSignal<string[]>([]);

    const view = await renderRsg(() => (
      <video
        id="tmd-video"
        width={640}
        height={360}
        control="play"
        timedMetaDataSelectionKeys={keys()}
        notificationInterval={0}
        content={<contentNode url="https://example.invalid/live.m3u8" streamFormat="hls" />}
        onTimedMetaData={(cue: VideoTimedMetaData) => received.push(cue)}
      />
    ));

    const handle = view.getVideo("tmd-video")!;
    handle.setPosition(42);

    // Empty selection keys -> suppressed.
    expect(handle.injectTimedMetaData({ TIT2: "Song A", SCTE35: "0xFC30" })).toBe(false);
    expect(received).toHaveLength(0);

    // Specific keys -> only matching keys + position included.
    setKeys(["SCTE35"]);
    await view.waitForTransaction();
    expect(handle.injectTimedMetaData({ TIT2: "Song A", SCTE35: "0xFC30" })).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0]).toEqual({ SCTE35: "0xFC30", position: 42 });

    // Non-matching cue -> suppressed.
    expect(handle.injectTimedMetaData({ TIT2: "Only Title" })).toBe(false);
    expect(received).toHaveLength(1);

    // Wildcard "*" -> all keys passed through.
    setKeys(["*"]);
    await view.waitForTransaction();
    expect(handle.injectTimedMetaData({ TIT2: "Song B", PRIV: "ad-break" }, { position: 60 })).toBe(
      true
    );
    expect(received).toHaveLength(2);
    expect(received[1]).toEqual({ TIT2: "Song B", PRIV: "ad-break", position: 60 });
  });

  // ─── 5. Playlists (contentIsPlaylist, contentIndex, nextContentIndex, skipcontent, ignoreStreamErrors) ─

  it("supports playlists with contentIndex, nextContentIndex reset, skipcontent, loop, and ignoreStreamErrors", async () => {
    const indexHistory: number[] = [];
    const nextIndexEvents: number[] = [];
    const states: string[] = [];

    const [control, setControl] = createSignal("none");
    const [nextIdx, setNextIdx] = createSignal(-1);
    const [loop, setLoop] = createSignal(false);

    const view = await renderRsg(() => (
      <video
        id="pl-video"
        width={640}
        height={360}
        contentIsPlaylist={true}
        control={control()}
        nextContentIndex={nextIdx()}
        loop={loop()}
        notificationInterval={0}
        content={
          <contentNode>
            <contentNode
              url="https://example.invalid/item0.mp4"
              title="Item 0"
              length={10}
              ignoreStreamErrors={true}
            />
            <contentNode url="https://example.invalid/item1.mp4" title="Item 1" length={15} />
            <contentNode url="https://example.invalid/item2.mp4" title="Item 2" length={20} />
          </contentNode>
        }
        onContentIndex={(i: number) => indexHistory.push(i)}
        onNextContentIndex={(i: number) => nextIndexEvents.push(i)}
        onState={(s: string) => states.push(s)}
      />
    ));

    const handle = view.getVideo("pl-video")!;

    // Play starts at index 0.
    setControl("play");
    await view.waitForTransaction();
    expect(handle.getSnapshot().contentIndex).toBe(0);
    expect(handle.getSnapshot().playlistLength).toBe(3);
    expect(handle.getSnapshot().streamUrl).toBe("https://example.invalid/item0.mp4");

    // Set nextContentIndex=2 and skipcontent -> jumps to index 2 and resets nextContentIndex=-1!
    setNextIdx(2);
    setControl("skipcontent");
    await view.waitForTransaction();
    expect(handle.getSnapshot().contentIndex).toBe(2);
    expect(handle.getSnapshot().nextContentIndex).toBe(-1);
    expect(nextIndexEvents).toContain(-1);
    expect(handle.getSnapshot().streamUrl).toBe("https://example.invalid/item2.mp4");

    // Finish item 2 with loop=false -> finished.
    handle.finishCurrentClip();
    expect(handle.getSnapshot().state).toBe("finished");

    // With loop=true, finishing item 2 wraps back to item 0.
    setLoop(true);
    await view.waitForTransaction();
    handle.finishCurrentClip();
    expect(handle.getSnapshot().contentIndex).toBe(0);
    expect(handle.getSnapshot().state).toBe("playing");

    // Item 0 has ignoreStreamErrors=true -> error automatically advances to item 1!
    handle.injectError({ errorCode: -1 });
    expect(handle.getSnapshot().contentIndex).toBe(1);
    expect(handle.getSnapshot().state).toBe("playing");
    expect(indexHistory).toEqual([0, 2, 0, 1]);
  });

  // ─── 6. clipStart / clipEnd window enforcement ────────────────────────────

  it("enforces clipStart and clipEnd boundaries on start, seek, and position advance", async () => {
    const states: string[] = [];
    const positions: number[] = [];

    const view = await renderRsg(() => (
      <video
        id="clip-video"
        width={640}
        height={360}
        control="play"
        notificationInterval={0}
        content={
          <contentNode
            url="https://example.invalid/sintel.mp4"
            length={52}
            clipStart={10}
            clipEnd={14}
          />
        }
        onState={(s: string) => states.push(s)}
        onPosition={(p: number) => positions.push(p)}
      />
    ));

    const handle = view.getVideo("clip-video")!;
    expect(handle.getSnapshot().position).toBe(10);
    expect(handle.getSnapshot().clipStart).toBe(10);
    expect(handle.getSnapshot().clipEnd).toBe(14);
    expect(handle.getSnapshot().state).toBe("playing");

    handle.advancePosition(2);
    expect(handle.getSnapshot().position).toBe(12);
    expect(handle.getSnapshot().state).toBe("playing");

    // Crossing clipEnd=14 clamps to 14 and finishes.
    handle.advancePosition(5);
    expect(handle.getSnapshot().position).toBe(14);
    expect(handle.getSnapshot().state).toBe("finished");
    expect(states[states.length - 1]).toBe("finished");
    expect(positions).toContain(10);
    expect(positions).toContain(14);
  });

  // ─── 7. Trick-play (fwd / rev / playbackSpeed / remote keys) ──────────────

  it("handles playbackSpeed, fwd/rev stepping, and focused trick-play remote keys", async () => {
    const speeds: number[] = [];
    const [control, setControl] = createSignal("play");

    const view = await renderRsg(() => (
      <video
        id="tp-video"
        width={640}
        height={360}
        gainFocus={true}
        enableTrickPlay={true}
        control={control()}
        notificationInterval={0}
        content={<contentNode url="https://example.invalid/movie.mp4" length={300} />}
        onPlaybackSpeed={(sp: number) => speeds.push(sp)}
      />
    ));

    const handle = view.getVideo("tp-video")!;
    const videoEl = view.findById("tp-video");
    handle.setPosition(60);

    // Remote FastForward key steps 2x -> 4x.
    expect(view.host.dispatchRemoteKey("fastforward", true).handled).toBe(true);
    expect(handle.getSnapshot().playbackSpeed).toBe(2);
    expect(handle.getSnapshot().trickPlayMode).toBe("fwd");
    expect((videoEl.querySelector("[data-rsg-video-speed]") as HTMLElement).textContent).toBe(
      "2x FWD"
    );

    expect(view.host.dispatchRemoteKey("fastforward", true).handled).toBe(true);
    expect(handle.getSnapshot().playbackSpeed).toBe(4);

    // Advance 3s with applyPlaybackSpeed=true -> +12s.
    handle.advancePosition(3, { applyPlaybackSpeed: true });
    expect(handle.getSnapshot().position).toBe(72);

    // Remote Rewind switches to -2x, then rewinding past 0 clamps to 0 and resets to 1x!
    expect(view.host.dispatchRemoteKey("rewind", true).handled).toBe(true);
    expect(handle.getSnapshot().playbackSpeed).toBe(-2);
    expect(handle.getSnapshot().trickPlayMode).toBe("rev");

    handle.advancePosition(50, { applyPlaybackSpeed: true });
    expect(handle.getSnapshot().position).toBe(0);
    expect(handle.getSnapshot().playbackSpeed).toBe(1);
    expect(handle.getSnapshot().trickPlayMode).toBe("none");

    // Control="fwd" also triggers trick-play.
    setControl("fwd");
    await view.waitForTransaction();
    expect(handle.getSnapshot().playbackSpeed).toBe(2);
    expect(speeds).toContain(2);
    expect(speeds).toContain(4);
    expect(speeds).toContain(-2);
  });

  // ─── 8. Programmatic buffering stall & ABR bitrate/segment injection ──────

  it("deterministically injects buffering stalls and ABR bitrate/segment switches via VideoTestHandle", async () => {
    const downloaded: VideoDownloadedSegment[] = [];
    const streaming: VideoStreamingSegment[] = [];
    const buffering: Array<VideoBufferingStatus | null> = [];
    const streamInfos: VideoStreamInfo[] = [];

    const view = await renderRsg(() => (
      <video
        id="abr-video"
        width={1280}
        height={720}
        control="play"
        notificationInterval={0}
        content={<contentNode url="https://example.invalid/master.m3u8" streamFormat="hls" length={600} />}
        onDownloadedSegment={(seg: VideoDownloadedSegment) => downloaded.push(seg)}
        onStreamingSegment={(seg: VideoStreamingSegment) => streaming.push(seg)}
        onBufferingStatus={(b: VideoBufferingStatus | null) => buffering.push(b)}
        onStreamInfo={(si: VideoStreamInfo) => streamInfos.push(si)}
      />
    ));

    const handle = view.getVideo("abr-video")!;

    // Inject underrun buffering stall -> progress -> recover.
    buffering.length = 0;
    handle.injectBufferingStall({ percentage: 10, isUnderrun: true });
    expect(handle.getSnapshot().state).toBe("buffering");
    expect(handle.getSnapshot().bufferingStatus).toMatchObject({
      isUnderrun: true,
      percentage: 10,
      prebufferDone: false,
    });

    handle.updateBufferingProgress(65);
    expect(handle.getSnapshot().bufferingStatus?.percentage).toBe(65);

    handle.resolveBufferingStall({ timeToStartStreaming: 0.42 });
    expect(handle.getSnapshot().state).toBe("playing");
    expect(handle.getSnapshot().bufferingStatus).toBeNull();
    expect(handle.getSnapshot().timeToStartStreaming).toBe(0.42);
    expect(streamInfos[streamInfos.length - 1]?.isUnderrun).toBe(true);

    // Inject ABR quality step-up to 1080p @ 8 Mbps.
    handle.injectBitrateChange({
      bitrateBps: 8_031_601,
      width: 1920,
      height: 1080,
      segSequence: 4,
      segStartTime: 18,
      segDurationMs: 6000,
      segUrl: "https://example.invalid/v9/seg4.m4s",
      hdrMode: 1,
      hdrModeStr: "none",
    });

    const lastDl = downloaded[downloaded.length - 1]!;
    const lastStream = streaming[streaming.length - 1]!;
    expect(lastDl.bitrateBps).toBe(8_031_601);
    expect(lastDl.bitrateBPS).toBe(8_031_601);
    expect(lastDl.width).toBe(1920);
    expect(lastDl.height).toBe(1080);
    expect(lastDl.segStartTime).toBe(18);
    expect(lastDl.segStart).toBe(18);
    expect(lastDl.segStreamBandwidth).toBe(8031);
    expect(lastStream.segBitrateBps).toBe(8_031_601);
    expect(lastStream.segTypeStr).toBe("video");
    expect(handle.getSnapshot().streamInfo?.streamBitrate).toBe(8_031_601);
  });

  // ─── 9. Extended <Audio> runtime & AudioTestHandle ────────────────────────

  it("supports extended <Audio> runtime fields, playlists, timedMetaData, and AudioTestHandle", async () => {
    const audioErrors: Array<{ code: number; msg: string }> = [];
    const audioCues: VideoTimedMetaData[] = [];
    const audioIndices: number[] = [];

    const [control, setControl] = createSignal("play");
    const [nextIdx, setNextIdx] = createSignal(-1);

    const view = await renderRsg(() => (
      <audio
        id="music-player"
        contentIsPlaylist={true}
        control={control()}
        nextContentIndex={nextIdx()}
        notificationInterval={0}
        timedMetaDataSelectionKeys={["TIT2"]}
        content={
          <contentNode>
            <contentNode url="https://example.invalid/track0.mp3" streamFormat="mp3" length={120} />
            <contentNode url="https://example.invalid/track1.mp3" streamFormat="mp3" length={90} />
          </contentNode>
        }
        onContentIndex={(idx: number) => audioIndices.push(idx)}
        onTimedMetaData={(cue: VideoTimedMetaData) => audioCues.push(cue)}
        onErrorCode={(code: number) =>
          audioErrors.push({ code, msg: view.getAudio("music-player")?.getSnapshot().errorMsg ?? "" })
        }
      />
    ));

    const handle = getAudioTestHandle(view, "music-player")!;
    expect(handle).not.toBeNull();
    expect(handle.getSnapshot().state).toBe("playing");
    expect(handle.getSnapshot().audioFormat).toBe("mp3");
    expect(handle.getSnapshot().contentIndex).toBe(0);

    // Timed metadata filtering on Audio.
    expect(handle.injectTimedMetaData({ TIT2: "Track Zero", EXTRA: "ignored" })).toBe(true);
    expect(audioCues).toEqual([{ TIT2: "Track Zero", position: 0 }]);

    // Skip to track 1.
    setNextIdx(1);
    setControl("skipcontent");
    await view.waitForTransaction();
    expect(handle.getSnapshot().contentIndex).toBe(1);
    expect(audioIndices).toEqual([0, 1]);

    // Buffering stall + recovery + error injection.
    handle.injectBufferingStall({ percentage: 25 });
    expect(handle.getSnapshot().state).toBe("buffering");
    handle.resolveBufferingStall();
    expect(handle.getSnapshot().state).toBe("playing");

    handle.injectError({ errorCode: -1 });
    expect(handle.getSnapshot().state).toBe("error");
    expect(audioErrors[0]?.code).toBe(-1);
    expect(audioErrors[0]?.msg).toBe(STANDARD_VIDEO_ERROR_MESSAGES[-1]);
  });

  // ─── 10. Opt-in Non-DRM HLS (hls.js) & MPEG-DASH (dash.js) Adapters ───────

  it("wires opt-in createHlsJsAdapter events into Video fields and enforces strict non-DRM guard", async () => {
    const listeners = new Map<string, Array<(evt: string, data: Record<string, unknown>) => void>>();
    const destroySpy = vi.fn();
    const loadSourceSpy = vi.fn();
    const attachMediaSpy = vi.fn();

    let lastInstance: Record<string, unknown> | null = null;

    class MockHls {
      static isSupported = () => true;
      static Events = {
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

      audioTracks = [
        { id: 1, name: "English", lang: "en", audioCodec: "mp4a.40.2" },
        { id: 2, name: "Portuguese", lang: "pt", audioCodec: "ec-3" },
      ];
      audioTrack = 0;
      subtitleTracks = [{ id: 1, name: "English CC", lang: "en", type: "SUBTITLES" }];
      subtitleTrack = -1;
      subtitleDisplay = false;
      levels = [
        { bitrate: 3_200_000, width: 1280, height: 720 },
        { bitrate: 7_500_000, width: 1920, height: 1080 },
      ];
      currentLevel = 0;
      bandwidthEstimate = 25_000_000;

      constructor() {
        lastInstance = this as unknown as Record<string, unknown>;
      }
      on(event: string, cb: (evt: string, data: Record<string, unknown>) => void) {
        const list = listeners.get(event) ?? [];
        list.push(cb);
        listeners.set(event, list);
      }
      attachMedia(media: HTMLMediaElement) {
        attachMediaSpy(media);
      }
      loadSource(url: string) {
        loadSourceSpy(url);
      }
      destroy() {
        destroySpy();
      }
    }

    const emit = (event: string, data: Record<string, unknown> = {}) => {
      for (const cb of listeners.get(event) ?? []) {
        cb(event, data);
      }
    };

    const audioTracksEvents: VideoAudioTrack[][] = [];
    const subTracksEvents: VideoSubtitleTrack[][] = [];
    const cues: VideoTimedMetaData[] = [];
    const [audioTrack, setAudioTrack] = createSignal("");
    const [captionMode, setCaptionMode] = createSignal("Off");

    const view = await renderRsg(
      () => (
        <group>
          <video
            id="hls-player"
            width={1280}
            height={720}
            control="play"
            audioTrack={audioTrack()}
            captionMode={captionMode()}
            timedMetaDataSelectionKeys={["*"]}
            notificationInterval={0}
            content={<contentNode url="https://example.invalid/master.m3u8" streamFormat="hls" />}
            onAvailableAudioTracks={(t: VideoAudioTrack[]) => audioTracksEvents.push(t)}
            onAvailableSubtitleTracks={(t: VideoSubtitleTrack[]) => subTracksEvents.push(t)}
            onTimedMetaData={(c: VideoTimedMetaData) => cues.push(c)}
          />
          <video
            id="drm-hls-player"
            width={640}
            height={360}
            notificationInterval={0}
            content={
              <contentNode
                url="https://example.invalid/protected.m3u8"
                streamFormat="hls"
                encodingType="PlayReadyLicenseAcquisitionUrl"
              />
            }
          />
        </group>
      ),
      {
        videoAdapters: [createHlsJsAdapter({ Hls: MockHls as unknown as HlsJsConstructorLike })],
      }
    );

    // Wait one microtask for async adapter attach.
    await Promise.resolve();
    await Promise.resolve();

    // Attached ONLY to non-DRM HLS video, NEVER to DRM-configured video.
    expect(attachMediaSpy).toHaveBeenCalledTimes(1);
    expect(loadSourceSpy).toHaveBeenCalledWith("https://example.invalid/master.m3u8");

    const handle = view.getVideo("hls-player")!;
    const drmHandle = view.getVideo("drm-hls-player")!;
    expect(handle.getSnapshot().activeAdapter).toBe("hls.js");
    expect(drmHandle.getSnapshot().activeAdapter).toBeNull();

    // Simulate hls.js events -> SceneGraph fields.
    emit("hlsManifestParsed", { levels: (lastInstance as unknown as MockHls).levels });
    expect(audioTracksEvents[0]).toHaveLength(2);
    expect(subTracksEvents[0]).toHaveLength(1);
    expect(handle.getSnapshot().currentAudioTrack).toBe("1");

    emit("hlsFragLoaded", {
      frag: {
        level: 1,
        sn: 7,
        start: 36,
        duration: 6,
        url: "https://example.invalid/v9/seg7.m4s",
        type: "main",
        stats: { loaded: 5_000_000, loading: { start: 100, end: 250 } },
      },
    });
    expect(handle.getSnapshot().downloadedSegment).toMatchObject({
      bitrateBps: 7_500_000,
      width: 1920,
      height: 1080,
      segSequence: 7,
      downloadDuration: 150,
    });

    emit("hlsFragParsingMetadata", {
      samples: [{ pts: 38.5, key: "TIT2", data: "Live Show" }],
    });
    expect(cues).toEqual([{ TIT2: "Live Show", position: 38.5 }]);

    // Selecting audioTrack and captionMode forwards to hls.js instance.
    setAudioTrack("2");
    setCaptionMode("On");
    await view.waitForTransaction();
    expect((lastInstance as unknown as MockHls).audioTrack).toBe(1);
    expect((lastInstance as unknown as MockHls).subtitleDisplay).toBe(true);

    // Fatal network error maps to Roku errorCode -1.
    emit("hlsError", {
      fatal: true,
      type: "networkError",
      details: "fragLoadError",
      response: { code: 404 },
    });
    expect(handle.getSnapshot().state).toBe("error");
    expect(handle.getSnapshot().errorCode).toBe(-1);

    // Unmount destroys hls.js session cleanly.
    view.unmount();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it("wires opt-in createDashJsAdapter events into Video fields and tears down cleanly", async () => {
    const listeners = new Map<string, Array<(payload: Record<string, unknown>) => void>>();
    const initSpy = vi.fn();
    const destroySpy = vi.fn();
    const setTrackSpy = vi.fn();
    const enableTextSpy = vi.fn();

    const audioTrack0 = { id: "a0", lang: "en", codec: "AAC", label: "English" };
    const audioTrack1 = { id: "a1", lang: "fr", codec: "EAC3", label: "French" };

    const mockDashJs: DashJsModuleLike = {
      MediaPlayerEvents: {
        STREAM_INITIALIZED: "streamInitialized",
        FRAGMENT_LOADING_COMPLETED: "fragmentLoadingCompleted",
        QUALITY_CHANGE_RENDERED: "qualityChangeRendered",
        TRACK_CHANGE_RENDERED: "trackChangeRendered",
        TEXT_TRACKS_ADDED: "allTextTracksAdded",
        EVENT_MODE_ON_START: "eventModeOnStart",
        ERROR: "error",
      },
      MediaPlayer: () => ({
        create: () => ({
          initialize: initSpy,
          on: (evt, cb) => {
            const list = listeners.get(evt) ?? [];
            list.push(cb);
            listeners.set(evt, list);
          },
          reset: vi.fn(),
          destroy: destroySpy,
          getTracksFor: (type) => (type === "audio" ? [audioTrack0, audioTrack1] : []),
          getCurrentTrackFor: () => audioTrack0,
          setCurrentTrack: setTrackSpy,
          enableText: enableTextSpy,
          getBitrateInfoListFor: () => [
            { bitrate: 2_200_000, width: 1680, height: 750 },
            { bitrate: 4_500_000, width: 1920, height: 1080 },
          ],
          getQualityFor: () => 0,
          getAverageThroughput: () => 18_000,
          duration: () => 734,
        }),
      }),
    };

    const emit = (evt: string, payload: Record<string, unknown> = {}) => {
      for (const cb of listeners.get(evt) ?? []) {
        cb(payload);
      }
    };

    const view = await renderRsg(
      () => (
        <video
          id="dash-player"
          width={1280}
          height={720}
          control="play"
          timedMetaDataSelectionKeys={["*"]}
          notificationInterval={0}
          content={<contentNode url="https://example.invalid/manifest.mpd" streamFormat="dash" />}
        />
      ),
      {
        videoAdapters: [createDashJsAdapter({ dashjs: mockDashJs })],
      }
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(initSpy).toHaveBeenCalledTimes(1);
    const handle = view.getVideo("dash-player")!;
    expect(handle.getSnapshot().activeAdapter).toBe("dash.js");

    emit("streamInitialized");
    expect(handle.getSnapshot().duration).toBe(734);
    expect(handle.getSnapshot().availableAudioTracks).toHaveLength(2);
    expect(handle.getSnapshot().currentAudioTrack).toBe("dash/a~AAC~en~a0");

    emit("qualityChangeRendered", { mediaType: "video", newQuality: 1 });
    expect(handle.getSnapshot().streamingSegment).toMatchObject({
      segBitrateBps: 4_500_000,
      width: 1920,
      height: 1080,
      segTypeStr: "video",
    });

    emit("eventModeOnStart", {
      event: {
        id: 99,
        calculatedPresentationTime: 120.5,
        eventStream: { schemeIdUri: "urn:scte:scte35:2013:bin" },
        messageData: "SCTE35_SPLICE",
      },
    });
    expect(handle.getSnapshot().timedMetaData).toEqual({
      "urn:scte:scte35:2013:bin": "SCTE35_SPLICE",
      id: 99,
      position: 120.5,
    });

    handle.selectAudioTrack("dash/a~EAC3~fr~a1");
    expect(setTrackSpy).toHaveBeenCalledWith(audioTrack1);

    handle.setCaptionMode("On");
    expect(enableTextSpy).toHaveBeenCalledWith(true);

    view.unmount();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });
});

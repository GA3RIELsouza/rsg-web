import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountRsgApp } from "../src/index";

describe("Video preview surface (non-DRM)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders a visual Video surface with HTMLVideoElement, placeholder overlay, and control/seek/duration lifecycle", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [control, setControl] = createSignal("none");
    const [seek, setSeek] = createSignal<number | undefined>(undefined);
    const [mute, setMute] = createSignal(false);
    const [enableUI, setEnableUI] = createSignal(true);

    const states: string[] = [];
    const positions: number[] = [];
    const durations: number[] = [];

    const mounted = mountRsgApp(
      () => (
        <group>
          <video
            id="player"
            width={640}
            height={360}
            control={control()}
            seek={seek()}
            mute={mute()}
            loop={true}
            enableUI={enableUI()}
            notificationInterval={0}
            content={
              <contentNode
                url="https://example.invalid/sample.mp4"
                streamFormat="mp4"
                title="Clean-Room Demo Clip"
                length={180}
              />
            }
            onState={(s: string) => states.push(s)}
            onPosition={(p: number) => positions.push(p)}
            onDuration={(d: number) => durations.push(d)}
          />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const el = container.querySelector('[data-rsg-id="player"]') as HTMLElement;
    const videoEl = el.querySelector("[data-rsg-video-element]") as HTMLVideoElement;
    const placeholder = el.querySelector("[data-rsg-video-placeholder]") as HTMLElement;
    const uiBar = el.querySelector("[data-rsg-video-ui]") as HTMLElement;

    expect(el).not.toBeNull();
    expect(el.style.width).toBe("640px");
    expect(el.style.height).toBe("360px");
    expect(videoEl).not.toBeNull();
    expect(videoEl.loop).toBe(true);
    expect(videoEl.muted).toBe(false);
    expect(placeholder).not.toBeNull();
    expect(el.dataset.rsgVideoMode).toBe("placeholder");
    expect(el.querySelector("[data-rsg-video-title]")?.textContent).toBe("Clean-Room Demo Clip");
    expect(el.querySelector("[data-rsg-video-format]")?.textContent).toBe("MP4");
    expect(uiBar.style.display).toBe("flex");
    expect(durations).toContain(180);

    // Prebuffer -> buffering.
    setControl("prebuffer");
    await mounted.awaitTransaction();
    expect(states[states.length - 1]).toBe("buffering");

    // Play -> buffering -> playing, emits initial position 0.
    setControl("play");
    await mounted.awaitTransaction();
    expect(states).toContain("playing");
    expect(el.dataset.rsgVideoState).toBe("playing");
    expect(positions).toContain(0);

    // Seek to 45 seconds -> dispatches position 45 and updates timecode/progress.
    setSeek(45);
    await mounted.awaitTransaction();
    expect(positions[positions.length - 1]).toBe(45);
    expect(el.querySelector("[data-rsg-video-timecode]")?.textContent).toBe("00:45 / 03:00");
    expect((el.querySelector("[data-rsg-video-progress]") as HTMLElement).style.width).toBe(
      "25.0%"
    );

    // Pause -> Resume -> Stop.
    setControl("pause");
    await mounted.awaitTransaction();
    expect(states[states.length - 1]).toBe("paused");

    setControl("resume");
    await mounted.awaitTransaction();
    expect(states[states.length - 1]).toBe("playing");

    setControl("stop");
    await mounted.awaitTransaction();
    expect(states[states.length - 1]).toBe("stopped");
    expect(el.dataset.rsgVideoState).toBe("stopped");

    // Mute and enableUI=false updates.
    setMute(true);
    setEnableUI(false);
    await mounted.awaitTransaction();
    expect(videoEl.muted).toBe(true);
    expect((el.querySelector("[data-rsg-video-muted]") as HTMLElement).style.display).toBe(
      "inline-block"
    );
    expect(uiBar.style.display).toBe("none");

    mounted.dispose();
  });

  it("supports child contentNode, full-stage default dimensions, error on missing URL, and strict non-DRM placeholder mode", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const onEmptyState = vi.fn();
    const [emptyControl, setEmptyControl] = createSignal("none");

    const mounted = mountRsgApp(
      () => (
        <group>
          <video id="full-video" notificationInterval={0}>
            <contentNode
              url="https://example.invalid/protected.m3u8"
              streamFormat="hls"
              title="Protected Stream"
              encodingType="PlayReadyLicenseAcquisitionUrl"
            />
          </video>
          <video
            id="empty-video"
            width={400}
            height={225}
            control={emptyControl()}
            onState={onEmptyState}
          />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const fullEl = container.querySelector('[data-rsg-id="full-video"]') as HTMLElement;
    const fullVideoEl = fullEl.querySelector("[data-rsg-video-element]") as HTMLVideoElement;

    // Default width=0/height=0 fills the 1920x1080 stage.
    expect(fullEl.style.width).toBe("1920px");
    expect(fullEl.style.height).toBe("1080px");
    // DRM metadata forces clean-room placeholder mode without attaching a native src.
    expect(fullEl.dataset.rsgVideoMode).toBe("placeholder");
    expect(fullVideoEl.getAttribute("src")).toBeNull();
    expect(fullEl.querySelector("[data-rsg-video-format]")?.textContent).toBe("NON-DRM PREVIEW");
    expect(fullEl.querySelector("[data-rsg-video-title]")?.textContent).toBe("Protected Stream");

    // Playing a video with no content URL emits "error".
    setEmptyControl("play");
    await mounted.awaitTransaction();
    expect(onEmptyState).toHaveBeenCalledWith("error");

    mounted.dispose();
  });

  it("records runtimeFields on HostNode for ECP inspection even when fields are unobserved", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [seek, setSeek] = createSignal<number | undefined>(undefined);

    const mounted = mountRsgApp(
      () => (
        <group>
          <video id="unobserved-video" width={640} height={360} control="play" seek={seek()} notificationInterval={0}>
            <contentNode
              url="https://example.invalid/sample.m3u8"
              streamFormat="hls"
              title="Unobserved Sample"
              length={120}
            />
          </video>
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const videoNode = mounted.host.findNodeById("unobserved-video");
    expect(videoNode?.runtimeFields?.state).toBe("playing");
    expect(videoNode?.runtimeFields?.duration).toBe(120);

    setSeek(30);
    await mounted.awaitTransaction();
    expect(videoNode?.runtimeFields?.position).toBe(30);

    mounted.dispose();
  });
});

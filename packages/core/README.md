# @rsg-web/core

Clean-room browser DOM renderer and local UI preview harness for **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/*` `2.20.0`).

## Features

- **SceneGraph DOM Host (`mountRsgApp`, `createDomTreeHost`)**: Implements `TreeManipulationApi` with transaction `preCommit` batching, commit/batch stats (`host.getStats()`), `NodeFieldChangeEvent` dispatch, dynamic `1920×1080` FHD / `1280×720` HD scaled TV stage (`stage.setResolution`), and DevTools-friendly `data-rsg-node` / `data-rsg-id` attributes.
- **Core Primitives & Native Controls**: `group`, `rectangle`, `poster` (`loadDisplayMode`, `blendColor`, `onLoadStatus`), `effect` (4-corner `borderRadius`, non-clipping outer borders, `linear` & `radial` gradients), `font` (dynamic `@font-face` loading, `StageOptions.fontFamily` override, integer size truncation), `busySpinner` / `blendedBusySpinner`, `scrollableText`, native lists & grids (`rowList`, `zoomRowList`, `markupList`, `markupGrid`, `posterGrid`, `labelList`, `checkList`, `radioButtonList`, `timeGrid`, `targetGroup`, `targetList`, `targetSet`), native controls & panels (`button`, `buttonGroup`, `overhang`, `panelSet`, `panel`, `listPanel`, `managedListPanel`, `animatedImage`), native inline keyboards & voice input (`dynamicKeyboard`, `dynamicMiniKeyboard`, `dynamicPinPad`, `dynamicKeyGrid`, `customKeyboard` `.keyboard.json` KDF, `voiceTextEditBox`), and complete accessible dialog overlays (`StandardDialog`, `StandardKeyboardDialog`, `StandardPinPadDialog`, `StandardProgressDialog`, legacy `Dialog`, and all `stdDlg*` areas/items).
- **Non-DRM Media & Streaming Harness**: `<Video>` and `<Audio>` + `<contentNode>` with full Roku OS 16.0.4 streaming telemetry (`errorCode`, `errorMsg`, `errorStr`, `bufferingStatus`, `streamingSegment`, `downloadedSegment`, audio/subtitle tracks, `captionMode`, `timedMetaData`, `streamInfo`, `playbackSpeed` trick-play, playlists, `clipStart`/`clipEnd`), `<SoundEffect>`, `bifDisplay`, `trickPlayBar`, `progressBar`, deterministic test handles (`getVideoTestHandle` / `getAudioTestHandle`), and opt-in `createHlsJsAdapter` / `createDashJsAdapter` playback adapters.
- **High-Fidelity Text Layout**: Aligned with `@roku-sdk/text-layout` for `<Label>` (`wrap`, `numLines`, `maxLines`, `lineSpacing`, `ellipsizeOnBoundary`, `wordBreakChars`, `leadingEllipsis`, `ellipsisText`, `truncateOnDelimiter`, `monospacedDigits`, `onIsTextEllipsized`, `onWrappedLines`), `<MultiStyleLabel>` (safe `drawingStyles` markup parsing, per-span typography & wrapping), `<SimpleLabel>` origin positioning, and clean-room Unicode fallbacks for `@roku-sdk/components/glyphs`.
- **Layout, Motion & Native Focus/ChannelStore**: `LayoutGroup`, `MaskGroup`, `BoundingTracker`, SceneGraph `Animation` / `SequentialAnimation` / `ParallelAnimation` + Float/Vector2D/Color (HSV) interpolators, custom tween controllers (`gridTween`, `floatTween`, `tweenFloat`, `gridEngineScaleTween`, `slideshowTween`) for `@roku-sdk/flex-grid` and `@roku-sdk/slideshow`, native SceneGraph focus/key routing (`<key-handler>`, `<focusable>`, `<focusable-group>`), and the command-driven `<ChannelStore>` (`<channelStoreExt>`) node controller with programmable fixtures.
- **Keyboard Focus Bridge, Dev HUD Debugging Suite & All 16 Runtime Shims**: `createKeyboardFocusBridge` (`handledKeys`, `focusActive`, modal pause, `ignoreEditableTargets` input safety, realistic `KeyboardEvent.repeat` D-pad hold handling with `DEFAULT_REPEATABLE_KEYS` / `allowRepeat` / `repeatableKeys`, `onKeyAttempt` stream), clean-room stage screenshot capture (`captureStageScreenshot`, `downloadStageScreenshot`), clean-room shims for all 16 `@roku-sdk/interfaces` runtime singletons (`Registry`, `DeviceInfo` with system event handlers, `AppInfo` with `manifest` parsing, `Input`, `LaunchConfig`, `SignalBeacon`, `AppManager`, `ChannelStore`, `FontMeasureApi`, `LifecycleAPI`, `AppMemoryMonitor`, `AudioGuide` & `TextToSpeech`, virtual `FileSystem`, `ComponentLibraryFactory`, `CEC`, `HdmiStatus`, plus `LoggerAPI`, `Perfetto`, and `hasFeature`), opt-in strict Roku OS 16.0.4 firmware `fetch` mode (`installFirmwareFetch`), structured `:8085` dev-console log capture (`getDevConsoleLogs`), in-stage `ErrorBoundary` Error Overlay, structured runtime diagnostics (`host.getDiagnostics()`, `host.onDiagnosticsChange()`), and tabbed collapsible `F12` Dev HUD (`attachDevHud`) featuring a press-and-hold D-pad virtual remote, keyboard shortcut cheat sheet, **Deep-Link & Input** tester, **System Events** & **ChannelStore** panels, toggleable `90%` / `93%` TV safe-area guides, one-click **Save PNG**, **Inspector** (live tree search/filter, `runtimeFields`, toggle `visible`, copy path, click-to-inspect picker), **Focus**, **Registry**, **Diagnostics** (warning badges + click-to-inspect), `1080p` ↔ `720p` resolution switcher, focus-bounds overlay, device profile presets, HMR state persistence, and live commit counter.
- **Consumer Testing Utilities (`@rsg-web/core/testing`)**: Zero-boilerplate Vitest (`happy-dom` and Browser Mode) helpers (`renderRsg`, `pressRemoteKey`, `findByRsgId`, `queryByRsgId`, `findByRsgText`, `queryByRsgText`, `findAllByRsgText`, `queryAllByRsgText`, `waitForTransaction`, `waitFor`, `waitForElementToBeRemoved`, `installFakeClock` / `advanceTime` / `advanceAnimationFrames`, `installFirmwareFetch` / `restoreFirmwareFetch` opt-in strict Roku OS 16.0.4 firmware `fetch` parity mode, `seedRegistry`, `mockChannelStore`, `triggerLifecycleSuspend` / `Resume`, `dispatchDeviceEvent`, `getRecordedBeacons` / `expectBeacon`, `getAudioGuideUtterances`, `getDevConsoleLogs`, and `cleanupRsg` with automatic Registry + singleton + fetch isolation).
- **Headless Native Hermes Host (`@rsg-web/core/hermes`)**: Hardware-validated Roku OS 16.0.4 Hermes 0.12.0 / HBC v96 global boundary profile (`ROKU_OS_16_HERMES_PROFILE`) and self-contained headless `TreeManipulationApi` + `globalThis.roku` prelude (`generateHeadlessHermesHostPrelude`, `parseHeadlessHermesReport`) for running RSG 2.0 apps inside the native desktop `hermes` binary in PC/CI.

## Usage

Import `@rsg-web/core/shims` first in your browser entry file before any `@roku-sdk/*` imports:

```tsx
import "@rsg-web/core/shims";

import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";
import { App } from "./App";

const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
const [focusActive, setFocusActive] = createSignal(true);
let handledKeys: Record<string, boolean> | undefined;

const bridge = createKeyboardFocusBridge({
  onKeyEvent: setKeyEvent,
  isFocusActive: () => focusActive(),
  getHandledKeys: () => handledKeys,
});
bridge.attach(window);

mountRsgApp(
  () => (
    <App
      keyEvent={keyEvent()}
      focusActive={focusActive()}
      setHandledKeys={(keys) => {
        handledKeys = keys;
      }}
    />
  ),
  {
    container: document.getElementById("app")!,
    onModalOpenChange: (isOpen) => setFocusActive(!isOpen),
    hud: { focusBridge: bridge },
  }
);
```

### Testing Utilities (`@rsg-web/core/testing`)

```tsx
import { RemoteKey } from "@roku-sdk/interfaces";
import { cleanupRsg, pressRemoteKey, renderRsg } from "@rsg-web/core/testing";
import { afterEach, expect, it } from "vitest";
import { App } from "./App";

afterEach(cleanupRsg);

it("navigates and selects an item", async () => {
  const view = await renderRsg((ctx) => (
    <App
      keyEvent={ctx.keyEvent()}
      focusActive={ctx.focusActive()}
      setHandledKeys={ctx.setHandledKeys}
    />
  ));

  await pressRemoteKey(view, RemoteKey.Right);
  await view.pressKey(RemoteKey.Select);
  expect(view.findByText("Last selected: Browse").dataset.rsgId).toBe("status");
});
```

## License

MIT

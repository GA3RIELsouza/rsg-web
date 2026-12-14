# @rsg-web/core

Clean-room browser DOM renderer and local UI preview harness for **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/*` `2.20.0`).

## Features

- **SceneGraph DOM Host (`mountRsgApp`, `createDomTreeHost`)**: Implements `TreeManipulationApi` with transaction `preCommit` batching, commit/batch stats (`host.getStats()`), `NodeFieldChangeEvent` dispatch, dynamic `1920×1080` FHD / `1280×720` HD scaled TV stage (`stage.setResolution`), and DevTools-friendly `data-rsg-node` / `data-rsg-id` attributes.
- **Core Primitives**: `group`, `rectangle`, `poster` (`loadDisplayMode`, `blendColor`, `onLoadStatus`), `effect` (4-corner `borderRadius`, non-clipping outer borders, `linear` & `radial` gradients), `font` (dynamic `@font-face` loading, `StageOptions.fontFamily` override, integer size truncation), `busySpinner` / `blendedBusySpinner`, `scrollableText`, non-DRM `video` preview surface (`HTMLVideoElement` + clean-room placeholder), `audio` + `contentNode`, and `StandardDialog` / `StandardKeyboardDialog` overlays.
- **High-Fidelity Text Layout**: Aligned with `@roku-sdk/text-layout` for `<Label>` (`wrap`, `numLines`, `maxLines`, `lineSpacing`, `ellipsizeOnBoundary`, `wordBreakChars`, `leadingEllipsis`, `ellipsisText`, `truncateOnDelimiter`, `monospacedDigits`, `onIsTextEllipsized`, `onWrappedLines`), `<MultiStyleLabel>` (safe `drawingStyles` markup parsing, per-span typography & wrapping), `<SimpleLabel>` origin positioning, and clean-room Unicode fallbacks for `@roku-sdk/components/glyphs`.
- **Layout & Motion**: `LayoutGroup`, `MaskGroup`, `BoundingTracker`, SceneGraph `Animation` / `SequentialAnimation` / `ParallelAnimation` + Float/Vector2D/Color (HSV) interpolators, plus custom tween controllers (`gridTween`, `floatTween`, `tweenFloat`, `gridEngineScaleTween`, `slideshowTween`) for `@roku-sdk/flex-grid` and `@roku-sdk/slideshow`.
- **Keyboard Focus Bridge, Dev HUD Debugging Suite & Runtime Shims**: `createKeyboardFocusBridge` (`handledKeys`, `focusActive`, modal pause, `ignoreEditableTargets` input safety, realistic `KeyboardEvent.repeat` D-pad hold handling with `DEFAULT_REPEATABLE_KEYS` / `allowRepeat` / `repeatableKeys`, `onKeyAttempt` stream), clean-room stage screenshot capture (`captureStageScreenshot`, `downloadStageScreenshot`), `Registry` (`localStorage` + `getRuntimeRegistry()`), `DeviceInfo` (with live resolution change notifications), `AppInfo` (with `manifest` parsing), `Input`, `LaunchConfig`, `SignalBeacon`, `AppManager`, `ChannelStore`, `LoggerAPI`, `Perfetto`, in-stage `ErrorBoundary` Error Overlay, structured runtime diagnostics (`host.getDiagnostics()`, `host.onDiagnosticsChange()`, capturing unimplemented SceneGraph tags, failed `<Poster>` image loads, failed `<Font>` loads, and unsupported runtime singletons), and tabbed collapsible `F12` Dev HUD (`attachDevHud`) featuring a press-and-hold D-pad virtual remote, collapsible keyboard shortcut cheat sheet, collapsible **Deep-Link & Input** tester (`Send Launch` / `Send Input`), toggleable `90%` Title-Safe / `93%` Action-Safe TV overscan guides, one-click **Save PNG** screenshot, **Inspector** (live tree search/filter, `runtimeFields` readout, toggle `visible`, copy node path, click-to-inspect node picker), **Focus** (live `focusActive`, `handledKeys`, clickable ancestor chain, timestamped key-event stream), **Registry** (browse, live-edit, add/delete/clear entries), **Diagnostics** (live warning count badges on the tab and collapsed HUD pill, category filters, optional console logging, and click-to-inspect navigation to offending nodes), `1080p` ↔ `720p` resolution switcher, focus-bounds overlay, device profile presets, HMR state persistence, and live transaction commit counter.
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

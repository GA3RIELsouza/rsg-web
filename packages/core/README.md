# @rsg-web/core

Clean-room browser DOM renderer and local UI preview harness for **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/*` `2.20.0`).

## Features

- **SceneGraph DOM Host (`mountRsgApp`, `createDomTreeHost`)**: Implements `TreeManipulationApi` with transaction `preCommit` batching, commit/batch stats (`host.getStats()`), `NodeFieldChangeEvent` dispatch, dynamic `1920×1080` FHD / `1280×720` HD scaled TV stage (`stage.setResolution`), and DevTools-friendly `data-rsg-node` / `data-rsg-id` attributes.
- **Core Primitives**: `group`, `rectangle`, `poster` (`loadDisplayMode`, `blendColor`, `onLoadStatus`), `effect` (4-corner `borderRadius`, non-clipping outer borders, `linear` & `radial` gradients), `font` (dynamic `@font-face` loading, `StageOptions.fontFamily` override, integer size truncation), `busySpinner` / `blendedBusySpinner`, `scrollableText`, non-DRM `video` preview surface (`HTMLVideoElement` + clean-room placeholder), `audio` + `contentNode`, and `StandardDialog` / `StandardKeyboardDialog` overlays.
- **High-Fidelity Text Layout**: Aligned with `@roku-sdk/text-layout` for `<Label>` (`wrap`, `numLines`, `maxLines`, `lineSpacing`, `ellipsizeOnBoundary`, `wordBreakChars`, `leadingEllipsis`, `ellipsisText`, `truncateOnDelimiter`, `monospacedDigits`, `onIsTextEllipsized`, `onWrappedLines`), `<MultiStyleLabel>` (safe `drawingStyles` markup parsing, per-span typography & wrapping), `<SimpleLabel>` origin positioning, and clean-room Unicode fallbacks for `@roku-sdk/components/glyphs`.
- **Layout & Motion**: `LayoutGroup`, `MaskGroup`, `BoundingTracker`, SceneGraph `Animation` / `SequentialAnimation` / `ParallelAnimation` + Float/Vector2D/Color (HSV) interpolators, plus custom tween controllers (`gridTween`, `floatTween`, `tweenFloat`, `gridEngineScaleTween`, `slideshowTween`) for `@roku-sdk/flex-grid` and `@roku-sdk/slideshow`.
- **Keyboard Focus Bridge, Dev HUD & Runtime Shims**: `createKeyboardFocusBridge` (`handledKeys`, `focusActive`, modal pause), `Registry` (`localStorage`), `DeviceInfo` (with live resolution change notifications), `AppInfo`, `LoggerAPI`, `Perfetto`, and collapsible `F12` Dev HUD / Inspector (`attachDevHud`) featuring a virtual remote, click-to-inspect stage node picker, `1080p` ↔ `720p` resolution switcher, focus-bounds overlay, device profile presets, and live transaction commit counter.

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

## License

MIT

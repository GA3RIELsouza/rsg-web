import "./runtime/autoInstall";

export {
  adaptAnchorNodeToComponent,
  isAnchorNodeTuple,
  resolvePreviewEntryComponent,
  type AdaptAnchorNodeOptions,
  type AnchorNodeDescriptorLike,
  type AnchorNodeFieldDefaultFn,
  type AnchorNodeImplementationLike,
  type AnchorNodeTupleLike,
  type PreviewRootComponent,
  type PreviewRootProps,
} from "./anchorNode";
export {
  createAnimationController,
  interpolateColorHsv,
  type AnimatableNode,
  type AnimationController,
  type AnimationHostCallbacks,
} from "./animation";
export { resolveAssetUrl } from "./assets";
export { createAudioController, type AudioController, type AudioLikeNode } from "./audio";
export {
  cleanupBoundingTracker,
  measureBoundingTrackerRect,
  syncBoundingTracker,
  type BoundingTrackerContext,
} from "./boundingTracker";
export { syncBusySpinnerNode } from "./busySpinner";
export {
  applyHudStateToMountOptions,
  captureHudState,
  DEFAULT_HMR_HUD_STATE_KEY,
  mountRsgApp,
  mountRsgAppWithHmr,
  type HmrHotContext,
  type MountedRsgApp,
  type MountErrorOverlayOptions,
  type MountHudOptions,
  type MountRsgAppHmrOptions,
  type MountRsgAppOptions,
} from "./bootstrap";
export { parseRsgColor } from "./color";
export {
  createDiagnosticsCollector,
  type DiagnosticsCollector,
  type DiagnosticsOptions,
  type RuntimeDiagnostic,
  type RuntimeDiagnosticCategory,
  type RuntimeDiagnosticInput,
  type RuntimeDiagnosticSeverity,
} from "./diagnostics";
export {
  createDialogManager,
  type DialogManager,
  type DialogManagerOptions,
  type DialogTreeNode,
} from "./dialog";
export { applyEffectStyles, type EffectProps } from "./effect";
export {
  createErrorOverlay,
  normalizeOverlayError,
  type ErrorOverlayHandle,
  type ErrorOverlayOptions,
} from "./errorOverlay";
export {
  DEFAULT_SYSTEM_FONT_FAMILY,
  registerFontFace,
  resolveFontProp,
  resolveSimpleLabelFont,
  type FontLoadErrorHandler,
  type ResolvedFontStyle,
} from "./fonts";
export {
  attachDevHud,
  DEFAULT_DEVICE_PROFILES,
  type DevHudHandle,
  type DevHudOptions,
  type DevHudResolution,
  type DevHudStateSnapshot,
  type DevHudTab,
  type DeviceProfilePreset,
  type StageResolutionPreset,
} from "./hud";
export {
  createKeyboardFocusBridge,
  DEFAULT_KEY_MAP,
  DEFAULT_REPEATABLE_KEYS,
  type KeyboardBridgeEventOutcome,
  type KeyboardBridgeEventRecord,
  type KeyboardBridgeEventSource,
  type KeyboardDispatchOptions,
  type KeyboardFocusBridge,
  type KeyboardFocusBridgeOptions,
} from "./input/focusBridge";
export { createStringInterner } from "./interner";
export {
  cleanupLayoutGroup,
  measureNodeInParent,
  measureNodeInStage,
  measureNodeLocalBounds,
  syncLayoutGroup,
  type BoundingRect,
} from "./layoutGroup";
export { cleanupMaskGroup, isOpenGlGraphicsPlatform, syncMaskGroup } from "./maskGroup";
export {
  cleanupMultiStyleLabelState,
  computeMultiStyleLayout,
  parseMultiStyleMarkup,
  syncMultiStyleLabelDom,
  type MultiStyleDrawingStyle,
  type MultiStyleLayoutResult,
  type MultiStyleLine,
  type ParsedStyleSegment,
  type StyledTextRun,
} from "./multiStyleLabel";
export {
  cleanupHostNode,
  createHostNode,
  isKnownNodeTag,
  isMetadataTag,
  KNOWN_NODE_TAGS,
  KNOWN_VISUAL_NODE_TAGS,
  METADATA_NODE_TAGS,
  syncNodeStyles,
  syncNodeTransform,
  type HostNode,
  type HostPropValue,
  type SyncNodeContext,
} from "./nodes";
export {
  syncPosterNode,
  type PosterAssetErrorHandler,
  type PosterAssetErrorInfo,
  type PosterLikeNode,
} from "./poster";
export {
  dispatchRuntimeInput,
  dispatchRuntimeLaunchParams,
  dispatchRuntimeVoiceInput,
  getLastVoiceInputStatus,
  getRuntimeAppInfo,
  getRuntimeDeviceInfo,
  getRuntimeRegistry,
  installRuntimeShims,
  subscribeUnsupportedSingletons,
  updateRuntimeDeviceInfo,
  updateRuntimeResolution,
  type RuntimeAppManager,
  type RuntimeChannelStore,
  type RuntimeChannelStoreOrderResult,
  type RuntimeDeviceInfo,
  type RuntimeDisplaySize,
  type RuntimeShimOptions,
  type UnsupportedSingletonEvent,
  type UnsupportedSingletonListener,
} from "./runtime/shims";
export {
  captureStageScreenshot,
  downloadStageScreenshot,
  type StageScreenshotDownloadOptions,
  type StageScreenshotDownloadResult,
  type StageScreenshotFormat,
  type StageScreenshotOptions,
  type StageScreenshotResult,
} from "./screenshot";
export {
  cleanupScrollableTextNode,
  getScrollableTextState,
  scrollScrollableTextBy,
  setScrollableTextOffset,
  syncScrollableTextNode,
} from "./scrollableText";
export { stopScrollingLabel, syncScrollingLabel } from "./scrollingLabel";
export {
  cleanupLabelState,
  computeLabelLayout,
  createTextMeasurer,
  estimateTextWidth,
  normalizeEllipsizeOnBoundary,
  syncLabelLayoutDom,
  type LabelLayoutResult,
  type TextMeasurer,
} from "./textLayout";
export {
  createStage,
  DEFAULT_STAGE_HEIGHT,
  DEFAULT_STAGE_WIDTH,
  HD_STAGE_HEIGHT,
  HD_STAGE_WIDTH,
  type StageHandle,
  type StageOptions,
} from "./stage";
export { createBrowserTransactionApi, type BrowserTransactionApi } from "./transaction";
export {
  createDomTreeHost,
  type DomTreeHost,
  type DomTreeHostOptions,
  type DomTreeHostStats,
} from "./treeApi";
export {
  createTweenController,
  TWEEN_NODE_TAGS,
  type TweenController,
  type TweenHostCallbacks,
} from "./tweens";
export {
  createVideoController,
  type VideoController,
  type VideoFieldDispatcher,
  type VideoPlaybackState,
} from "./video";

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
  CHANNEL_STORE_TAGS,
  createChannelStoreController,
  createSampleChannelStoreCatalog,
  isChannelStoreTag,
  type ChannelStoreChannelCred,
  type ChannelStoreCommand,
  type ChannelStoreController,
  type ChannelStoreDeviceAttestationToken,
  type ChannelStoreFieldDispatcher,
  type ChannelStoreFixtures,
  type ChannelStoreListener,
  type ChannelStoreLogEntry,
  type ChannelStoreOrderHandlerResult,
  type ChannelStoreOrderItem,
  type ChannelStoreOrderStatus,
  type ChannelStorePartnerOrder,
  type ChannelStoreProduct,
  type ChannelStorePurchase,
  type ChannelStorePurchasesStatus,
  type ChannelStoreRequest,
  type ChannelStoreRequestStatusEvent,
  type ChannelStoreStateSnapshot,
  type ChannelStoreStoreCredStatus,
  type ChannelStoreUserData,
  type ChannelStoreUserRegionData,
} from "./channelStore";
export {
  CONTROL_AND_PANEL_VISUAL_TAGS,
  createControlsAndPanelsController,
  isControlOrPanelTag,
  isPanelTag,
  LIST_PANEL_TAGS,
  PANEL_TAGS,
  type ControlPanelFieldDispatcher,
  type ControlsAndPanelsController,
  type ControlsAndPanelsControllerOptions,
} from "./controlsAndPanels";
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
  createSceneGraphFocusEngine,
  FOCUSABLE_GROUP_TAGS,
  FOCUSABLE_TAGS,
  isFocusableGroupNode,
  isFocusableNode,
  isKeyHandlerNode,
  KEY_HANDLER_TAGS,
  type SceneGraphFocusEngine,
  type SceneGraphFocusEngineOptions,
  type SceneGraphKeyDispatchResult,
} from "./focusEngine";
export {
  DEFAULT_SYSTEM_FONT_FAMILY,
  registerFontFace,
  resolveFontProp,
  resolveSimpleLabelFont,
  waitForFontReady,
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
  type SceneGraphKeyHost,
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
export {
  ARRAY_GRID_SUBTYPE_TAGS,
  createListsAndGridsController,
  isArrayGridTag,
  isListOrGridTag,
  LIST_AND_GRID_VISUAL_TAGS,
  type ListGridFieldDispatcher,
  type ListsAndGridsController,
  type ListsAndGridsControllerOptions,
} from "./listsAndGrids";
export { cleanupMaskGroup, isOpenGlGraphicsPlatform, syncMaskGroup } from "./maskGroup";
export {
  createMediaHelpersController,
  isMediaHelperTag,
  isMediaHelperVisualTag,
  MEDIA_HELPER_ALL_TAGS,
  MEDIA_HELPER_VISUAL_TAGS,
  type MediaHelperFieldDispatcher,
  type MediaHelpersController,
  type MediaHelpersControllerOptions,
  type SoundEffectLoadStatus,
  type SoundEffectState,
} from "./mediaHelpers";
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
  registerFontMeasureHost,
  type FontMeasureHostContext,
} from "./runtime/fontMeasure";
export {
  clearRecordedBeacons,
  clearSpeechLog,
  dispatchRuntimeCecStatus,
  dispatchRuntimeHdmiAllmStatus,
  dispatchRuntimeHdmiStatus,
  dispatchRuntimeInput,
  dispatchRuntimeInternetStatus,
  dispatchRuntimeLaunchParams,
  dispatchRuntimeLinkStatus,
  dispatchRuntimeLowGeneralMemory,
  dispatchRuntimeMemoryWarning,
  dispatchRuntimeResume,
  dispatchRuntimeScreensaverExited,
  dispatchRuntimeStorageDeviceChange,
  dispatchRuntimeSuspend,
  dispatchRuntimeVoiceInput,
  getLastVoiceInputStatus,
  getRecordedBeacons,
  getRuntimeAppInfo,
  getRuntimeDeviceInfo,
  getRuntimeFileSystem,
  getRuntimeLifecycleState,
  getRuntimeRegistry,
  getRuntimeSystemEventState,
  getSpeechLog,
  installRuntimeShims,
  LOG_LEVEL,
  MEMORY_LEVEL,
  setRuntimeTtsEnabled,
  subscribeRuntimeLifecycle,
  subscribeRuntimeSystemEvents,
  subscribeSignalBeacons,
  subscribeSpeechLog,
  subscribeUnsupportedSingletons,
  UI_RESOLUTION_NAME,
  updateRuntimeDeviceInfo,
  updateRuntimeHdmiStatus,
  updateRuntimeMemoryProfile,
  updateRuntimeResolution,
  type RuntimeAppManager,
  type RuntimeChannelStore,
  type RuntimeChannelStoreOrderResult,
  type RuntimeComponentLibraryConfig,
  type RuntimeDeviceInfo,
  type RuntimeDisplaySize,
  type RuntimeHdmiStatusConfig,
  type RuntimeLifecycleState,
  type RuntimeMemoryProfile,
  type RuntimeShimOptions,
  type RuntimeSystemEventState,
  type SignalBeaconListener,
  type SignalBeaconRecord,
  type SpeechLogEntry,
  type SpeechLogListener,
  type SpeechShimOptions,
  type UnsupportedSingletonEvent,
  type UnsupportedSingletonListener,
  type VirtualFileSystemHandle,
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

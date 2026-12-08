import "./runtime/autoInstall";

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
export {
  mountRsgApp,
  type MountedRsgApp,
  type MountHudOptions,
  type MountRsgAppOptions,
} from "./bootstrap";
export { parseRsgColor } from "./color";
export {
  createDialogManager,
  type DialogManager,
  type DialogManagerOptions,
  type DialogTreeNode,
} from "./dialog";
export { applyEffectStyles, type EffectProps } from "./effect";
export {
  registerFontFace,
  resolveFontProp,
  resolveSimpleLabelFont,
  type ResolvedFontStyle,
} from "./fonts";
export {
  attachDevHud,
  DEFAULT_DEVICE_PROFILES,
  type DevHudHandle,
  type DevHudOptions,
  type DeviceProfilePreset,
} from "./hud";
export {
  createKeyboardFocusBridge,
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
  cleanupHostNode,
  createHostNode,
  isMetadataTag,
  METADATA_NODE_TAGS,
  syncNodeStyles,
  syncNodeTransform,
  type HostNode,
  type HostPropValue,
  type SyncNodeContext,
} from "./nodes";
export { syncPosterNode, type PosterLikeNode } from "./poster";
export {
  getRuntimeDeviceInfo,
  installRuntimeShims,
  updateRuntimeDeviceInfo,
  type RuntimeShimOptions,
} from "./runtime/shims";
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
  type StageHandle,
  type StageOptions,
} from "./stage";
export { createBrowserTransactionApi, type BrowserTransactionApi } from "./transaction";
export { createDomTreeHost, type DomTreeHost, type DomTreeHostOptions } from "./treeApi";
export {
  createTweenController,
  TWEEN_NODE_TAGS,
  type TweenController,
  type TweenHostCallbacks,
} from "./tweens";

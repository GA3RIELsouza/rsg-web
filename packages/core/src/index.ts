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
export { mountRsgApp, type MountedRsgApp, type MountRsgAppOptions } from "./bootstrap";
export { parseRsgColor } from "./color";
export {
  createDialogManager,
  type DialogManager,
  type DialogManagerOptions,
  type DialogTreeNode,
} from "./dialog";
export { applyEffectStyles, type EffectProps } from "./effect";
export { registerFontFace, resolveFontProp, type ResolvedFontStyle } from "./fonts";
export {
  createKeyboardFocusBridge,
  type KeyboardFocusBridge,
  type KeyboardFocusBridgeOptions,
} from "./input/focusBridge";
export { createStringInterner } from "./interner";
export {
  cleanupHostNode,
  createHostNode,
  isMetadataTag,
  METADATA_NODE_TAGS,
  syncNodeStyles,
  type HostNode,
  type HostPropValue,
  type SyncNodeContext,
} from "./nodes";
export { syncPosterNode, type PosterLikeNode } from "./poster";
export { installRuntimeShims, type RuntimeShimOptions } from "./runtime/shims";
export { stopScrollingLabel, syncScrollingLabel } from "./scrollingLabel";
export {
  createStage,
  DEFAULT_STAGE_HEIGHT,
  DEFAULT_STAGE_WIDTH,
  type StageHandle,
  type StageOptions,
} from "./stage";
export { createBrowserTransactionApi, type BrowserTransactionApi } from "./transaction";
export { createDomTreeHost, type DomTreeHost, type DomTreeHostOptions } from "./treeApi";

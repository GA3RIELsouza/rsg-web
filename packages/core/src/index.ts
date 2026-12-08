import "./runtime/autoInstall";

export { resolveAssetUrl } from "./assets";
export { mountRsgApp, type MountedRsgApp, type MountRsgAppOptions } from "./bootstrap";
export { parseRsgColor } from "./color";
export {
  createKeyboardFocusBridge,
  type KeyboardFocusBridge,
  type KeyboardFocusBridgeOptions,
} from "./input/focusBridge";
export { createStringInterner } from "./interner";
export {
  createHostNode,
  isMetadataTag,
  METADATA_NODE_TAGS,
  syncNodeStyles,
  type HostNode,
  type HostPropValue,
} from "./nodes";
export { installRuntimeShims, type RuntimeShimOptions } from "./runtime/shims";
export {
  createStage,
  DEFAULT_STAGE_HEIGHT,
  DEFAULT_STAGE_WIDTH,
  type StageHandle,
  type StageOptions,
} from "./stage";
export { createBrowserTransactionApi, type BrowserTransactionApi } from "./transaction";
export { createDomTreeHost, type DomTreeHost } from "./treeApi";

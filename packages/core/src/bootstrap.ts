import "./runtime/autoInstall";

import { registerInternStringApi } from "@roku-sdk/common/string-interner";
import { registerPreCommitHook, registerTransactionApi } from "@roku-sdk/common/transaction";
import type { AnchorNode, DomNode } from "@roku-sdk/interfaces";
import { makeSolidRenderer, type JSX } from "@roku-sdk/solid";
import { provideRenderAnchor } from "@roku-sdk/solid/internal";
import { makeStructuredDataHandler } from "@roku-sdk/ts-core";

import { attachDevHud, type DevHudHandle, type DevHudOptions } from "./hud";
import { createStringInterner } from "./interner";
import {
  installRuntimeShims,
  updateRuntimeResolution,
  type RuntimeShimOptions,
} from "./runtime/shims";
import { createStage, type StageHandle, type StageOptions } from "./stage";
import { createBrowserTransactionApi } from "./transaction";
import { createDomTreeHost, type DomTreeHost } from "./treeApi";

export type MountHudOptions = Omit<DevHudOptions, "stage" | "host">;

export interface MountRsgAppOptions {
  container: HTMLElement;
  stage?: StageOptions;
  runtime?: RuntimeShimOptions;
  pkgBaseUrl?: string;
  onModalOpenChange?: (isOpen: boolean) => void;
  hud?: boolean | MountHudOptions;
}

export interface MountedRsgApp {
  anchorNode: AnchorNode;
  stage: StageHandle;
  host: DomTreeHost;
  hud?: DevHudHandle;
  awaitTransaction: () => Promise<void>;
  isModalOpen: () => boolean;
  dispose: () => void;
}

export function mountRsgApp(
  component: () => DomNode | JSX.Element,
  options: MountRsgAppOptions
): MountedRsgApp {
  installRuntimeShims(options.runtime);

  const transactionApi = createBrowserTransactionApi();
  registerTransactionApi(transactionApi);
  registerInternStringApi(createStringInterner());

  const incomingSDApi = makeStructuredDataHandler();
  const outgoingSDApi = makeStructuredDataHandler();

  const stage = createStage(options.container, options.stage);
  if (
    (options.stage?.width !== undefined || options.stage?.height !== undefined) &&
    options.runtime?.deviceInfo?.videoMode === undefined
  ) {
    updateRuntimeResolution(stage.width, stage.height);
  }
  const host = createDomTreeHost(stage.root, incomingSDApi, outgoingSDApi, {
    stage: stage.stage,
    stageWidth: stage.width,
    stageHeight: stage.height,
    pkgBaseUrl: options.pkgBaseUrl,
    defaultFontFamily: stage.fontFamily,
    onModalOpenChange: options.onModalOpenChange,
  });

  const unsubscribeResolution = stage.onResolutionChange((w, h) => {
    host.setStageSize(w, h);
  });

  const hud = options.hud
    ? attachDevHud({
        stage,
        host,
        ...(typeof options.hud === "object" ? options.hud : {}),
      })
    : undefined;

  let active = true;
  registerPreCommitHook(() => {
    // @roku-sdk/common preCommit hooks cannot be unregistered, so guard after dispose.
    if (active) {
      host.commitTransaction();
    }
  });

  const docFonts = options.container.ownerDocument?.fonts;
  const onFontsLoaded = () => {
    if (active) {
      host.resyncAll();
    }
  };
  if (docFonts) {
    if (docFonts.ready) {
      void docFonts.ready.then(onFontsLoaded);
    }
    if (typeof docFonts.addEventListener === "function") {
      docFonts.addEventListener("loadingdone", onFontsLoaded);
    }
  }

  const solidRenderer = makeSolidRenderer(host.treeManipulationApi, incomingSDApi, outgoingSDApi);
  host.setFieldChangeHandler(solidRenderer.tmFieldChangeHandlerApi);

  const disposeSolid = solidRenderer.renderer.render(
    () =>
      provideRenderAnchor(
        host.anchorNode,
        component as () => JSX.Element
      ) as unknown as DomNode,
    host.anchorNode
  );

  return {
    anchorNode: host.anchorNode,
    stage,
    host,
    hud,
    awaitTransaction: transactionApi.awaitTransaction,
    isModalOpen: () => host.isModalOpen(),
    dispose: () => {
      if (!active) {
        return;
      }
      active = false;
      if (docFonts && typeof docFonts.removeEventListener === "function") {
        docFonts.removeEventListener("loadingdone", onFontsLoaded);
      }
      hud?.destroy();
      unsubscribeResolution();
      disposeSolid();
      host.dispose();
      stage.destroy();
    },
  };
}

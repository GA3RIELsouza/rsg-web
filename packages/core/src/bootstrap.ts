import "./runtime/autoInstall";

import { registerInternStringApi } from "@roku-sdk/common/string-interner";
import { registerPreCommitHook, registerTransactionApi } from "@roku-sdk/common/transaction";
import type { AnchorNode, DomNode } from "@roku-sdk/interfaces";
import { makeSolidRenderer, type JSX } from "@roku-sdk/solid";
import { provideRenderAnchor } from "@roku-sdk/solid/internal";
import { makeStructuredDataHandler } from "@roku-sdk/ts-core";

import { createStringInterner } from "./interner";
import { installRuntimeShims, type RuntimeShimOptions } from "./runtime/shims";
import { createStage, type StageHandle, type StageOptions } from "./stage";
import { createBrowserTransactionApi } from "./transaction";
import { createDomTreeHost, type DomTreeHost } from "./treeApi";

export interface MountRsgAppOptions {
  container: HTMLElement;
  stage?: StageOptions;
  runtime?: RuntimeShimOptions;
  pkgBaseUrl?: string;
  onModalOpenChange?: (isOpen: boolean) => void;
}

export interface MountedRsgApp {
  anchorNode: AnchorNode;
  stage: StageHandle;
  host: DomTreeHost;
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
  const host = createDomTreeHost(stage.root, incomingSDApi, outgoingSDApi, {
    stage: stage.stage,
    pkgBaseUrl: options.pkgBaseUrl,
    onModalOpenChange: options.onModalOpenChange,
  });

  let active = true;
  registerPreCommitHook(() => {
    // @roku-sdk/common preCommit hooks cannot be unregistered, so guard after dispose.
    if (active) {
      host.commitTransaction();
    }
  });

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
    awaitTransaction: transactionApi.awaitTransaction,
    isModalOpen: () => host.isModalOpen(),
    dispose: () => {
      if (!active) {
        return;
      }
      active = false;
      disposeSolid();
      host.dispose();
      stage.destroy();
    },
  };
}

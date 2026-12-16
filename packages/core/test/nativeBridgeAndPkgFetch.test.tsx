import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getDeclaredMainComponents,
  hasRegisteredMainComponent,
  installRuntimeShims,
  mountRegisteredMainApp,
  resetNativeBridgeDeclarations,
  resolvePreviewEntryComponent,
} from "../src/index.js";
import { stringInterner, registerInternStringApi } from "@roku-sdk/common/string-interner";
import { registerTransactionApi } from "@roku-sdk/common/transaction";
import { makeSolidRenderer } from "@roku-sdk/solid";
import { provideRenderAnchor } from "@roku-sdk/solid/internal";
import { makeStructuredDataHandler } from "@roku-sdk/ts-core";
import type { AnchorNode, DomNode } from "@roku-sdk/interfaces";

describe("Official RSG 2.0 native bridge, named descriptors & pkg:/ fetch", () => {
  afterEach(() => {
    resetNativeBridgeDeclarations();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("exposes Transaction, ComponentDeclarationApi, Setup, and mounts main()-registered anchor nodes", async () => {
    installRuntimeShims({
      manifest: { title: "Bridge Test App", ui_resolutions: "fhd" },
    });

    const roku = (globalThis as unknown as { roku: Record<string, any> }).roku;
    expect(roku.Transaction).toBeDefined();
    expect(typeof roku.Transaction.setErrorCallback).toBe("function");
    expect(roku.ComponentDeclarationApi).toBeDefined();
    expect(typeof roku.ComponentDeclarationApi.declareComponent).toBe("function");
    expect(typeof roku.ComponentDeclarationApi.addStringField).toBe("function");
    expect(roku.Setup).toBeDefined();
    expect(typeof roku.Setup.initApiObject).toBe("function");

    // Simulate `@roku-sdk/native` main() + `@roku-sdk/ts-core` setUp() + registerAnchorNode()
    registerInternStringApi(roku.InternStringApi);
    registerTransactionApi(roku.Transaction);
    const incomingSD = makeStructuredDataHandler();
    const solidRenderer = makeSolidRenderer(
      roku.TreeManipulationApi,
      incomingSD,
      roku.StructuredDataApi
    );

    const compNameRef = stringInterner.internString("BridgeApp");
    const extendsRef = stringInterner.internString("Group");
    const greetingFieldRef = stringInterner.internString("greeting");
    roku.ComponentDeclarationApi.declareComponent(compNameRef, extendsRef);
    roku.ComponentDeclarationApi.addStringField(compNameRef, greetingFieldRef, true, false);
    roku.ComponentDeclarationApi.commit();

    let lastGreeting = "Default Hello";
    let disposedCount = 0;
    const disposes = new Map<object, () => void>();

    roku.Setup.initApiObject({
      structuredData: incomingSD,
      treeManipulation: solidRenderer.tmFieldChangeHandlerApi,
      anchorNode: {
        createAnchorNode: (nameRef: object, nodeRef: object) => {
          const resolved = stringInterner.getStringByInternedRef(nameRef as never);
          expect(resolved).toBe("BridgeApp");
          const anchorNode: AnchorNode = {
            r: nodeRef as never,
            n: nameRef as never,
            isAnchor: true,
            canReceiveFocus: false,
          };
          const dispose = solidRenderer.renderer.render(
            () =>
              provideRenderAnchor(
                anchorNode,
                () =>
                  (
                    <group id="bridge-root">
                      <label id="bridge-label" text={lastGreeting} />
                    </group>
                  ) as unknown as DomNode
              ) as unknown as DomNode,
            anchorNode
          );
          disposes.set(nodeRef, dispose);
        },
        removeAnchorNode: (nodeRef: object) => {
          disposes.get(nodeRef)?.();
          disposes.delete(nodeRef);
          disposedCount++;
        },
        updateAnchorNodePropString: (_nodeRef: object, fieldRef: object, value: string) => {
          if (stringInterner.getStringByInternedRef(fieldRef as never) === "greeting") {
            lastGreeting = value;
          }
        },
      } as never,
    });

    expect(hasRegisteredMainComponent()).toBe(true);
    expect(getDeclaredMainComponents().map((c) => c.name)).toEqual(["BridgeApp"]);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const mounted = mountRegisteredMainApp({
      container,
      errorOverlay: false,
      runtime: { launchParams: { greeting: "From Launch" } },
    });
    await mounted.awaitTransaction();

    expect(container.textContent).toContain("Default Hello");
    expect(lastGreeting).toBe("From Launch");

    mounted.dispose();
    expect(disposedCount).toBe(1);
  });

  it("resolves named { FooDescription, Foo } declareTsComponent pairs in resolvePreviewEntryComponent", () => {
    const ShowcaseAppDescription = {
      componentName: "ShowcaseApp",
      extends: "Group",
      inputFields: { title: () => "Showcase Title" },
      outputFields: {},
    };
    const ShowcaseApp = (inputs: Record<string, unknown>) => ({ renderedTitle: inputs.title });

    const resolved = resolvePreviewEntryComponent({ ShowcaseAppDescription, ShowcaseApp });
    expect(resolved).not.toBeNull();
    const out = resolved!({}) as unknown as { renderedTitle: string };
    expect(out.renderedTitle).toBe("Showcase Title");
  });

  it("intercepts fetch('pkg:/...') via virtual FileSystem and pkgBaseUrl without Illegal invocation on window.fetch", async () => {
    const capturedCalls: Array<{ thisArg: unknown; url: string }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = function (this: unknown, input: RequestInfo | URL) {
      capturedCalls.push({
        thisArg: this,
        url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      });
      return Promise.resolve(new Response("remote-ok", { status: 200 }));
    } as typeof globalThis.fetch;

    try {
      installRuntimeShims({
        manifest: { title: "Pkg Fetch App", major_version: "1" },
        pkgBaseUrl: "/app-pkg",
      });

      const manifestRes = await fetch("pkg:/manifest");
      expect(manifestRes.status).toBe(200);
      const manifestText = await manifestRes.text();
      expect(manifestText).toContain("title=Pkg Fetch App");

      const assetRes = await fetch("pkg:/data/feed.json");
      expect(assetRes.status).toBe(200);
      expect(capturedCalls[0]?.url).toBe("/app-pkg/data/feed.json");
      expect(capturedCalls[0]?.thisArg).toBe(globalThis);

      const remoteRes = await fetch("https://example.com/api.json");
      expect(await remoteRes.text()).toBe("remote-ok");
      expect(capturedCalls[1]?.url).toBe("https://example.com/api.json");
      expect(capturedCalls[1]?.thisArg).toBe(globalThis);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

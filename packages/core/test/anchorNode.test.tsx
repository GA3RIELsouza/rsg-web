import { RemoteKey } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { defineAnchorNode, FieldType } from "@roku-sdk/ts-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  adaptAnchorNodeToComponent,
  isAnchorNodeTuple,
  resolvePreviewEntryComponent,
} from "../src/anchorNode";
import { cleanupRsg, findByRsgId, pressRemoteKey, renderRsg } from "../src/testing";

const DemoAnchorDescriptor = {
  componentName: "DemoAnchorScene",
  extends: "FocusBoundaryBase" as const,
  inputFields: {
    keyEvent: FieldType.Object(),
    focusActive: FieldType.Boolean(true),
    noIdle: FieldType.Boolean(false),
    refreshSeconds: FieldType.Number(30),
    title: FieldType.String("Default Title"),
  },
  outputFields: {
    handledKeys: FieldType.Object(),
    exitRequested: FieldType.Boolean(),
  },
};

describe("defineAnchorNode preview adapter", () => {
  afterEach(() => {
    cleanupRsg();
  });

  it("identifies defineAnchorNode tuples and rejects plain functions or unrelated arrays", () => {
    const tuple = defineAnchorNode(DemoAnchorDescriptor, () => <group />);

    expect(isAnchorNodeTuple(tuple)).toBe(true);
    expect(isAnchorNodeTuple(() => <group />)).toBe(false);
    expect(isAnchorNodeTuple([])).toBe(false);
    expect(isAnchorNodeTuple([{ notAComponent: true }, () => null])).toBe(false);
    expect(isAnchorNodeTuple([DemoAnchorDescriptor, "not-a-fn"])).toBe(false);
  });

  it("mounts a defineAnchorNode tuple reactively with keyEvent, focusActive, launchParams coercion, and outputs", async () => {
    const onOutput = vi.fn();
    const anchorTuple = defineAnchorNode(DemoAnchorDescriptor, (inputs, outputs) => {
      const [lastKey, setLastKey] = createSignal("none");
      outputs.handledKeys({ right: true, back: true });

      const readKey = () => {
        const ev = inputs.keyEvent as { key?: string; press?: boolean } | null | undefined;
        if (ev?.press && ev.key) {
          setLastKey(ev.key);
          if (ev.key === "back") {
            outputs.exitRequested(true);
          }
        }
        return lastKey();
      };

      return (
        <group id="anchor-root">
          <label id="title" text={String(inputs.title)} />
          <label id="no-idle" text={String(inputs.noIdle)} />
          <label id="refresh" text={String(inputs.refreshSeconds)} />
          <label id="focus" text={String(inputs.focusActive)} />
          <label id="last-key" text={readKey()} />
        </group>
      );
    });

    const Adapted = adaptAnchorNodeToComponent(anchorTuple, { onOutput });

    const view = await renderRsg((ctx) => (
      <Adapted
        keyEvent={ctx.keyEvent()}
        focusActive={ctx.focusActive()}
        setHandledKeys={ctx.setHandledKeys}
        launchParams={{ noIdle: "true", refreshSeconds: "45", title: "Live Monitor" }}
      />
    ));

    expect(findByRsgId(view, "title").textContent).toBe("Live Monitor");
    expect(findByRsgId(view, "no-idle").textContent).toBe("true");
    expect(findByRsgId(view, "refresh").textContent).toBe("45");
    expect(findByRsgId(view, "focus").textContent).toBe("true");
    expect(findByRsgId(view, "last-key").textContent).toBe("none");

    // outputs.handledKeys wired to focusBridge allows Right and Back.
    const rightRes = await pressRemoteKey(view, RemoteKey.Right);
    expect(rightRes.handled).toBe(true);
    expect(findByRsgId(view, "last-key").textContent).toBe("right");

    const backRes = await pressRemoteKey(view, RemoteKey.Back);
    expect(backRes.handled).toBe(true);
    expect(onOutput).toHaveBeenCalledWith("exitRequested", true);
  });

  it("resolves default functions, named App, default tuples, and single named defineAnchorNode tuples", () => {
    const fn = () => <group />;
    const tuple = defineAnchorNode(DemoAnchorDescriptor, () => <group />);

    expect(resolvePreviewEntryComponent({ default: fn })).toBe(fn);
    expect(resolvePreviewEntryComponent({ App: fn })).toBe(fn);
    expect(typeof resolvePreviewEntryComponent({ default: tuple })).toBe("function");
    expect(typeof resolvePreviewEntryComponent({ App: tuple })).toBe("function");
    expect(typeof resolvePreviewEntryComponent({ PainelRoot: tuple })).toBe("function");
    expect(resolvePreviewEntryComponent({ helper: 42 })).toBeNull();
  });
});

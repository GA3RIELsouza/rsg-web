import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountRsgApp } from "../src/index";

describe("Custom tween metadata nodes (flex-grid & slideshow)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("drives gridTween, floatTween, gridEngineScaleTween, and slideshowTween without rendering DOM boxes", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [gridTo, setGridTo] = createSignal(0);
    const [opacityTo, setOpacityTo] = createSignal(1);
    const [scaleTo, setScaleTo] = createSignal(1);
    const [slideTo, setSlideTo] = createSignal(0);
    const onAnimStart = vi.fn();

    let targetRef: unknown;
    let animRef: unknown;
    let floatAnimRef: unknown;
    let scaleAnimRef: unknown;

    const mounted = mountRsgApp(
      () => (
        <group>
          <rectangle
            id="tween-target"
            ref={(el: unknown) => {
              targetRef = el;
            }}
            width={200}
            height={100}
            color="0x336699FF"
            translation={[0, 0]}
            opacity={1}
            scale={[1, 1]}
          />
          <animation
            id="grid-anim"
            duration={0}
            ref={(el: unknown) => {
              animRef = el;
            }}
          >
            <vector2dFieldInterpolator key={[0, 1]} fieldToInterp="" />
          </animation>
          <gridTween
            targetNode={targetRef}
            animationNode={animRef}
            axis="x"
            preserveOther={40}
            duration={0}
            to={gridTo()}
            onAnimationStart={onAnimStart}
          />

          <animation
            id="float-anim"
            duration={0}
            ref={(el: unknown) => {
              floatAnimRef = el;
            }}
          >
            <floatFieldInterpolator key={[0, 1]} fieldToInterp="" />
          </animation>
          <floatTween
            targetNode={targetRef}
            animationNode={floatAnimRef}
            field="opacity"
            duration={0}
            to={opacityTo()}
          />

          <animation
            id="scale-anim"
            duration={0}
            ref={(el: unknown) => {
              scaleAnimRef = el;
            }}
          >
            <vector2dFieldInterpolator key={[0, 1]} fieldToInterp="" />
          </animation>
          <gridEngineScaleTween
            targetNode={targetRef}
            animationNode={scaleAnimRef}
            duration={0}
            to={scaleTo()}
          />

          <group id="slide-strip" translation={[0, 0]} />
          <animation id="slide-anim" duration={0}>
            <vector2dFieldInterpolator key={[0, 1]} fieldToInterp="slide-strip.translation" />
          </animation>
          <slideshowTween targetId="slide-strip" animationId="slide-anim" to={slideTo()} />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    expect(container.querySelector('[data-rsg-node="gridTween"]')).toBeNull();
    expect(container.querySelector('[data-rsg-node="floatTween"]')).toBeNull();
    expect(container.querySelector('[data-rsg-node="gridEngineScaleTween"]')).toBeNull();
    expect(container.querySelector('[data-rsg-node="slideshowTween"]')).toBeNull();

    setGridTo(-320);
    setOpacityTo(0.4);
    setScaleTo(1.15);
    setSlideTo(-1920);
    await mounted.awaitTransaction();

    const targetEl = container.querySelector('[data-rsg-id="tween-target"]') as HTMLElement;
    expect(targetEl.style.transform).toContain("translate(-320px, 40px)");
    expect(targetEl.style.transform).toContain("scale(1.15, 1.15)");
    expect(targetEl.style.opacity).toBe("0.4");

    const stripEl = container.querySelector('[data-rsg-id="slide-strip"]') as HTMLElement;
    expect(stripEl.style.transform).toContain("translate(-1920px, 0px)");

    mounted.dispose();
  });
});

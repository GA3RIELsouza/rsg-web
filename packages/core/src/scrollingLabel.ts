const MARQUEE_GAP_PX = 64;
const MARQUEE_PAUSE_MS = 1800;

interface MarqueeState {
  rafId: number | null;
  key: string;
}

const marqueeStates = new WeakMap<HTMLElement, MarqueeState>();

export function stopScrollingLabel(el: HTMLElement): void {
  const state = marqueeStates.get(el);
  if (state?.rafId !== null && state?.rafId !== undefined) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
}

export function syncScrollingLabel(
  el: HTMLElement,
  span: HTMLSpanElement,
  props: Record<string, unknown>
): void {
  const maxWidth = typeof props.maxWidth === "number" && props.maxWidth > 0 ? props.maxWidth : 500;
  const scrollSpeed =
    typeof props.scrollSpeed === "number" && props.scrollSpeed > 0 ? props.scrollSpeed : 100;
  const repeatCount = typeof props.repeatCount === "number" ? props.repeatCount : -1;
  const text = typeof props.text === "string" ? props.text : "";

  el.style.width = `${maxWidth}px`;
  el.style.overflow = "hidden";

  const key = `${text}|${maxWidth}|${scrollSpeed}|${repeatCount}|${el.style.fontFamily}|${el.style.fontSize}`;
  const prev = marqueeStates.get(el);
  if (prev && prev.key === key) {
    return;
  }

  stopScrollingLabel(el);

  span.style.transform = "";
  span.style.display = "inline-block";
  span.style.whiteSpace = "pre";
  span.style.overflow = "hidden";
  span.style.textOverflow = "ellipsis";
  span.style.maxWidth = "100%";

  const state: MarqueeState = { rafId: null, key };
  marqueeStates.set(el, state);

  if (repeatCount === 0 || !text || typeof requestAnimationFrame === "undefined") {
    return;
  }

  const startCheck = () => {
    if (marqueeStates.get(el) !== state || !el.isConnected) {
      return;
    }

    // Temporarily release max-width to measure the true intrinsic text width.
    span.style.maxWidth = "none";
    span.style.overflow = "visible";
    const textWidth = span.scrollWidth;

    if (textWidth <= maxWidth + 1) {
      span.style.maxWidth = "100%";
      span.style.overflow = "hidden";
      return;
    }

    const totalDistance = textWidth + MARQUEE_GAP_PX;
    const scrollDurationMs = (totalDistance / scrollSpeed) * 1000;
    const cycleDurationMs = MARQUEE_PAUSE_MS + scrollDurationMs;
    const startTime = performance.now();

    const tick = (now: number) => {
      if (marqueeStates.get(el) !== state || !el.isConnected) {
        state.rafId = null;
        return;
      }

      const elapsed = now - startTime;
      const completedCycles = Math.floor(elapsed / cycleDurationMs);

      if (repeatCount > 0 && completedCycles >= repeatCount) {
        span.style.transform = "";
        span.style.maxWidth = "100%";
        span.style.overflow = "hidden";
        span.style.textOverflow = "ellipsis";
        state.rafId = null;
        return;
      }

      const inCycle = elapsed % cycleDurationMs;
      if (inCycle < MARQUEE_PAUSE_MS) {
        span.style.transform = "";
        span.style.maxWidth = "100%";
        span.style.overflow = "hidden";
        span.style.textOverflow = "ellipsis";
      } else {
        const progress = (inCycle - MARQUEE_PAUSE_MS) / scrollDurationMs;
        const offset = progress * totalDistance;
        span.style.maxWidth = "none";
        span.style.overflow = "visible";
        span.style.textOverflow = "clip";
        span.style.transform = `translateX(${-offset}px)`;
      }

      state.rafId = requestAnimationFrame(tick);
    };

    state.rafId = requestAnimationFrame(tick);
  };

  state.rafId = requestAnimationFrame(startCheck);
}

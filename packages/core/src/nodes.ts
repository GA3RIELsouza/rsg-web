import { parseRsgColor } from "./color";

export const METADATA_NODE_TAGS = new Set<string>([
  "font",
  "effect",
  "contentNode",
  "animation",
  "sequentialAnimation",
  "parallelAnimation",
  "floatFieldInterpolator",
  "vector2dFieldInterpolator",
  "colorFieldInterpolator",
  "rsgPalette",
]);

export type HostPropValue = unknown;

export interface HostNode {
  ref: object;
  tag: string;
  isMetadata: boolean;
  element: HTMLElement | null;
  props: Record<string, HostPropValue>;
  parent: HostNode | null;
  children: HostNode[];
  focused: boolean;
}

export function isMetadataTag(tag: string): boolean {
  return METADATA_NODE_TAGS.has(tag);
}

export function createHostNode(ref: object, tag: string, doc: Document): HostNode {
  const metadata = isMetadataTag(tag);
  let element: HTMLElement | null = null;

  if (!metadata) {
    element = doc.createElement("div");
    element.dataset.rsgNode = tag;
    Object.assign(element.style, {
      position: "absolute",
      left: "0px",
      top: "0px",
      boxSizing: "border-box",
    });

    if (tag === "label" || tag === "simpleLabel" || tag === "scrollingLabel") {
      Object.assign(element.style, {
        whiteSpace: "pre",
        lineHeight: "1.2",
        fontSize: "28px",
        color: "#ffffff",
      });
    }
  }

  return {
    ref,
    tag,
    isMetadata: metadata,
    element,
    props: {},
    parent: null,
    children: [],
    focused: false,
  };
}

function asNumberTuple(value: unknown): [number, number] | undefined {
  if (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  ) {
    return [value[0], value[1]];
  }
  return undefined;
}

function asNumberQuad(value: unknown): [number, number, number, number] | undefined {
  if (
    Array.isArray(value) &&
    value.length >= 4 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    typeof value[2] === "number" &&
    typeof value[3] === "number"
  ) {
    return [value[0], value[1], value[2], value[3]];
  }
  return undefined;
}

export function syncNodeStyles(node: HostNode): void {
  const el = node.element;
  if (!el) {
    return;
  }

  const { props, tag } = node;

  if (typeof props.id === "string" && props.id.length > 0) {
    el.dataset.rsgId = props.id;
  } else {
    delete el.dataset.rsgId;
  }

  if (node.focused) {
    el.dataset.rsgFocused = "true";
  } else {
    delete el.dataset.rsgFocused;
  }

  const width = typeof props.width === "number" ? props.width : undefined;
  const height = typeof props.height === "number" ? props.height : undefined;
  const isLabel = tag === "label" || tag === "simpleLabel" || tag === "scrollingLabel";

  if (width !== undefined) {
    el.style.width = isLabel && width === 0 ? "auto" : `${width}px`;
  }
  if (height !== undefined) {
    el.style.height = isLabel && height === 0 ? "auto" : `${height}px`;
  }

  const transforms: string[] = [];
  const translation = asNumberTuple(props.translation);
  if (translation) {
    transforms.push(`translate(${translation[0]}px, ${translation[1]}px)`);
  }
  const scale = asNumberTuple(props.scale);
  if (scale) {
    transforms.push(`scale(${scale[0]}, ${scale[1]})`);
  }
  if (typeof props.rotation === "number" && props.rotation !== 0) {
    // SceneGraph rotation is counter-clockwise in radians; CSS rotate is clockwise.
    transforms.push(`rotate(${-props.rotation}rad)`);
  }
  el.style.transform = transforms.length > 0 ? transforms.join(" ") : "";

  const center = asNumberTuple(props.scaleRotateCenter);
  el.style.transformOrigin = center ? `${center[0]}px ${center[1]}px` : "0 0";

  if (typeof props.opacity === "number") {
    el.style.opacity = String(props.opacity);
  } else {
    el.style.opacity = "";
  }

  if (typeof props.visible === "boolean") {
    el.style.visibility = props.visible ? "visible" : "hidden";
  } else {
    el.style.visibility = "";
  }

  const clip = asNumberQuad(props.clippingRect);
  if (clip && (clip[2] > 0 || clip[3] > 0)) {
    const [cx, cy, cw, ch] = clip;
    el.style.clipPath = `inset(${cy}px calc(100% - ${cx + cw}px) calc(100% - ${cy + ch}px) ${cx}px)`;
  } else {
    el.style.clipPath = "";
  }

  const cssColor = parseRsgColor(props.color as string | number | null | undefined);
  if (tag === "rectangle") {
    el.style.backgroundColor = cssColor ?? "#ffffff";
  } else if (isLabel) {
    if (cssColor) {
      el.style.color = cssColor;
    }
    el.textContent = typeof props.text === "string" ? props.text : "";

    const horizAlign = typeof props.horizAlign === "string" ? props.horizAlign : "left";
    const vertAlign = typeof props.vertAlign === "string" ? props.vertAlign : "top";
    el.style.display = "flex";
    el.style.justifyContent =
      horizAlign === "center" ? "center" : horizAlign === "right" ? "flex-end" : "flex-start";
    el.style.alignItems =
      vertAlign === "center" ? "center" : vertAlign === "bottom" ? "flex-end" : "flex-start";
    el.style.textAlign = horizAlign === "center" ? "center" : horizAlign === "right" ? "right" : "left";

    if (props.wrap === true) {
      el.style.whiteSpace = "pre-wrap";
      el.style.wordBreak = "break-word";
    } else {
      el.style.whiteSpace = "pre";
    }
  }
}

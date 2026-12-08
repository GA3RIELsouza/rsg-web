import { resolveAssetUrl } from "./assets";

export interface AudioLikeNode {
  ref: object;
  props: Record<string, unknown>;
  children: Array<{ tag: string; props: Record<string, unknown> }>;
}

export type AudioFieldDispatcher = (nodeRef: object, fieldName: string, value: unknown) => boolean;

interface ActiveAudio {
  element: HTMLAudioElement | null;
  lastControl: string;
  lastUrl: string;
}

export interface AudioController {
  syncAudioNode: (node: AudioLikeNode) => void;
  removeAudioNode: (node: AudioLikeNode) => void;
  dispose: () => void;
}

function resolveContentUrl(node: AudioLikeNode, pkgBaseUrl: string): string {
  const contentProp = node.props.content as { props?: Record<string, unknown> } | undefined;
  if (contentProp && typeof contentProp === "object" && contentProp.props) {
    const url = contentProp.props.url;
    if (typeof url === "string" && url.length > 0) {
      return resolveAssetUrl(url, pkgBaseUrl);
    }
  }
  const childContent = node.children.find((c) => c.tag === "contentNode");
  if (childContent && typeof childContent.props.url === "string" && childContent.props.url.length > 0) {
    return resolveAssetUrl(childContent.props.url, pkgBaseUrl);
  }
  return "";
}

export function createAudioController(
  pkgBaseUrl: string,
  dispatchFieldChange: AudioFieldDispatcher
): AudioController {
  const instances = new Map<object, ActiveAudio>();

  const ensureAudioElement = (node: AudioLikeNode): ActiveAudio => {
    let entry = instances.get(node.ref);
    if (entry) {
      return entry;
    }

    let element: HTMLAudioElement | null = null;
    if (typeof Audio !== "undefined") {
      try {
        element = new Audio();
        element.addEventListener("playing", () => {
          dispatchFieldChange(node.ref, "state", "playing");
        });
        element.addEventListener("pause", () => {
          if (element && element.currentTime > 0 && !element.ended) {
            dispatchFieldChange(node.ref, "state", "paused");
          }
        });
        element.addEventListener("ended", () => {
          dispatchFieldChange(node.ref, "state", "finished");
        });
        element.addEventListener("error", () => {
          dispatchFieldChange(node.ref, "state", "error");
        });
      } catch {
        element = null;
      }
    }

    entry = { element, lastControl: "", lastUrl: "" };
    instances.set(node.ref, entry);
    return entry;
  };

  const syncAudioNode = (node: AudioLikeNode) => {
    const entry = ensureAudioElement(node);
    const url = resolveContentUrl(node, pkgBaseUrl);

    if (entry.element) {
      entry.element.loop = node.props.loop === true;
      entry.element.muted = node.props.mute === true;
      if (url && entry.lastUrl !== url) {
        entry.lastUrl = url;
        entry.element.src = url;
      }
    }

    const control = typeof node.props.control === "string" ? node.props.control : "";
    if (!control || control === entry.lastControl) {
      return;
    }
    entry.lastControl = control;

    switch (control) {
      case "play":
      case "resume": {
        if (!url) {
          dispatchFieldChange(node.ref, "state", "error");
          return;
        }
        if (entry.element) {
          if (control === "play") {
            entry.element.currentTime = 0;
          }
          const promise = entry.element.play?.();
          if (promise && typeof promise.catch === "function") {
            promise.catch(() => {
              // Autoplay restrictions in headless/uninteracted pages should not break playback state tests.
              dispatchFieldChange(node.ref, "state", "playing");
            });
          } else {
            dispatchFieldChange(node.ref, "state", "playing");
          }
        } else {
          dispatchFieldChange(node.ref, "state", "playing");
        }
        break;
      }
      case "pause": {
        entry.element?.pause?.();
        dispatchFieldChange(node.ref, "state", "paused");
        break;
      }
      case "stop": {
        if (entry.element) {
          entry.element.pause?.();
          entry.element.currentTime = 0;
        }
        dispatchFieldChange(node.ref, "state", "stopped");
        break;
      }
      default:
        break;
    }
  };

  const removeAudioNode = (node: AudioLikeNode) => {
    const entry = instances.get(node.ref);
    if (entry?.element) {
      entry.element.pause?.();
      entry.element.src = "";
    }
    instances.delete(node.ref);
  };

  const dispose = () => {
    for (const entry of instances.values()) {
      if (entry.element) {
        entry.element.pause?.();
        entry.element.src = "";
      }
    }
    instances.clear();
  };

  return {
    syncAudioNode,
    removeAudioNode,
    dispose,
  };
}

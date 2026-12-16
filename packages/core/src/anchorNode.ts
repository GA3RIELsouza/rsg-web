import type { DomNode, RemoteKeyEvent } from "@roku-sdk/interfaces";
import type { JSX } from "@roku-sdk/solid";

export type AnchorNodeFieldDefaultFn = (() => unknown) & { isFloat?: boolean };

export interface AnchorNodeDescriptorLike {
  componentName: string;
  extends?: string;
  inputFields?: Record<string, AnchorNodeFieldDefaultFn | undefined>;
  outputFields?: Record<string, AnchorNodeFieldDefaultFn | undefined>;
  libraryName?: string;
}

export type AnchorNodeImplementationLike = (
  inputs: Record<string, unknown>,
  outputs: Record<string, (value: unknown) => void>
) => DomNode | JSX.Element;

export type AnchorNodeTupleLike = readonly [
  descriptor: AnchorNodeDescriptorLike,
  implementation: AnchorNodeImplementationLike,
];

export interface PreviewRootProps {
  keyEvent?: RemoteKeyEvent | null;
  focusActive?: boolean;
  setHandledKeys?: (keys: Record<string, boolean>) => void;
  launchParams?: Record<string, string>;
  inputParams?: Record<string, string> | null;
  [key: string]: unknown;
}

export type PreviewRootComponent = (props: PreviewRootProps) => JSX.Element;

export interface AdaptAnchorNodeOptions {
  /** Optional default input field overrides passed before falling back to descriptor defaults. */
  inputOverrides?: Record<string, unknown>;
  /** Optional observer invoked whenever a non-`handledKeys` output field callback fires. */
  onOutput?: (fieldName: string, value: unknown) => void;
}

export function isAnchorNodeTuple(value: unknown): value is AnchorNodeTupleLike {
  if (!Array.isArray(value) || value.length !== 2) {
    return false;
  }
  const [descriptor, implementation] = value;
  return (
    descriptor !== null &&
    typeof descriptor === "object" &&
    typeof (descriptor as { componentName?: unknown }).componentName === "string" &&
    typeof implementation === "function"
  );
}

function coerceLaunchParamValue(raw: string, defaultValue: unknown): unknown {
  if (typeof defaultValue === "boolean") {
    const normalized = raw.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") {
      return true;
    }
    if (normalized === "false" || normalized === "0") {
      return false;
    }
    return defaultValue;
  }
  if (typeof defaultValue === "number") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : defaultValue;
  }
  if (defaultValue !== null && typeof defaultValue === "object") {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return defaultValue;
    }
  }
  return raw;
}

/**
 * Adapts a `@roku-sdk/rsg-ts` `defineAnchorNode(descriptor, implementation)` tuple into a
 * standard SolidJS preview component accepting reactive `keyEvent`, `focusActive`,
 * `setHandledKeys`, `launchParams`, `inputParams`, and optional custom input overrides.
 */
export function adaptAnchorNodeToComponent(
  tuple: AnchorNodeTupleLike,
  options: AdaptAnchorNodeOptions = {}
): PreviewRootComponent {
  const [descriptor, implementation] = tuple;
  const inputFields = descriptor.inputFields ?? {};
  const outputFields = descriptor.outputFields ?? {};

  return (props: PreviewRootProps): JSX.Element => {
    const inputs: Record<string, unknown> = {};

    for (const key of Object.keys(inputFields)) {
      const defaultFn = inputFields[key];
      const defaultValue = typeof defaultFn === "function" ? defaultFn() : undefined;

      Object.defineProperty(inputs, key, {
        enumerable: true,
        configurable: true,
        get: () => {
          const propValue = props[key];
          if (propValue !== undefined) {
            return propValue;
          }
          if (options.inputOverrides && key in options.inputOverrides) {
            return options.inputOverrides[key];
          }
          const launch = props.launchParams;
          if (launch && Object.prototype.hasOwnProperty.call(launch, key)) {
            return coerceLaunchParamValue(launch[key], defaultValue);
          }
          return defaultValue;
        },
      });
    }

    if (options.inputOverrides) {
      for (const key of Object.keys(options.inputOverrides)) {
        if (key in inputs) {
          continue;
        }
        Object.defineProperty(inputs, key, {
          enumerable: true,
          configurable: true,
          get: () => (props[key] !== undefined ? props[key] : options.inputOverrides![key]),
        });
      }
    }

    const outputs: Record<string, (value: unknown) => void> = {};
    for (const key of Object.keys(outputFields)) {
      if (key === "handledKeys") {
        outputs[key] = (value: unknown) => {
          if (value && typeof value === "object") {
            props.setHandledKeys?.(value as Record<string, boolean>);
          }
        };
      } else {
        outputs[key] = (value: unknown) => {
          options.onOutput?.(key, value);
        };
      }
    }

    if (!("handledKeys" in outputs) && props.setHandledKeys) {
      outputs.handledKeys = (value: unknown) => {
        if (value && typeof value === "object") {
          props.setHandledKeys?.(value as Record<string, boolean>);
        }
      };
    }

    return implementation(inputs, outputs) as unknown as JSX.Element;
  };
}

/**
 * Resolves a previewable root component from an imported module namespace:
 * supports `export default function App`, `export function App`, `export default defineAnchorNode(...)`,
 * `export const App = defineAnchorNode(...)`, or a single exported `defineAnchorNode(...)` tuple.
 */
export function resolvePreviewEntryComponent(
  mod: Record<string, unknown>,
  options: AdaptAnchorNodeOptions = {}
): PreviewRootComponent | null {
  if (typeof mod.default === "function") {
    return mod.default as PreviewRootComponent;
  }
  if (isAnchorNodeTuple(mod.default)) {
    return adaptAnchorNodeToComponent(mod.default, options);
  }
  if (typeof mod.App === "function") {
    return mod.App as PreviewRootComponent;
  }
  if (isAnchorNodeTuple(mod.App)) {
    return adaptAnchorNodeToComponent(mod.App, options);
  }

  const tupleExports = Object.entries(mod)
    .filter(([key]) => key !== "__esModule")
    .map(([, value]) => value)
    .filter((value): value is AnchorNodeTupleLike => isAnchorNodeTuple(value));
  if (tupleExports.length === 1) {
    return adaptAnchorNodeToComponent(tupleExports[0], options);
  }

  // Support Roku's `declareTsComponent` convention where a module exports a descriptor
  // (`FooDescription` / `FooDescriptor`) alongside a matching component function (`Foo`).
  const nonMetaEntries = Object.entries(mod).filter(([key]) => key !== "__esModule");
  const descriptorEntries = nonMetaEntries.filter(
    ([, value]) =>
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof (value as { componentName?: unknown }).componentName === "string"
  );
  if (descriptorEntries.length === 1) {
    const [descKey, rawDesc] = descriptorEntries[0]!;
    const descriptor = rawDesc as AnchorNodeDescriptorLike;
    const baseName = descKey.replace(/(Description|Descriptor)$/, "");
    const candidateNames = [descriptor.componentName, baseName].filter(Boolean);
    for (const candidate of candidateNames) {
      if (typeof mod[candidate] === "function") {
        return adaptAnchorNodeToComponent(
          [descriptor, mod[candidate] as AnchorNodeImplementationLike],
          options
        );
      }
    }
    const fnExports = nonMetaEntries.filter(([, value]) => typeof value === "function");
    if (fnExports.length === 1) {
      return adaptAnchorNodeToComponent(
        [descriptor, fnExports[0]![1] as AnchorNodeImplementationLike],
        options
      );
    }
  }

  return null;
}

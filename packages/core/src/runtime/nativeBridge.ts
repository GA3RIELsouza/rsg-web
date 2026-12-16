import type {
  AnchorManipulationApi,
  AnchorManipulationEventApi,
  AnNodeRef,
  ComponentDeclaration,
  InternedStringRef,
  InternStringApi,
  NodeFieldChangeEvent,
  StructuredDataApi,
  TransactionApi,
  TreeManipulationApi,
} from "@roku-sdk/interfaces";

import { createStringInterner } from "../interner.js";
import { createBrowserTransactionApi } from "../transaction.js";

export interface DeclaredMainComponentRecord {
  nameRef: InternedStringRef;
  name: string;
  extendsRef: InternedStringRef;
  extendsName: string;
  libraryNameRef?: InternedStringRef;
  libraryName?: string;
  inputFields: string[];
  outputFields: string[];
}

export interface CapturedSetupApiObject {
  anchorNode?: AnchorManipulationApi;
  structuredData?: StructuredDataApi;
  treeManipulation?: NodeFieldChangeEvent;
}

interface NativeBridgeHostBinding {
  transactionApi: TransactionApi;
  treeManipulationApi: TreeManipulationApi;
  outgoingSDApi: StructuredDataApi;
}

const sharedInterner = createStringInterner();
const fallbackTransactionApi = createBrowserTransactionApi();
let activeBinding: NativeBridgeHostBinding | null = null;
let capturedSetupApi: CapturedSetupApiObject | null = null;
let declaredComponents: DeclaredMainComponentRecord[] = [];
let transactionErrorCallback: ((errorRef: number, count: number) => void) | null = null;

function createDelegatingProxy<T extends object>(
  getTarget: () => T | null,
  fallbackFn: (prop: string | symbol, args: unknown[]) => unknown = () => undefined
): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      return (...args: unknown[]) => {
        const target = getTarget() as Record<string | symbol, unknown> | null;
        const fn = target?.[prop];
        if (typeof fn === "function") {
          return (fn as (...a: unknown[]) => unknown).apply(target, args);
        }
        return fallbackFn(prop, args);
      };
    },
  });
}

const delegatingTransactionApi: TransactionApi = {
  start: () => {
    (activeBinding?.transactionApi ?? fallbackTransactionApi).start();
  },
  end: () => {
    (activeBinding?.transactionApi ?? fallbackTransactionApi).end();
  },
  setErrorCallback: (callback) => {
    transactionErrorCallback = callback;
    activeBinding?.transactionApi.setErrorCallback?.(callback);
  },
  getErrorReason: (errorRef, index) =>
    activeBinding?.transactionApi.getErrorReason?.(errorRef, index) ?? 0,
  getErrorMessage: (errorRef, index) =>
    activeBinding?.transactionApi.getErrorMessage?.(errorRef, index) ?? "",
  getErrorNodeId: (errorRef, index) =>
    activeBinding?.transactionApi.getErrorNodeId?.(errorRef, index),
  getErrorOperation: (errorRef, index) =>
    activeBinding?.transactionApi.getErrorOperation?.(errorRef, index),
  getErrorPropName: (errorRef, index) =>
    activeBinding?.transactionApi.getErrorPropName?.(errorRef, index),
};

const delegatingTreeManipulationApi: TreeManipulationApi = createDelegatingProxy<TreeManipulationApi>(
  () => activeBinding?.treeManipulationApi ?? null,
  (prop) => (prop === "createNode" ? {} : undefined)
);

const delegatingStructuredDataApi: StructuredDataApi = createDelegatingProxy<StructuredDataApi>(
  () => activeBinding?.outgoingSDApi ?? null,
  (prop) => {
    if (prop === "createObject" || prop === "createArray") return {};
    if (prop === "getObject") return {};
    if (prop === "getArray") return [];
    return undefined;
  }
);

const noopAnchorNodeEvents: AnchorManipulationEventApi = {
  onAnchorNodeBoolPropChange: (_nodeRef: AnNodeRef, _fieldName: InternedStringRef, _val: boolean) => {},
  onAnchorNodeIntPropChange: (_nodeRef: AnNodeRef, _fieldName: InternedStringRef, _val: number) => {},
  onAnchorNodeFloatPropChange: (_nodeRef: AnNodeRef, _fieldName: InternedStringRef, _val: number) => {},
  onAnchorNodeStringPropChange: (_nodeRef: AnNodeRef, _fieldName: InternedStringRef, _val: string) => {},
  onAnchorNodeNullPropChange: (_nodeRef: AnNodeRef, _fieldName: InternedStringRef) => {},
  onAnchorNodeArrayPropChange: (_nodeRef: AnNodeRef, _fieldName: InternedStringRef, _val: object) => {},
  onAnchorNodeObjectPropChange: (_nodeRef: AnNodeRef, _fieldName: InternedStringRef, _val: object) => {},
};

function recordDeclaredField(
  componentNameRef: InternedStringRef,
  fieldNameRef: InternedStringRef,
  output: boolean
): void {
  const compName = sharedInterner.getStringByInternedRef(componentNameRef);
  const fieldName = sharedInterner.getStringByInternedRef(fieldNameRef);
  if (!compName || !fieldName) {
    return;
  }
  const record = declaredComponents.find((entry) => entry.name === compName);
  if (!record) {
    return;
  }
  const target = output ? record.outputFields : record.inputFields;
  if (!target.includes(fieldName)) {
    target.push(fieldName);
  }
}

const componentDeclarationApi: ComponentDeclaration = {
  declareComponent: (componentNameRef, extendsRef, libraryNameRef) => {
    const name = sharedInterner.getStringByInternedRef(componentNameRef) ?? String(componentNameRef);
    const extendsName =
      sharedInterner.getStringByInternedRef(extendsRef) ?? String(extendsRef ?? "Group");
    const libraryName =
      libraryNameRef !== undefined
        ? sharedInterner.getStringByInternedRef(libraryNameRef)
        : undefined;
    const existingIdx = declaredComponents.findIndex((entry) => entry.name === name);
    const nextRecord: DeclaredMainComponentRecord = {
      nameRef: componentNameRef,
      name,
      extendsRef,
      extendsName,
      ...(libraryNameRef !== undefined ? { libraryNameRef } : {}),
      ...(libraryName !== undefined ? { libraryName } : {}),
      inputFields: [],
      outputFields: [],
    };
    if (existingIdx !== -1) {
      declaredComponents[existingIdx] = nextRecord;
    } else {
      declaredComponents.push(nextRecord);
    }
  },
  addStringField: (compRef, fieldRef, _alwaysNotify, output) => {
    recordDeclaredField(compRef, fieldRef, Boolean(output));
  },
  addIntField: (compRef, fieldRef, _alwaysNotify, output) => {
    recordDeclaredField(compRef, fieldRef, Boolean(output));
  },
  addFloatField: (compRef, fieldRef, _alwaysNotify, output) => {
    recordDeclaredField(compRef, fieldRef, Boolean(output));
  },
  addBooleanField: (compRef, fieldRef, _alwaysNotify, output) => {
    recordDeclaredField(compRef, fieldRef, Boolean(output));
  },
  addArrayField: (compRef, fieldRef, _alwaysNotify, output) => {
    recordDeclaredField(compRef, fieldRef, Boolean(output));
  },
  addObjectField: (compRef, fieldRef, _alwaysNotify, output) => {
    recordDeclaredField(compRef, fieldRef, Boolean(output));
  },
  commit: () => {},
};

const setupApi = {
  initApiObject: (apiObj: CapturedSetupApiObject) => {
    capturedSetupApi = apiObj;
  },
};

export function getSharedStringInterner(): InternStringApi & {
  getStringByInternedRef: (ref: InternedStringRef) => string | undefined;
} {
  return sharedInterner;
}

export function installNativeBridgeOnRokuGlobal(rokuGlobal: Record<string, unknown>): void {
  rokuGlobal.InternStringApi = sharedInterner;
  rokuGlobal.TreeManipulationApi = delegatingTreeManipulationApi;
  rokuGlobal.Transaction = delegatingTransactionApi;
  rokuGlobal.StructuredDataApi = delegatingStructuredDataApi;
  rokuGlobal.AnchorManipulationEventApi = noopAnchorNodeEvents;
  rokuGlobal.ComponentDeclarationApi = componentDeclarationApi;
  rokuGlobal.Setup = setupApi;
  rokuGlobal.TmErrorReason = rokuGlobal.TmErrorReason ?? { UNKNOWN: 0 };
  rokuGlobal.TmErrorResult = rokuGlobal.TmErrorResult ?? { OK: 0 };
}

export function attachNativeBridgeHost(binding: NativeBridgeHostBinding): () => void {
  activeBinding = binding;
  if (transactionErrorCallback) {
    binding.transactionApi.setErrorCallback?.(transactionErrorCallback);
  }
  return () => {
    if (activeBinding === binding) {
      activeBinding = null;
    }
  };
}

export function getPrimaryDeclaredMainComponent(): DeclaredMainComponentRecord | null {
  if (declaredComponents.length === 0) {
    return null;
  }
  return (
    declaredComponents.find((entry) => !entry.libraryName) ?? declaredComponents[0] ?? null
  );
}

export function getDeclaredMainComponents(): readonly DeclaredMainComponentRecord[] {
  return declaredComponents;
}

export function getCapturedSetupApi(): CapturedSetupApiObject | null {
  return capturedSetupApi;
}

export function hasRegisteredMainComponent(): boolean {
  return Boolean(capturedSetupApi?.anchorNode && getPrimaryDeclaredMainComponent());
}

export function resetNativeBridgeDeclarations(): void {
  declaredComponents = [];
  capturedSetupApi = null;
  activeBinding = null;
  transactionErrorCallback = null;
}

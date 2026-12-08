import type { InternStringApi, InternedStringRef } from "@roku-sdk/interfaces";

export function createStringInterner(): InternStringApi & {
  getStringByInternedRef: (ref: InternedStringRef) => string | undefined;
} {
  const internMap = new Map<string, InternedStringRef>();
  const reverseMap = new Map<InternedStringRef, string>();

  const internString = (str: string): InternedStringRef => {
    const existing = internMap.get(str);
    if (existing) {
      return existing;
    }
    const ref: InternedStringRef = {};
    internMap.set(str, ref);
    reverseMap.set(ref, str);
    return ref;
  };

  const getStringByInternedRef = (ref: InternedStringRef): string | undefined => {
    return reverseMap.get(ref);
  };

  return {
    internString,
    getStringByInternedRef,
  };
}

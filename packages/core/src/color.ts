const HEX_0X_RE = /^0x([0-9a-f]{6}|[0-9a-f]{8})$/i;
const HEX_HASH_RE = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;

export function parseRsgColor(value: string | number | null | undefined): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }

  if (typeof value === "number") {
    const unsigned = value >>> 0;
    return `#${unsigned.toString(16).padStart(8, "0")}`;
  }

  const trimmed = value.trim();
  const oxMatch = HEX_0X_RE.exec(trimmed);
  if (oxMatch) {
    return `#${oxMatch[1]}`;
  }

  const hashMatch = HEX_HASH_RE.exec(trimmed);
  if (hashMatch) {
    return `#${hashMatch[1]}`;
  }

  return trimmed || undefined;
}

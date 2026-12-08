const PKG_PREFIX = "pkg:/";

export function resolveAssetUrl(uri: string, pkgBaseUrl = ""): string {
  if (!uri.startsWith(PKG_PREFIX)) {
    return uri;
  }

  const relativePath = uri.slice(PKG_PREFIX.length).replace(/^\/+/, "");
  const cleanBase = pkgBaseUrl.replace(/\/+$/, "");
  return `${cleanBase}/${relativePath}`;
}

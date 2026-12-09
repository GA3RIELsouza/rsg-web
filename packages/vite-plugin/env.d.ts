declare module "virtual:rsg-web/manifest" {
  export type ManifestResolution = import("./dist/manifest.js").ManifestResolution;
  export type ParsedRsgManifest = import("./dist/manifest.js").ParsedRsgManifest;

  export interface VirtualRsgManifestAppInfo {
    title?: string;
    subtitle?: string;
    version?: string;
  }

  export interface VirtualRsgManifestModule {
    manifest: Record<string, string>;
    parsed: ParsedRsgManifest | null;
    appInfo: VirtualRsgManifestAppInfo;
  }

  export const manifest: Record<string, string>;
  export const parsed: ParsedRsgManifest | null;
  export const appInfo: VirtualRsgManifestAppInfo;

  const value: VirtualRsgManifestModule;
  export default value;
}

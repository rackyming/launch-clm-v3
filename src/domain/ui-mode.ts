export type UiMode = "visual" | "table";

export const UI_MODE_STORAGE_KEY = "yz.uiMode";
export const UI_MODE_COOKIE = "yz_ui_mode";
export const ZOOM_STORAGE_KEY = "yz.zoom";
export const ZOOM_COOKIE = "yz_zoom";

export type ZoomLevel = "coarse" | "fine";

export function parseZoom(value: string | null | undefined): ZoomLevel | null {
  if (value === "coarse" || value === "fine") return value;
  return null;
}

/** URL query wins, then the device cookie, then the account field, then coarse. */
export function resolveZoom(input: { query?: string | null; cookie?: string | null; stored?: string | null } = {}): ZoomLevel {
  return parseZoom(input.query) || parseZoom(input.cookie) || parseZoom(input.stored) || "coarse";
}

export const DUAL_MODE_MODULES = ["01", "03", "04", "05", "14", "21"] as const;

export function parseUiMode(value: string | null | undefined): UiMode | null {
  if (value === "visual" || value === "table") return value;
  return null;
}

/**
 * First visit has neither a device choice nor an account field, and opens in
 * graphical mode. When both exist, the device value wins; callers pass the
 * account field as `stored` only when the device has not chosen yet.
 */
export function resolveUiMode(input: { cookie?: string | null; stored?: string | null } = {}): UiMode {
  return parseUiMode(input.cookie) || parseUiMode(input.stored) || "visual";
}

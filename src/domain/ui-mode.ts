export type UiMode = "visual" | "table";

export const UI_MODE_STORAGE_KEY = "yz.uiMode";
export const UI_MODE_COOKIE = "yz_ui_mode";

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

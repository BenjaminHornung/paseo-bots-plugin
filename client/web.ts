import { Platform } from "react-native";

const settingsKey = "@paseo:app-settings";
type WebFontPreferences = {
  localStorage?: { getItem(key: string): string | null };
  addEventListener?(event: string, listener: () => void): void;
  removeEventListener?(event: string, listener: () => void): void;
};

export function getUiFontSize(): number {
  if (Platform.OS !== "web") return 15;
  try {
    const { localStorage } = globalThis as unknown as WebFontPreferences;
    const settings = JSON.parse(localStorage?.getItem(settingsKey) ?? "{}");
    const size = settings.uiBaseFontSize;
    if (typeof size === "number" && Number.isFinite(size)) return Math.min(21, Math.max(10, size));
  } catch {
    // A restricted or empty browser profile uses the host's default size.
  }
  return 14;
}

export function subscribeToUiFontSize(listener: () => void) {
  if (Platform.OS !== "web") return () => {};
  const web = globalThis as unknown as WebFontPreferences;
  web.addEventListener?.("storage", listener);
  web.addEventListener?.("focus", listener);
  return () => {
    web.removeEventListener?.("storage", listener);
    web.removeEventListener?.("focus", listener);
  };
}

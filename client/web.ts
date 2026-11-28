import { Platform } from "react-native";
import type { ReviewAnchor } from "./review-position";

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

type WebAnchorElement = {
  parentElement: WebAnchorElement | null;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  querySelectorAll(selector: string): Iterable<WebAnchorElement>;
};

export function readComposerAnchor(marker: unknown): ReviewAnchor | null {
  if (Platform.OS !== "web") return null;
  let pane = (marker as WebAnchorElement | null)?.parentElement;
  while (pane) {
    const composers = [...pane.querySelectorAll('[data-testid="message-input-root"]')]
      .map((node) => node.getBoundingClientRect()).filter(({ width, height }) => width > 0 && height > 0);
    if (composers.length > 1) return null;
    if (composers.length === 1) {
      const [{ left, width, top }] = composers;
      return { left, width, top, boundaryTop: Math.max(0, pane.getBoundingClientRect().top) };
    }
    pane = pane.parentElement;
  }
  return null;
}

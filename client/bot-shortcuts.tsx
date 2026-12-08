import { useSyncExternalStore } from "react";
import * as plugin from "@getpaseo/plugin/client";
import { messages } from "./strings";

export type ShortcutTarget = "previous" | "next" | number;

// These 0.20 client capabilities are optional on the older supported hosts.
type ShortcutClient = plugin.PluginClientContext & {
  addAction?(action: { id: string; title: ReturnType<typeof messages.message>; context: "global" }): () => void;
  addKeybinding?(binding: { action: string; combo: string }): () => void;
};
const useActionHandler = (plugin as typeof plugin & {
  useActionHandler?: (action: string, handler: () => void, options: { enabled: boolean }) => void;
}).useActionHandler;

const shortcuts = [
  { id: "bot.previous", combo: "Alt+K", target: "previous", title: messages.message("shortcutPreviousBot") },
  { id: "bot.next", combo: "Alt+J", target: "next", title: messages.message("shortcutNextBot") },
  // Paseo's plugin action handler receives the action ID, so each position needs its own action.
  ...Array.from({ length: 9 }, (_, index) => {
    const position = index + 1;
    return { id: `bot.position.${position}`, combo: `Alt+B ${position}`, target: position,
      title: messages.message("shortcutBotPosition", { position }) };
  }),
] as const;

export function registerBotShortcuts(client: ShortcutClient) {
  if (!client.addAction || !client.addKeybinding || !useActionHandler) return;
  const cleanup: (() => void)[] = [];
  for (const { id, combo, title } of shortcuts) {
    cleanup.push(client.addAction({ id, title, context: "global" }),
      client.addKeybinding({ action: id, combo }));
  }
  return () => { for (const dispose of cleanup.reverse()) dispose(); };
}

function terminalFocused() {
  // Match Paseo 0.20's terminal focus detection. The plugin API has no terminal focus scope.
  return Boolean(globalThis.document?.activeElement?.closest("[data-testid='terminal-surface'], .xterm"));
}

function subscribeToFocus(update: () => void) {
  const doc = globalThis.document;
  doc?.addEventListener("focusin", update);
  doc?.addEventListener("focusout", update);
  return () => {
    doc?.removeEventListener("focusin", update);
    doc?.removeEventListener("focusout", update);
  };
}

function ShortcutHandler({ action, run, enabled }: { action: string; run(): void; enabled: boolean }) {
  useActionHandler?.(action, run, { enabled });
  return null;
}

export function BotShortcutHandlers({ canCycle, onSelect }: { canCycle: boolean; onSelect(target: ShortcutTarget): void }) {
  const inTerminal = useSyncExternalStore(subscribeToFocus, terminalFocused, () => false);
  return shortcuts.map(({ id, target }) => <ShortcutHandler key={id} action={id}
    enabled={!inTerminal && (typeof target === "number" || canCycle)} run={() => onSelect(target)} />);
}

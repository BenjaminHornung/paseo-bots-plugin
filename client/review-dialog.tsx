import { useCallback, useRef, type ReactNode } from "react";
import { Modal } from "@getpaseo/plugin/client/ui";
import { Platform, View } from "react-native";
import { readableMuted } from "./colors";
import { ModalText, useUiMetrics, type Theme } from "./ui";

export function ReviewDialog({ open, title, owner, theme, onClose, children }: {
  open: boolean; title: string; owner: string; theme: Theme;
  onClose(): void; children: ReactNode;
}) {
  const { inset } = useUiMetrics();
  const { foregroundMuted, foreground, surface0 } = theme.colors;
  const labelledDialog = useRef<HTMLElement>(null);
  const labelHostDialog = useCallback((node: View | null) => {
    if (Platform.OS !== "web") return;
    const previous = labelledDialog.current;
    if (previous?.getAttribute("aria-label") === title) previous.removeAttribute("aria-label");
    labelledDialog.current = null;
    const dialog = (node as unknown as HTMLElement | null)?.closest<HTMLElement>('dialog, [role="dialog"]');
    if (!dialog || dialog.hasAttribute("aria-labelledby") || dialog.hasAttribute("aria-label")) return;
    dialog.setAttribute("aria-label", title);
    labelledDialog.current = dialog;
  }, [title]);
  return <Modal open={open} title={title} onOpenChange={(next) => { if (!next) onClose(); }}>
    <Modal.Content contentContainerStyle={{ paddingHorizontal: inset, gap: 12 }}>
      <View ref={labelHostDialog} testID="paseo-bots-review-dialog" style={{ gap: 12, minWidth: 0 }}>
        <ModalText theme={theme} size="caption" color={readableMuted(foregroundMuted, foreground, surface0)} wrap>{owner}</ModalText>
        {children}
      </View>
    </Modal.Content>
  </Modal>;
}

// Adapted from React Native Reusables select.tsx at 7df9e76. See LICENSE.
import { useCallback, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { Platform, Pressable, View, type ViewStyle } from "react-native";

import { SelectPopup } from "../select-popup";
import { ModalText, useFieldStyle, useUiMetrics, type Theme } from "../ui";

const row: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 8 };

function SelectValue({ style, ...props }: ComponentProps<typeof View>) {
  return <View {...props} style={[{ flex: 1, minWidth: 0 }, style]} />;
}

function SelectTrigger({ style, children, iconColor, ...props }: Omit<ComponentProps<typeof Pressable>, "style" | "children"> & {
  style?: ViewStyle; iconColor: string; children?: ReactNode;
}) {
  return <Pressable {...props} accessibilityRole="button" style={[row, style]}>
    {children}
    <Icon name="ChevronDown" aria-hidden size={13} color={iconColor} />
  </Pressable>;
}

function SelectViewport({ children }: { children: ComponentProps<typeof View>["children"] }) {
  return Platform.OS === "web" ? children : <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>;
}

function SelectItem({ label, selected, onSelect, children, minHeight, activeColor, indicatorColor }: {
  label: string; selected: boolean; onSelect(): void; children: ComponentProps<typeof View>["children"];
  minHeight: number; activeColor: string; indicatorColor: string;
}) {
  const web = Platform.OS === "web";
  return <Pressable role={web ? "option" : "button"} tabIndex={web ? -1 : undefined}
    accessibilityLabel={label} aria-selected={web ? selected : undefined} accessibilityState={{ selected }}
    onPress={onSelect}
    style={({ hovered, pressed, focused }: { hovered?: boolean; pressed: boolean; focused?: boolean }) => ({
      ...row, minHeight, paddingStart: 8, paddingEnd: 32,
      backgroundColor: hovered || pressed || focused ? activeColor : "transparent",
      outlineOffset: web ? -2 : undefined,
    })}>
    {children}
    {selected && <View aria-hidden pointerEvents="none" style={{ position: "absolute", end: 8 }}>
      <Icon name="Check" size={13} color={indicatorColor} />
    </View>}
  </Pressable>;
}

export type SelectProps<Value extends string> = {
  theme: Theme; label: string; value: Value; choices: readonly { value: Value; label: string }[];
  onChange(value: Value): void; disabled?: boolean; expanded: boolean; onToggle(): void; onClose(): void;
  controlRef?: Ref<View>; descriptionId?: string; error?: string; fillHeight?: boolean; wrapValue?: boolean;
  displayValue?: string; placeholder?: string;
};

export function Select<Value extends string>({ theme, label, value, choices, onChange, disabled, expanded, onToggle, onClose,
  controlRef, descriptionId, error, fillHeight, wrapValue, displayValue, placeholder,
}: SelectProps<Value>) {
  const { target } = useUiMetrics();
  const anchor = useRef<View>(null);
  const [focused, setFocused] = useState(false);
  const { frame } = useFieldStyle(theme, focused || expanded, !!error);
  const setAnchor = useCallback((node: View | null) => {
    anchor.current = node;
    if (typeof controlRef === "function") return controlRef(node);
    if (controlRef) controlRef.current = node;
  }, [controlRef]);
  const popupId = useId();
  const visible = expanded && !disabled;
  const web = Platform.OS === "web";
  useLayoutEffect(() => {
    if (expanded && disabled) onClose();
  }, [expanded, disabled, onClose]);
  const selectedLabel = displayValue ?? choices.find((choice) => choice.value === value)?.label;
  const showingPlaceholder = selectedLabel === undefined && !value && !!placeholder;
  const valueLabel = selectedLabel ?? (value || placeholder || "—");
  const line = (text: string, wrap = false, muted = false): ReactNode => <SelectValue>
    <ModalText theme={theme} numberOfLines={wrap ? undefined : 1} wrap={wrap} muted={muted}>{text}</ModalText>
  </SelectValue>;
  return <>
    <SelectTrigger ref={setAnchor} accessibilityLabel={label} accessibilityValue={{ text: valueLabel }}
      iconColor={theme.colors.foregroundMuted}
      aria-describedby={descriptionId} aria-invalid={!!error || undefined} accessibilityHint={!web ? error : undefined}
      aria-haspopup={web ? "listbox" : undefined} aria-controls={web && visible ? popupId : undefined}
      accessibilityState={{ expanded: visible, disabled }} disabled={disabled} onPress={onToggle}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ ...frame, flexGrow: fillHeight ? 1 : undefined, opacity: disabled ? 0.55 : 1 }}>
      {line(valueLabel, wrapValue, showingPlaceholder)}
    </SelectTrigger>
    {visible && <SelectPopup anchor={anchor} id={popupId} label={label} theme={theme} onClose={onClose}
      desiredHeight={Math.min(180, choices.length * target + 2)}>
      <SelectViewport>
        {choices.map((item) => <SelectItem key={item.value} label={item.label} selected={value === item.value}
          minHeight={target} activeColor={theme.colors.surface1} indicatorColor={theme.colors.accent}
          onSelect={() => {
            if (web) (anchor.current as unknown as HTMLElement)?.focus({ preventScroll: true });
            if (item.value !== value) onChange(item.value);
            onClose();
          }}>
          {line(item.label, wrapValue)}
        </SelectItem>)}
      </SelectViewport>
    </SelectPopup>}
  </>;
}

// Adapted from React Native Reusables select.tsx at 7df9e76. See LICENSE.
import { Fragment, useCallback, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { Platform, Pressable, View, type ViewStyle } from "react-native";

import { SelectPopup } from "../select-popup";
import { Button, ModalText, useFieldStyle, useUiMetrics, type Theme } from "../ui";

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

function SelectItem({ label, selected, disabled, onSelect, children, minHeight, activeColor, indicatorColor }: {
  label: string; selected: boolean; disabled?: boolean; onSelect(): void; children: ComponentProps<typeof View>["children"];
  minHeight: number; activeColor: string; indicatorColor: string;
}) {
  const web = Platform.OS === "web";
  return <Pressable role={web ? "option" : "button"} tabIndex={web ? -1 : undefined}
    accessibilityLabel={label} aria-selected={web ? selected : undefined} accessibilityState={{ selected, disabled }} disabled={disabled}
    ref={web ? (node) => (node as unknown as HTMLElement | null)?.setAttribute("title", label) : undefined}
    onPress={onSelect}
    style={({ hovered, pressed, focused }: { hovered?: boolean; pressed: boolean; focused?: boolean }) => ({
      ...row, minHeight, paddingStart: 8, paddingEnd: 32,
      backgroundColor: !disabled && (hovered || pressed || focused) ? activeColor : "transparent",
      opacity: disabled ? 0.55 : 1,
      outlineOffset: web ? -2 : undefined,
    })}>
    {children}
    {selected && <View aria-hidden pointerEvents="none" style={{ position: "absolute", end: 8 }}>
      <Icon name="Check" size={13} color={indicatorColor} />
    </View>}
  </Pressable>;
}

export type SelectProps<Value extends string> = {
  theme: Theme; label: string; value: Value; choices: readonly { value: Value; label: string; detail?: string; disabled?: boolean }[];
  groupLabel?: string; separateLast?: boolean;
  onChange(value: Value): void; disabled?: boolean; expanded: boolean; onToggle(): void; onClose(): void;
  controlRef?: Ref<View>; descriptionId?: string; error?: string; fillHeight?: boolean;
  displayValue?: string; placeholder?: string;
};

export function Select<Value extends string>({ theme, label, value, choices, onChange, disabled, expanded, onToggle, onClose,
  controlRef, descriptionId, error, fillHeight, displayValue, placeholder, groupLabel, separateLast,
}: SelectProps<Value>) {
  const { target } = useUiMetrics();
  const anchor = useRef<View>(null);
  const [focused, setFocused] = useState(false);
  const options = placeholder === undefined ? choices : choices.filter(({ value }) => value !== "");
  const inactive = disabled || options.length === 0;
  const visible = expanded && !inactive;
  const web = Platform.OS === "web";
  const selectedLabel = displayValue ?? options.find((choice) => choice.value === value)?.label;
  const showingPlaceholder = selectedLabel === undefined && !value;
  const valueLabel = selectedLabel ?? (value || placeholder || "—");
  const { frame } = useFieldStyle(theme, focused || visible, !!error);
  const setAnchor = useCallback((node: View | null) => {
    anchor.current = node;
    if (web && node) (node as unknown as HTMLElement).setAttribute("title", valueLabel);
    if (typeof controlRef === "function") return controlRef(node);
    if (controlRef) controlRef.current = node;
  }, [controlRef, valueLabel, web]);
  const popupId = useId();
  useLayoutEffect(() => {
    if (expanded && inactive) onClose();
  }, [expanded, inactive, onClose]);
  const line = (text: string, muted = false): ReactNode => <SelectValue>
    <ModalText theme={theme} numberOfLines={1} muted={muted}>{text}</ModalText>
  </SelectValue>;
  return <>
    <SelectTrigger ref={setAnchor} accessibilityLabel={label} accessibilityValue={{ text: valueLabel }}
      iconColor={theme.colors.foregroundMuted}
      aria-describedby={descriptionId} aria-invalid={!!error || undefined} accessibilityHint={!web ? error : undefined}
      aria-haspopup={web && options.length ? "listbox" : undefined} aria-controls={web && visible ? popupId : undefined}
      accessibilityState={{ expanded: visible, disabled: inactive }} disabled={inactive} onPress={onToggle}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ ...frame, flexGrow: fillHeight ? 1 : undefined, opacity: inactive ? 0.55 : 1 }}>
      {line(valueLabel, showingPlaceholder)}
    </SelectTrigger>
    {visible && <SelectPopup anchor={anchor} id={popupId} label={label} theme={theme} onClose={onClose}
      desiredHeight={Math.min(groupLabel ? 240 : 180, options.length * target + options.filter(({ detail }) => detail).length * 14 + (groupLabel ? 25 : 2))}>
      <SelectViewport>
        {groupLabel && <View style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
          <ModalText theme={theme} muted size="caption">{groupLabel}</ModalText>
        </View>}
        {options.map((item, index) => <Fragment key={item.value}>
          {separateLast && index === options.length - 1 && <View aria-hidden
            style={{ borderTopWidth: 1, borderTopColor: theme.colors.border }} />}
          <SelectItem label={item.detail ? item.label + " · " + item.detail : item.label} selected={value === item.value} disabled={item.disabled}
            minHeight={target + (item.detail ? 14 : 0)} activeColor={theme.colors.surface1} indicatorColor={theme.colors.accent}
            onSelect={() => {
              if (item.disabled) return;
              if (web) (anchor.current as unknown as HTMLElement)?.focus({ preventScroll: true });
              if (item.value !== value) onChange(item.value);
              onClose();
            }}>
            {item.detail ? <SelectValue>
              <ModalText theme={theme} numberOfLines={1}>{item.label}</ModalText>
              <ModalText theme={theme} muted size="caption" numberOfLines={1}>{item.detail}</ModalText>
            </SelectValue> : line(item.label)}
          </SelectItem>
        </Fragment>)}
      </SelectViewport>
    </SelectPopup>}
  </>;
}

export function AgentModelSelect({ theme, labels, profiles, profileId, pending, unavailable, retry, prefillProfiles, onChange, children }: {
  theme: Theme;
  labels: { field: string; manual: string; profiles: string };
  profiles: readonly { id: string; name: string }[];
  prefillProfiles?: boolean;
  profileId?: string; pending?: boolean; unavailable?: string; retry?: { label: string; run(): void };
  onChange(reference: { profileId: string } | undefined): void; children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const profile = profiles.find(({ id }) => id === profileId);
  const choices = profiles.map(({ id, name }) => ({ value: "profile:" + id, label: name }));
  return <View style={{ gap: 8 }}>
    <ModalText theme={theme} strong size="caption">{labels.field}</ModalText>
    <Select theme={theme} label={labels.field} value={profileId ? "profile:" + profileId : "manual"}
      choices={[...choices, { value: "manual", label: labels.manual }]}
      displayValue={profileId ? profile?.name ?? profileId : undefined}
      groupLabel={choices.length ? labels.profiles : undefined} separateLast={choices.length > 0}
      error={unavailable} disabled={pending} expanded={expanded}
      onToggle={() => setExpanded((value) => !value)} onClose={() => setExpanded(false)}
      onChange={(value) => onChange(value === "manual" ? undefined : { profileId: value.slice("profile:".length) })} />
    {unavailable && <ModalText theme={theme} size="caption">{unavailable}</ModalText>}
    {retry && <View style={{ alignItems: "flex-start" }}>
      <Button theme={theme} label={retry.label} outline onPress={retry.run} />
    </View>}
    {(!profileId || prefillProfiles) && children}
  </View>;
}

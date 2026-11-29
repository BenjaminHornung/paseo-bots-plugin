import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import type { Bot } from "../shared/bots";
import type { AssistantData } from "./data";
import { getUiTypography, subscribeToUiTypography } from "./web";

export type Theme = PluginHostProps["theme"];
export const row = { flexDirection: "row" as const, gap: 8, alignItems: "center" as const };
export const wrapRow = { ...row, flexWrap: "wrap" as const };

const uiMetrics = createContext<ReturnType<typeof getUiTypography> & { target: number; inset: number } | null>(null);

export function UiMetrics({ compact, children }: { compact: boolean; children: ReactNode }) {
  const typography = useSyncExternalStore(subscribeToUiTypography, getUiTypography, getUiTypography);
  const target = Math.max(compact ? 44 : 32, Math.ceil(typography.fontSize * 1.4) + 12);
  return <uiMetrics.Provider value={{ ...typography, target, inset: compact ? 16 : 24 }}>{children}</uiMetrics.Provider>;
}

export function useUiMetrics() {
  return useContext(uiMetrics) ?? { ...getUiTypography(), target: 44, inset: 16 };
}

export function ModalText({ theme, children, muted, strong, size = "body", numberOfLines }: {
  theme: Theme; children: ReactNode; muted?: boolean; strong?: boolean; size?: "body" | "caption" | "title"; numberOfLines?: number;
}) {
  const { fontFamily, fontSize } = useUiMetrics();
  const sizePoints = size === "title" ? fontSize + 4 : size === "caption" ? Math.max(10, fontSize - 2) : fontSize;
  return <Text numberOfLines={numberOfLines} style={{ color: muted ? theme.colors.foregroundMuted : theme.colors.foreground,
    fontFamily, fontSize: sizePoints, lineHeight: Math.ceil(sizePoints * 1.5), fontWeight: strong ? "600" : "400" }}>{children}</Text>;
}

export function ModalLoading({ theme, label }: { theme: Theme; label: string }) {
  return <View accessibilityRole="progressbar" accessibilityLabel={label}
    style={{ minHeight: 128, alignItems: "center", justifyContent: "center" }} testID="paseo-bots-settings-loading">
    <ActivityIndicator color={theme.colors.foregroundMuted} size="small" />
  </View>;
}

export function ModalState({ theme, text, icon, children, error }: {
  theme: Theme; text: string; icon: string; children?: ReactNode; error?: boolean;
}) {
  return <View style={{ paddingVertical: 32, paddingHorizontal: 16, gap: 12, alignItems: "center", justifyContent: "center" }}>
    <Icon name={icon} size={18} color={theme.colors.foregroundMuted} />
    {error ? <Status theme={theme} text={text} /> : <ModalText theme={theme} muted>{text}</ModalText>}
    {children && <View style={{ ...wrapRow, justifyContent: "center", marginTop: 4 }}>{children}</View>}
  </View>;
}


export function Portrait({ bot, size = 36 }: { bot: Pick<Bot, "portrait" | "color">; size?: number }) {
  const { color, portrait } = bot;
  const rgb = [1, 3, 5].map((part) => parseInt(color.slice(part, part + 2), 16) / 255);
  const light = rgb.map((value) => value < 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const eye = 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2] > 0.18 ? "#15231D" : "#FFFAF3";
  const shape = {
    bean: { width: .82, height: .76, rotation: "-9deg", round: .39 },
    square: { width: .76, height: .76, rotation: "6deg", round: .23 },
    sprout: { width: .83, height: .64, rotation: "-4deg", round: .36 },
    pebble: { width: .69, height: .82, rotation: "20deg", round: .37 },
  }[portrait];
  return (
    <View accessible={false} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: shape.width * size, height: shape.height * size, borderRadius: shape.round * size,
        backgroundColor: color, transform: [{ rotate: shape.rotation }] }}>
        {portrait === "sprout" && <View style={{ position: "absolute", left: size * .33, top: -size * .08,
          width: size * .26, height: size * .17, borderRadius: size * .12, backgroundColor: color, transform: [{ rotate: "-30deg" }] }} />}
      </View>
      <View style={{ position: "absolute", top: size * .47, flexDirection: "row", gap: size * .1 }}>
        {[0, 1].map((index) => <View key={index} style={{ width: size * .063, height: size * .13,
          borderRadius: size * .04, backgroundColor: eye }} />)}
      </View>
    </View>
  );
}

export function Button({ theme, label, onPress, icon, primary, danger, disabled, iconOnly, busy, quiet, outline }: {
  theme: Theme; label: string; onPress(): void; icon?: string; primary?: boolean; danger?: boolean;
  disabled?: boolean; iconOnly?: boolean; busy?: boolean; quiet?: boolean; outline?: boolean;
}) {
  const { colors } = theme;
  const { fontFamily, fontSize, target } = useUiMetrics();
  const [focused, setFocused] = useState(false);
  const filled = primary && !danger;
  const tint = filled ? colors.accentForeground : danger && primary ? colors.statusDanger
    : quiet || iconOnly ? colors.foregroundMuted : colors.foreground;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy} onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) => ({
        ...row, justifyContent: "center", minHeight: target, minWidth: target, paddingHorizontal: iconOnly ? 0 : 12,
        backgroundColor: filled ? colors.accent : pressed || hovered ? colors.surface2 : iconOnly || quiet || outline ? "transparent" : colors.surface1,
        borderWidth: 1, borderRadius: 8,
        borderColor: focused ? colors.accent : danger && primary ? colors.statusDanger : iconOnly || quiet || filled ? "transparent" : outline ? colors.foregroundMuted : colors.border,
        opacity: disabled && !busy ? .5 : filled && (pressed || hovered) ? .86 : 1,
      })}>
      {busy ? <ActivityIndicator size={14} color={tint} /> : icon && <Icon name={icon} size={16} color={tint} />}
      {!iconOnly && <Text style={{ color: tint, fontWeight: primary ? "600" : "500", fontFamily, fontSize }}>{label}</Text>}
    </Pressable>
  );
}

export function ActionBar({ leading, children }: { leading?: ReactNode; children: ReactNode }) {
  return <View style={{ ...wrapRow, justifyContent: leading ? "space-between" : "flex-end", paddingTop: 8 }}>
    {leading && <View style={wrapRow}>{leading}</View>}
    <View style={{ ...wrapRow, justifyContent: "flex-end", marginLeft: "auto" }}>{children}</View>
  </View>;
}

export function ConfirmDelete({ theme, data, title, onCancel, onDelete }: {
  theme: Theme; data: Pick<AssistantData, "t" | "error" | "pending">;
  title?: string; onCancel(): void; onDelete(): void;
}) {
  const { t, error, pending } = data;
  return <View style={{ gap: 16 }}>
    <ModalText theme={theme} strong>{title ?? t("removeItem")}</ModalText>
    <Status theme={theme} text={error} />
    <ActionBar>
      <Button theme={theme} outline label={t("cancel")} disabled={pending} onPress={onCancel} />
      <Button theme={theme} label={t("remove")} primary danger busy={pending} onPress={onDelete} />
    </ActionBar>
  </View>;
}

export function Field({ theme, label, placeholder, value, onChangeText, multiline, code, maxLength }: {
  theme: Theme; label: string; value: string; onChangeText(value: string): void;
  placeholder?: string; multiline?: boolean; code?: boolean; maxLength?: number;
}) {
  const { fontFamily, fontSize, target } = useUiMetrics();
  return (
    <View style={{ gap: 8 }}>
      <ModalText theme={theme} strong size="caption">{label}</ModalText>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} multiline={multiline}
        placeholder={placeholder} placeholderTextColor={theme.colors.foregroundMuted}
        autoCapitalize={code ? "none" : "sentences"} autoCorrect={!code} textAlignVertical={multiline ? "top" : "center"}
        maxLength={maxLength} style={{
          borderColor: theme.colors.border, borderWidth: 1, borderRadius: 8,
          minHeight: multiline ? Math.max(96, Math.ceil(fontSize * 6)) : Math.max(target, 36),
          paddingHorizontal: 12, paddingVertical: 8, color: theme.colors.foreground, backgroundColor: theme.colors.surface0,
          fontFamily, fontSize, lineHeight: Math.ceil(fontSize * 1.5),
        }} />
    </View>
  );
}

export function Muted({ theme, children }: { theme: Theme; children: ReactNode }) {
  return <ModalText theme={theme} size="caption" muted>{children}</ModalText>;
}

export function Status({ theme, text }: { theme: Theme; text?: string }) {
  const { fontFamily, fontSize } = useUiMetrics();
  return text ? <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger, fontFamily, fontSize }}>{text}</Text> : null;
}

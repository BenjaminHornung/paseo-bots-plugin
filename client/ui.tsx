import type { ReactNode } from "react";
import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { Bot } from "../shared/bots";

export type Theme = PluginHostProps["theme"];
export const row = { flexDirection: "row" as const, gap: 8, alignItems: "center" as const };
export const wrapRow = { ...row, flexWrap: "wrap" as const };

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

export function Button({ theme, label, onPress, icon, primary, danger, disabled, iconOnly }: {
  theme: Theme; label: string; onPress(): void; icon?: string; primary?: boolean; danger?: boolean;
  disabled?: boolean; iconOnly?: boolean;
}) {
  const { colors } = theme;
  const tint = danger ? colors.statusDanger : primary ? colors.accentForeground : colors.foreground;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress} style={({ pressed }) => ({
        ...row, justifyContent: "center", minHeight: 44, minWidth: 44, paddingHorizontal: iconOnly ? 0 : 12,
        backgroundColor: primary ? colors.accent : pressed ? colors.surface2 : "transparent",
        borderRadius: 9, opacity: disabled ? .5 : primary && pressed ? .85 : 1,
      })}>
      {icon && <Icon name={icon} size={16} color={tint} />}
      {!iconOnly && <Text style={{ color: tint, fontWeight: "600", fontSize: 13 }}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ theme, label, value, onChangeText, multiline, code, maxLength }: {
  theme: Theme; label: string; value: string; onChangeText(value: string): void;
  multiline?: boolean; code?: boolean; maxLength?: number;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: theme.colors.foreground, fontWeight: "600", fontSize: 13 }}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} multiline={multiline}
        autoCapitalize={code ? "none" : "sentences"} autoCorrect={!code} textAlignVertical={multiline ? "top" : "center"}
        maxLength={maxLength} style={{
          borderColor: theme.colors.border, borderWidth: 1, borderRadius: 9, minHeight: multiline ? 94 : 44,
          paddingHorizontal: 12, paddingVertical: 10, color: theme.colors.foreground, backgroundColor: theme.colors.surface1,
          fontSize: 16,
        }} />
    </View>
  );
}

export function Muted({ theme, children }: { theme: Theme; children: ReactNode }) {
  return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>{children}</Text>;
}

export function Status({ theme, text }: { theme: Theme; text?: string }) {
  return text ? <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>{text}</Text> : null;
}

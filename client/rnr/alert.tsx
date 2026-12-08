// Adapted from React Native Reusables alert.tsx at 7df9e76. See LICENSE.
import type { ComponentProps } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";

export function Alert({ style, children, icon, iconColor, ...props }: ComponentProps<typeof View> & {
  icon: string; iconColor: string;
}) {
  return <View accessibilityRole="alert" {...props} style={[{
    flexDirection: "row", alignItems: "flex-start", gap: 8, borderRadius: 8, padding: 8,
  }, style]}>
    <View aria-hidden style={{ marginTop: 2 }}><Icon name={icon} size={16} color={iconColor} /></View>
    <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
  </View>;
}

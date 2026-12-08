// Adapted from React Native Reusables text.tsx at 7df9e76. See LICENSE.
import type { ComponentProps } from "react";
import { Text as RNText, type TextStyle } from "react-native";

export function Text({ style, strong, ...props }: ComponentProps<typeof RNText> & { strong?: boolean }) {
  const fontWeight: TextStyle["fontWeight"] = strong ? "600" : "400";
  return <RNText {...props} style={[{ fontWeight }, style]} />;
}

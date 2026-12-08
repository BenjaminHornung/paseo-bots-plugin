// Adapted from React Native Reusables avatar.tsx at 7df9e76. See LICENSE.
import type { ComponentProps } from "react";
import { View } from "react-native";

export function Avatar({ size, style, ...props }: ComponentProps<typeof View> & { size: number }) {
  return <View {...props} style={[{ position: "relative", width: size, height: size }, style]} />;
}

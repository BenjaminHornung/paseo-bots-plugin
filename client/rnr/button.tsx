// Adapted from React Native Reusables button.tsx at 7df9e76. See LICENSE.
import type { ComponentProps } from "react";
import { Pressable } from "react-native";

const styles = {
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
} as const;

export function Button({ style, ...props }: ComponentProps<typeof Pressable>) {
  return <Pressable
    accessibilityRole="button"
    {...props}
    style={(state) => [styles.button, typeof style === "function" ? style(state) : style]}
  />;
}

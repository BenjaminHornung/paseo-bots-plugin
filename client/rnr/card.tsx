// Adapted from React Native Reusables card.tsx at 7df9e76. See LICENSE.
import type { ComponentProps, ComponentPropsWithRef } from "react";
import { View } from "react-native";

const styles = {
  card: { flexDirection: "column" },
  header: { flexDirection: "column", gap: 6, paddingHorizontal: 16 },
  content: { paddingHorizontal: 16 },
} as const;

export function Card({ style, ...props }: ComponentPropsWithRef<typeof View>) {
  return <View {...props} style={[styles.card, style]} />;
}

export function CardHeader({ style, ...props }: ComponentProps<typeof View>) {
  return <View {...props} style={[styles.header, style]} />;
}

export function CardContent({ style, ...props }: ComponentProps<typeof View>) {
  return <View {...props} style={[styles.content, style]} />;
}

export function CardFooter({ style, ...props }: ComponentProps<typeof View>) {
  return <View {...props} style={[{ flexDirection: "row", alignItems: "center" }, style]} />;
}

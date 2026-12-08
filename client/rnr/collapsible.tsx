// Adapted from React Native Reusables collapsible.tsx at 7df9e76. See LICENSE.
import type { ComponentProps } from "react";
import { Animated, Pressable, View } from "react-native";

export function Collapsible(props: ComponentProps<typeof View>) {
  return <View {...props} />;
}

export function CollapsibleTrigger({ expanded, ...props }: ComponentProps<typeof Pressable> & { expanded: boolean }) {
  return <Pressable {...props} accessibilityRole="button" accessibilityState={{ expanded }} />;
}

export function CollapsibleContent({ expanded, ...props }: ComponentProps<typeof Animated.View> & { expanded: boolean }) {
  return <Animated.View {...props} aria-hidden={!expanded}
    importantForAccessibility={expanded ? "auto" : "no-hide-descendants"} pointerEvents={expanded ? "auto" : "none"} />;
}

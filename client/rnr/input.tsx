// Adapted from React Native Reusables input.tsx at 7df9e76. See LICENSE.
import type { ComponentProps } from "react";
import { TextInput } from "@getpaseo/plugin/client/ui";

export function Input({ style, ...props }: ComponentProps<typeof TextInput>) {
  return <TextInput {...props} style={[{ opacity: props.editable === false ? 0.55 : 1 }, style]} />;
}

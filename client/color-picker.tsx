import { useMemo, useState } from "react";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { View, type GestureResponderEvent } from "react-native";
import { toHex, toHsv, type Hsv } from "./colors";
import { row, useUiMetrics, type Theme } from "./ui";

const columns = Array.from({ length: 24 }, (_, index) => index / 23);
const rows = Array.from({ length: 12 }, (_, index) => index / 11);
const takeGesture = () => true;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function ColorPicker({ theme, color, onChange, labels }: {
  theme: Theme; color: string; onChange(color: string): void;
  labels: { field: string; hue: string; hex: string };
}) {
  const { fontFamily, fontSize, target } = useUiMetrics();
  const [hsv, setHsv] = useState(() => toHsv(color));
  const [hex, setHex] = useState(color);
  const [fieldWidth, setFieldWidth] = useState(0);
  const [hueWidth, setHueWidth] = useState(0);
  const cells = useMemo(() => rows.map((y) => columns.map((saturation) =>
    toHex({ hue: hsv.hue, saturation, value: 1 - y }))), [hsv.hue]);

  function pick(next: Hsv) {
    const color = toHex(next);
    setHsv(next);
    setHex(color);
    onChange(color);
  }

  function pickField({ nativeEvent: { locationX, locationY } }: GestureResponderEvent) {
    if (fieldWidth) pick({ ...hsv, saturation: clamp(locationX / fieldWidth), value: 1 - clamp(locationY / 120) });
  }

  function pickHue({ nativeEvent: { locationX } }: GestureResponderEvent) {
    if (hueWidth) pick({ ...hsv, hue: 360 * clamp(locationX / hueWidth) });
  }

  const { colors } = theme;
  const marker = { position: "absolute" as const, width: 14, height: 14, borderRadius: 7,
    marginLeft: -7, marginTop: -7, borderWidth: 2, borderColor: hsv.value * (1 - hsv.saturation / 2) > .72 ? "#202020" : "#fff", backgroundColor: color };

  return <View style={{ gap: 12, padding: 16, borderWidth: 1, borderColor: colors.border,
    borderRadius: 12, backgroundColor: colors.surface1 }}>
    <View testID="paseo-bot-color-field" accessibilityLabel={labels.field}
      onLayout={({ nativeEvent }) => setFieldWidth(nativeEvent.layout.width)}
      onStartShouldSetResponder={takeGesture} onResponderGrant={pickField} onResponderMove={pickField}
      style={{ height: 120, borderRadius: 8, overflow: "hidden" }}>
      <View pointerEvents="none" style={{ flex: 1 }}>
        {cells.map((colors, index) => <View key={index} style={{ flex: 1, flexDirection: "row" }}>
          {colors.map((backgroundColor, column) => <View key={column} style={{ flex: 1, backgroundColor }} />)}
        </View>)}
        <View style={{ ...marker, left: hsv.saturation * fieldWidth, top: (1 - hsv.value) * 120 }} />
      </View>
    </View>
    <View style={{ ...row, gap: 12 }}>
      <View testID="paseo-bot-color-hue" accessibilityLabel={labels.hue}
        onLayout={({ nativeEvent }) => setHueWidth(nativeEvent.layout.width)}
        onStartShouldSetResponder={takeGesture} onResponderGrant={pickHue} onResponderMove={pickHue}
        style={{ flex: 1, height: target, justifyContent: "center" }}>
        <View pointerEvents="none" style={{ flexDirection: "row", height: 12, borderRadius: 6, overflow: "hidden" }}>
          {columns.map((position) => <View key={position} style={{ flex: 1,
            backgroundColor: toHex({ hue: position * 360, saturation: 1, value: 1 }) }} />)}
        </View>
        <View pointerEvents="none" style={{ ...marker, left: hsv.hue / 360 * hueWidth, top: target / 2,
          backgroundColor: toHex({ hue: hsv.hue, saturation: 1, value: 1 }) }} />
      </View>
      <TextInput accessibilityLabel={labels.hex} value={hex} maxLength={7}
        onBlur={() => setHex(color)} autoCorrect={false} autoCapitalize="characters"
        onChangeText={(text) => {
          const next = text.toUpperCase();
          setHex(next);
          if (/^#[0-9A-F]{6}$/.test(next)) {
            setHsv(toHsv(next));
            onChange(next);
          }
        }}
        style={{ width: Math.max(88, fontSize * 6), height: target, textAlign: "center", color: colors.foreground,
          backgroundColor: colors.surface0, borderWidth: 1, borderColor: colors.border,
          borderRadius: 8, fontFamily, fontSize, fontVariant: ["tabular-nums"] }} />
    </View>
  </View>;
}

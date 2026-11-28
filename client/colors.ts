export type Hsv = { hue: number; saturation: number; value: number };

export function toHsv(hex: string): Hsv {
  const [red, green, blue] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const value = Math.max(red, green, blue);
  const chroma = value - Math.min(red, green, blue);
  if (!chroma) return { hue: 0, saturation: 0, value };
  const sector = value === red ? (green - blue) / chroma
    : value === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4;
  return { hue: (sector * 60 + 360) % 360, saturation: chroma / value, value };
}

export function toHex({ hue, saturation, value }: Hsv): string {
  function channel(offset: number) {
    const sector = (offset + hue / 60) % 6;
    const level = value * (1 - saturation * Math.max(0, Math.min(sector, 4 - sector, 1)));
    return Math.round(level * 255).toString(16).padStart(2, "0");
  }
  return ("#" + channel(5) + channel(3) + channel(1)).toUpperCase();
}

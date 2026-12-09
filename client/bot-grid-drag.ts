import { useLayoutEffect, useRef, useState } from "react";
import { Animated, PanResponder, type GestureResponderEvent, type LayoutRectangle, type View } from "react-native";

type Drag = {
  key: string;
  layoutVersion: string;
  pageX: number;
  pageY: number;
  dx: number;
  dy: number;
  keys: readonly string[];
  layouts: Map<string, LayoutRectangle>;
  claimed: boolean;
  target: string | undefined;
};

export function useBotGridDrag(keys: readonly string[], layoutVersion: string,
  canDrop: (source: string, target: string) => boolean, onDrop: (source: string, target: string) => Promise<boolean>) {
  const grid = useRef<View>(null);
  const tiles = useRef(new Map<string, View>());
  const drag = useRef<Drag | null>(null);
  const latest = useRef({ layoutVersion, canDrop, onDrop });
  latest.current = { layoutVersion, canDrop, onDrop };
  const [offset] = useState(() => new Animated.ValueXY());
  const [preview, setPreview] = useState<{ drag: Drag; target?: string }>();

  useLayoutEffect(() => {
    if (preview && !drag.current && preview.drag.layoutVersion !== layoutVersion) setPreview(undefined);
  }, [layoutVersion, preview]);

  const [gesture] = useState(() => {
    function updatePreview(current: Drag, measured = false) {
      if (current.layoutVersion !== latest.current.layoutVersion) return;
      const origin = current.layouts.get(current.key);
      if (!origin) return;
      const x = origin.x + origin.width / 2 + current.dx;
      const y = origin.y + origin.height / 2 + current.dy;
      let next: string | undefined;
      for (const [key, rect] of current.layouts) {
        if (x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height &&
          latest.current.canDrop(current.key, key)) {
          next = key;
          break;
        }
      }
      if (next === current.target && (!next || !measured)) return;
      current.target = next;
      setPreview({ drag: current, target: next });
    }

    function move({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) {
      const current = drag.current;
      if (!current || current.layoutVersion !== latest.current.layoutVersion) return;
      current.dx = pageX - current.pageX;
      current.dy = pageY - current.pageY;
      offset.setValue({ x: current.dx, y: current.dy });
      updatePreview(current);
    }

    function finish(commit: boolean) {
      const current = drag.current;
      drag.current = null;
      if (commit && current?.target && current.layoutVersion === latest.current.layoutVersion &&
        latest.current.canDrop(current.key, current.target)) {
        const from = current.layouts.get(current.key);
        const to = current.layouts.get(current.target);
        if (from && to) offset.setValue({ x: to.x - from.x, y: to.y - from.y });
        void latest.current.onDrop(current.key, current.target).then((changed) => {
          if (!changed) setPreview((visible) => visible?.drag === current ? undefined : visible);
        });
        return;
      }
      setPreview(undefined);
    }

    const responder = PanResponder.create({
      onMoveShouldSetPanResponderCapture: () => {
        if (!drag.current) return false;
        drag.current.claimed = true;
        return true;
      },
      onPanResponderGrant: move,
      onPanResponderMove: move,
      onPanResponderRelease: (event) => {
        move(event);
        finish(true);
      },
      onPanResponderTerminate: () => finish(false),
      onPanResponderReject: () => finish(false),
      onPanResponderTerminationRequest: () => false,
    });
    return { updatePreview, panHandlers: responder.panHandlers };
  });

  function arm(key: string, { nativeEvent: { pageX, pageY } }: GestureResponderEvent) {
    if (!grid.current || drag.current || preview?.drag.layoutVersion === layoutVersion) return;
    const layouts = new Map<string, LayoutRectangle>();
    const current: Drag = { key, keys, layoutVersion, pageX, pageY, dx: 0, dy: 0, layouts, claimed: false, target: undefined };
    drag.current = current;
    offset.setValue({ x: 0, y: 0 });
    // Web layout observers can miss a tile that changes position without resizing.
    for (const [tileKey, tile] of tiles.current) {
      tile.measureLayout(grid.current, (x, y, width, height) => {
        if (drag.current !== current) return;
        layouts.set(tileKey, { x, y, width, height });
        if (current.claimed) gesture.updatePreview(current, true);
      });
    }
    setPreview({ drag: current });
  }

  function disarm() {
    if (!drag.current || drag.current.claimed) return;
    drag.current = null;
    setPreview(undefined);
  }

  const visible = preview?.drag.layoutVersion === layoutVersion ? preview : undefined;
  const shifts = new Map<string, { x: number; y: number }>();
  if (visible?.target && canDrop(visible.drag.key, visible.target)) {
    const { keys, layouts, key } = visible.drag;
    const from = keys.indexOf(key);
    const to = keys.indexOf(visible.target);
    const step = from < to ? 1 : -1;
    for (let index = from + step; index !== to + step; index += step) {
      const origin = layouts.get(keys[index]);
      const destination = layouts.get(keys[index - step]);
      if (origin && destination) shifts.set(keys[index], { x: destination.x - origin.x, y: destination.y - origin.y });
    }
  }

  return { grid, tiles: tiles.current, source: visible?.drag.key, shifts, offset, arm, disarm, panHandlers: gesture.panHandlers };
}

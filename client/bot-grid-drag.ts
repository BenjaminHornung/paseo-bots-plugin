import { useRef, useState } from "react";
import { Animated, PanResponder, type GestureResponderEvent, type LayoutRectangle, type View } from "react-native";

type Drag = {
  key: string;
  layoutVersion: string;
  pageX: number;
  pageY: number;
  layouts: Map<string, LayoutRectangle>;
  claimed: boolean;
  target: string | undefined;
};

export function useBotGridDrag(layoutVersion: string,
  canDrop: (source: string, target: string) => boolean, onDrop: (source: string, target: string) => void) {
  const grid = useRef<View>(null);
  const tiles = useRef(new Map<string, View>());
  const drag = useRef<Drag | null>(null);
  const latest = useRef({ layoutVersion, canDrop, onDrop });
  latest.current = { layoutVersion, canDrop, onDrop };
  const [offset] = useState(() => new Animated.ValueXY());
  const [source, setSource] = useState<string>();
  const [target, setTarget] = useState<string>();

  const [responder] = useState(() => {
    function move({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) {
      const current = drag.current;
      if (!current || current.layoutVersion !== latest.current.layoutVersion) return;
      const dx = pageX - current.pageX;
      const dy = pageY - current.pageY;
      offset.setValue({ x: dx, y: dy });
      const origin = current.layouts.get(current.key);
      if (!origin) return;
      const x = origin.x + origin.width / 2 + dx;
      const y = origin.y + origin.height / 2 + dy;
      let next: string | undefined;
      for (const [key, rect] of current.layouts) {
        if (x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height &&
          latest.current.canDrop(current.key, key)) {
          next = key;
          break;
        }
      }
      if (next === current.target) return;
      current.target = next;
      setTarget(next);
    }

    function finish(commit: boolean) {
      const current = drag.current;
      drag.current = null;
      offset.setValue({ x: 0, y: 0 });
      setSource(undefined);
      setTarget(undefined);
      if (commit && current?.target && current.layoutVersion === latest.current.layoutVersion &&
        latest.current.canDrop(current.key, current.target)) {
        latest.current.onDrop(current.key, current.target);
      }
    }

    return PanResponder.create({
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
  });

  function arm(key: string, { nativeEvent: { pageX, pageY } }: GestureResponderEvent) {
    if (!grid.current || drag.current) return;
    const layouts = new Map<string, LayoutRectangle>();
    drag.current = { key, layoutVersion, pageX, pageY, layouts, claimed: false, target: undefined };
    // Web layout observers can miss a tile that changes position without resizing.
    for (const [tileKey, tile] of tiles.current) {
      if (tileKey !== key && !canDrop(key, tileKey)) continue;
      tile.measureLayout(grid.current, (x, y, width, height) => layouts.set(tileKey, { x, y, width, height }));
    }
    setSource(key);
  }

  function disarm() {
    if (drag.current?.claimed) return;
    drag.current = null;
    setSource(undefined);
  }

  return { grid, tiles: tiles.current, source, target, offset, arm, disarm, panHandlers: responder.panHandlers };
}

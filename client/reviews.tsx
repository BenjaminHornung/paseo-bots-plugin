import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Modal, Platform, View, useWindowDimensions } from "react-native";
import { type PluginButtonIconProps, type PluginClientContext, type PluginTimelineItemProps, useComposers, useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { reviewChanges, reviewRpc, type ReviewDraft, type ReviewRow, type ReviewScope } from "../shared/bots";
import { assistantErrorKey } from "./data";
import { ReviewPanel } from "./review-panel";
import { reviewPosition, type ReviewAnchor } from "./review-position";
import { messages } from "./strings";
import { Button, ModalText, row, UiMetrics, type Theme } from "./ui";
import { readComposerAnchor, showReviewAboveChat } from "./web";

type Selection = { agentId: string; id: string; changed?: boolean; draft?: ReviewDraft };
type Resolve = "confirm" | "discard";
const reviewIcon = "FilePenLine";
const rowLabels = {
  pending: "reviewPending", confirmed: "reviewConfirmed", queued: "reviewQueued", discarded: "reviewDiscarded", replaced: "reviewReplaced",
} as const;

export function installReviews(client: PluginClientContext) {
  let scopes: Map<string, ReviewScope> | null = null;
  let selection: Selection | null = null;
  let confirming: Selection | null = null;
  const pills = new Map<string, { workspaceId: string; remove(): void }>();
  const listeners = new Set<() => void>();

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const getSelection = () => selection;
  const getScopes = () => scopes;

  function emit() {
    for (const listener of listeners) listener();
  }

  function select(next: Selection | null) {
    selection = next;
    emit();
  }

  function open(agentId: string, id: string) {
    if (scopes?.get(agentId)?.draftIds.includes(id)) select({ agentId, id });
  }

  function addPill(scope: ReviewScope) {
    const { agentId, workspaceId, botId } = scope;
    function ReviewIcon(props: PluginButtonIconProps) {
      const active = useSyncExternalStore(subscribe, getSelection);
      const marker = useRef<View>(null);
      const [focused] = useComposers({ focused: true });
      const [owner] = useComposers({ agentId });
      const current = active?.agentId === agentId;
      const focusedHere = focused && focused === owner;
      useEffect(() => {
        if (current && !focusedHere && selection === active) select(null);
      }, [active, current, focusedHere]);
      return <>
        <View ref={marker} collapsable={false}>
          <Icon name={reviewIcon} size={props.size} color={props.color} />
        </View>
        {current && focusedHere && <Overlay {...{ client, marker, active, botId, props }}
          onClose={() => { if (selection === active) select(null); }}
          onConfirming={(pending) => {
            if (pending) confirming = active;
            else if (confirming === active) confirming = null;
          }}
          onResolved={(replacementId, drafts) => {
            if (selection !== active) return;
            const ids = scopes?.get(agentId)?.draftIds;
            const nextId = replacementId ?? (drafts && (ids?.includes(active.id) ? drafts[0]?.id : ids?.[0]));
            select(nextId ? {
              agentId, id: nextId, changed: Boolean(replacementId), draft: drafts?.find(({ id }) => id === nextId),
            } : null);
          }} />}
      </>;
    }
    const registration = client.addComposerPill({
      id: "review-draft", agentId, workspaceId,
      button: { title: messages.message("reviewOpen"), icon: ReviewIcon, behavior: { kind: "action", onPress() {
        const latest = scopes?.get(agentId)?.draftIds.at(-1);
        if (latest) open(agentId, latest);
      } } },
    });
    pills.set(agentId, { workspaceId, remove: registration.remove });
  }

  const stop = client.subscribe(reviewChanges, {}, ({ scopes: next, proposed }) => {
    scopes = new Map(next.map((scope) => [scope.agentId, scope]));
    for (const [agentId, pill] of pills) {
      if (scopes.get(agentId)?.workspaceId === pill.workspaceId) continue;
      pill.remove();
      pills.delete(agentId);
    }
    for (const scope of next) if (!pills.has(scope.agentId)) addPill(scope);
    if (proposed && selection?.agentId === proposed.agentId && proposed.replace === selection.id) {
      selection = { agentId: proposed.agentId, id: proposed.id, changed: proposed.conflict };
    } else {
      if (selection) {
        const ids = scopes.get(selection.agentId)?.draftIds;
        // The subscription may remove the confirmed draft before the RPC returns the next one.
        if (!ids?.includes(selection.id) && (selection !== confirming || !ids?.length)) selection = null;
      }
      if (!selection && proposed) {
        const [focused] = client.composers({ focused: true });
        if (focused && focused === client.composers({ agentId: proposed.agentId })[0]) {
          selection = { agentId: proposed.agentId, id: proposed.id };
        }
      }
    }
    emit();
  });
  void stop.ready.catch(() => undefined);

  function Timeline({ item: { data }, agentId, theme, layout }: PluginTimelineItemProps<ReviewRow>) {
    const { t } = useTranslation(messages);
    const drafts = useSyncExternalStore(subscribe, getScopes);
    const available = data.state === "pending" && drafts?.get(agentId)?.draftIds.includes(data.id);
    return <UiMetrics compact={layout.compact || layout.platform !== "web"}>
      <View style={{ ...row, gap: 12, flexWrap: "wrap", paddingVertical: 8 }}>
        <View style={{ flexShrink: 1, minWidth: 0, gap: 4 }}>
          <ModalText theme={theme} strong>{data.name}</ModalText>
          <ModalText theme={theme} muted size="caption">{t(data.state === "pending" && drafts && !available ? "reviewExpired" : rowLabels[data.state])}</ModalText>
        </View>
        {available && <Button theme={theme} quiet icon={reviewIcon} label={t("reviewOpen")} onPress={() => open(agentId, data.id)} />}
      </View>
    </UiMetrics>;
  }

  return { Timeline, useScopes: () => useSyncExternalStore(subscribe, getScopes, getScopes), dispose() {
    stop();
    for (const pill of pills.values()) pill.remove();
    pills.clear();
    listeners.clear();
  } };
}

type OverlayProps = {
  client: PluginClientContext; marker: React.RefObject<View | null>; active: Selection; botId: string;
  props: PluginButtonIconProps; onClose(): void; onConfirming(pending: boolean): void;
  onResolved(replacementId?: string, drafts?: ReviewDraft[]): void;
};

function Overlay({ marker, props, ...content }: OverlayProps) {
  const { theme, layout } = props;
  const { width, height } = useWindowDimensions();
  const [frame, setFrame] = useState<ReturnType<typeof reviewPosition> | null>(null);
  const busy = useRef(false);
  const firstDraft = useRef(content.active.id);

  useEffect(() => {
    let mounted = true;
    function update(anchor: ReviewAnchor | null) {
      if (!mounted || !anchor) return;
      const next = reviewPosition(anchor, height);
      setFrame((previous) => previous && next.left === previous.left && next.bottom === previous.bottom &&
        next.width === previous.width && next.maxHeight === previous.maxHeight ? previous : next);
    }
    function measure() {
      if (Platform.OS === "web") {
        update(readComposerAnchor(marker.current));
      } else {
        marker.current?.measureInWindow((_, y, __, h) => {
          // The icon sits at the center of the host's 32-point composer pill.
          if (h > 0) update({ left: 16, width: width - 32, bottom: y + h / 2 + 16, boundaryTop: 32 });
        });
      }
    }
    measure();
    const timer = setInterval(measure, 100);
    return () => { mounted = false; clearInterval(timer); };
  }, [height, marker, width]);

  if (!frame) return null;
  return <Modal visible transparent animationType="none" onRequestClose={() => { if (!busy.current) content.onClose(); }}>
    <View style={{ flex: 1 }} pointerEvents="box-none">
      <View ref={showReviewAboveChat} collapsable={false} testID="paseo-bots-review-preview" style={{
        ...frame, position: "absolute", backgroundColor: theme.colors.surface1,
        borderColor: theme.colors.border, borderWidth: 1, borderRadius: 12,
        ...Platform.select({
          web: { boxShadow: "0 8px 28px rgba(0, 0, 0, 0.38), 0 2px 8px rgba(0, 0, 0, 0.18)" },
          default: { shadowColor: "#000", shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.32, shadowRadius: 16, elevation: 12 },
        }),
      }}>
        <UiMetrics compact={layout.compact || layout.platform !== "web" || frame.width < 440}>
          <ReviewContent key={content.active.id} {...content} {...{ theme, busy }} fade={firstDraft.current !== content.active.id} />
        </UiMetrics>
      </View>
    </View>
  </Modal>;
}

function ReviewContent({ client, active, botId, theme, busy, fade, onClose, onConfirming, onResolved }:
  Omit<OverlayProps, "marker" | "props"> & { theme: Theme; busy: React.RefObject<boolean>; fade: boolean }) {
  const { id, agentId } = active;
  const { t } = useTranslation(messages);
  const scope = { botId, agentId };
  const [draft, setDraft] = useState(active.draft);
  const [loading, setLoading] = useState(!active.draft);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<"" | "reviewExpired" | ReturnType<typeof assistantErrorKey>>("");
  const [pending, setPending] = useState<Resolve | null>(null);
  const [opacity] = useState(() => new Animated.Value(fade ? 0.4 : 1));

  useEffect(() => {
    if (!fade) return;
    let mounted = true;
    let animation: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (!mounted) return;
      if (reduceMotion) {
        opacity.setValue(1);
      } else {
        animation = Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: Platform.OS !== "web" });
        animation.start();
      }
    }).catch(() => { if (mounted) opacity.setValue(1); });
    return () => { mounted = false; animation?.stop(); };
  }, [fade, opacity]);

  useEffect(() => {
    if (active.draft) return;
    let mounted = true;
    setLoading(true);
    setError("");
    void client.rpc(reviewRpc, { ...scope, op: "list" }).then((result) => {
      if (!mounted) return;
      const draft = result.drafts.find((item) => item.id === id);
      if (!draft) setError(result.error === "AGENT_NOT_FOUND" || !result.error ? "reviewExpired" : "failed");
      setDraft(draft);
    }).catch(() => { if (mounted) setError("failed"); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [active.draft, agentId, botId, id, client, attempt]);

  async function resolve(op: Resolve) {
    if (busy.current) return;
    busy.current = true;
    if (op === "confirm") onConfirming(true);
    setPending(op);
    setError("");
    try {
      const result = await client.rpc(reviewRpc, { ...scope, op, id });
      if (result.error) setError(result.error === "REVIEW_NOT_FOUND" ? "reviewExpired" : assistantErrorKey(result.error));
      else onResolved(result.replacementId, op === "confirm" ? result.drafts : undefined);
    } catch {
      setError("failed");
    } finally {
      busy.current = false;
      if (op === "confirm") onConfirming(false);
      setPending(null);
    }
  }

  return <Animated.View style={{ opacity, flexShrink: 1 }}>
    <ReviewPanel {...{ draft, theme, t, loading, pending, onClose }} changed={active.changed}
      error={error ? t(error) : ""} onResolve={(op) => void resolve(op)}
      onRetry={() => setAttempt((count) => count + 1)} />
  </Animated.View>;
}

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Modal, Platform, View, useWindowDimensions } from "react-native";
import { type PluginButtonIconProps, type PluginClientContext, type PluginTimelineItemProps, useComposers, useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { reviewChanges, reviewRpc, type ReviewDraft, type ReviewRow, type ReviewScope } from "../shared/bots";
import { assistantErrorKey } from "./data";
import { ReviewPanel } from "./review-panel";
import { reviewPosition, type ReviewAnchor } from "./review-position";
import { messages } from "./strings";
import { Button, ModalText, row, UiMetrics } from "./ui";
import { readComposerAnchor } from "./web";

type Selection = { agentId: string; id: string; changed?: boolean };
type Resolve = "confirm" | "discard";
const rowLabels = {
  pending: "reviewPending", confirmed: "reviewConfirmed", discarded: "reviewDiscarded", replaced: "reviewReplaced",
} as const;

export function installReviews(client: PluginClientContext) {
  let scopes: Map<string, ReviewScope> | null = null;
  let selection: Selection | null = null;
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
          <Icon name="FileCheck" size={props.size} color={props.color} />
        </View>
        {current && focusedHere && <Overlay key={active.id} {...{ client, marker, active, botId, props }}
          onClose={() => { if (selection === active) select(null); }}
          onResolved={(replacementId) => {
            if (selection === active) select(replacementId ? { agentId, id: replacementId, changed: true } : null);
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
      if (selection && !scopes.get(selection.agentId)?.draftIds.includes(selection.id)) selection = null;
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
        {available && <Button theme={theme} quiet label={t("reviewOpen")} onPress={() => open(agentId, data.id)} />}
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

function Overlay({ client, marker, active, botId, props, onClose, onResolved }: {
  client: PluginClientContext; marker: React.RefObject<View | null>; active: Selection; botId: string;
  props: PluginButtonIconProps; onClose(): void; onResolved(replacementId?: string): void;
}) {
  const { theme, layout } = props;
  const { id, agentId } = active;
  const { t } = useTranslation(messages);
  const scope = { botId, agentId };
  const { width, height } = useWindowDimensions();
  const [frame, setFrame] = useState<ReturnType<typeof reviewPosition> | null>(null);
  const [draft, setDraft] = useState<ReviewDraft>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<"" | "reviewExpired" | ReturnType<typeof assistantErrorKey>>("");
  const [pending, setPending] = useState<Resolve | null>(null);
  const busy = useRef(false);

  useEffect(() => {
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
  }, [agentId, botId, id, client, attempt]);

  useEffect(() => {
    let mounted = true;
    function update(anchor: ReviewAnchor | null) {
      if (!mounted) return;
      const next = anchor ? reviewPosition(anchor, height) : null;
      setFrame((previous) => next && previous && next.left === previous.left && next.bottom === previous.bottom &&
        next.width === previous.width && next.maxHeight === previous.maxHeight ? previous : next);
    }
    function measure() {
      if (Platform.OS === "web") {
        update(readComposerAnchor(marker.current));
      } else {
        marker.current?.measureInWindow((_, y, __, h) => {
          // The native track is centered on a 32-point pill, 8 points above the compact composer.
          if (h > 0) update({ left: 16, width: width - 32, top: y + h / 2 + 24, boundaryTop: 32 });
        });
      }
    }
    measure();
    const timer = setInterval(measure, 100);
    return () => { mounted = false; clearInterval(timer); };
  }, [height, marker, width]);

  async function resolve(op: Resolve) {
    if (busy.current) return;
    busy.current = true;
    setPending(op);
    setError("");
    try {
      const result = await client.rpc(reviewRpc, { ...scope, op, id });
      if (result.error) setError(result.error === "REVIEW_NOT_FOUND" ? "reviewExpired" : assistantErrorKey(result.error));
      else onResolved(result.replacementId);
    } catch {
      setError("failed");
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  if (!frame) return null;
  const position = frame.maxHeight >= 160 ? frame : {
    left: Math.max(16, frame.left), width: frame.width, bottom: 16, maxHeight: height - 32,
  };
  return <Modal visible transparent animationType="none" onRequestClose={() => { if (!busy.current) onClose(); }}>
    <View style={{ flex: 1 }} pointerEvents="box-none">
      <View testID="paseo-bots-review-preview" style={{
        ...position, position: "absolute", backgroundColor: theme.colors.surface1,
        borderColor: theme.colors.border, borderWidth: 1, borderRadius: 12,
      }}>
        <UiMetrics compact={layout.compact || layout.platform !== "web" || position.width < 440}>
          <ReviewPanel {...{ draft, theme, t, loading, pending, onClose }} changed={active.changed}
            error={error ? t(error) : ""} onResolve={(op) => void resolve(op)}
            onRetry={() => setAttempt((count) => count + 1)} />
        </UiMetrics>
      </View>
    </View>
  </Modal>;
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAgent, useComposers, useHosts, type AgentRef, type PluginComposer, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Animated, Easing, Platform, Pressable, Text, View } from "react-native";
import { BOT_HOST_METADATA_KEY, BOT_METADATA_KEY, type Bot, type ReviewScope } from "../shared/bots";
import { useAssistantChanges, useAssistantData, useAssistantList, type AssistantData } from "./data";
import { AssistantSettings } from "./settings";
import { Button, Muted, Portrait, Status, row, wrapRow, useUiMetrics, type Theme } from "./ui";

const BOT_COLUMN_GAP = 6;
const MIN_BOT_TILE_WIDTH = 80;

function SidebarAction({ theme, label, icon, onPress, visible = true }: {
  theme: Theme; label: string; icon: string; onPress(): void; visible?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const shown = visible || focused;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      pointerEvents={shown ? "auto" : "none"} hitSlop={8} style={({ pressed }) => ({
        width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 8,
        opacity: shown ? 1 : 0,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}>
      <Icon name={icon} size={14} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

function RunningRing({ color }: { color: string }) {
  const [rotation] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const spin = Animated.loop(Animated.timing(rotation, {
      toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: Platform.OS !== "web", isInteraction: false,
    }));
    spin.start();
    return () => spin.stop();
  }, [rotation]);
  const circle = { position: "absolute" as const, width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 };
  return <>
    <View testID="paseo-bot-status-running-ring" style={{ ...circle, borderColor: color, opacity: 0.3 }} />
    <Animated.View style={{ ...circle, borderColor: "transparent", borderTopColor: color, opacity: 0.9,
      transform: [{ rotate: rotation.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }} />
  </>;
}

function BotPortrait({ bot, hostId, theme, t, backdrop, pendingReview }: {
  bot: Bot; hostId: string; theme: Theme; t: AssistantData["t"]; backdrop: string; pendingReview: boolean;
}) {
  const agentId = bot.agentId ?? "";
  const state = useAgent({ kind: "agent", id: agentId, hostId, key: JSON.stringify([hostId, agentId]) }, (agent) => ({
    status: agent.status, nativeAttention: !agent.background && agent.requiresAttention,
    attentionReason: agent.attentionReason, backgroundWork: agent.backgroundWork?.count ?? 0,
  }));
  const waiting = !bot.offline && (pendingReview || Boolean(bot.waiting) || state?.attentionReason === "permission");
  const running = !bot.offline && (bot.running || state?.status === "running" || state?.status === "initializing" || Boolean(state?.backgroundWork));
  const failed = bot.unread?.failed || (state?.nativeAttention && state.attentionReason === "error");
  const finished = bot.unread || (state?.nativeAttention && state.attentionReason === "finished");
  const badge = waiting ? "pending" : failed ? "failed" : running ? "running" : finished ? "finished" : null;
  const color = { pending: theme.colors.statusWarning, failed: theme.colors.statusDanger,
    running: theme.colors.accent, finished: theme.colors.statusSuccess };
  const labels = { pending: "botPendingReview", failed: "botFailed", running: "botRunning", finished: "botFinished" } as const;
  const size = badge === "pending" || badge === "running" ? 14 : 8;
  return <View>
    <Portrait bot={bot} size={30} />
    {badge && <View testID={"paseo-bot-status-" + badge} accessible
      accessibilityLabel={t(labels[badge])}
      accessibilityRole={badge === "running" ? "progressbar" : undefined}
      pointerEvents="none" style={{
        position: "absolute", right: 5 - size / 2, bottom: 6 - size / 2, width: size, height: size, borderRadius: size / 2,
        alignItems: "center", justifyContent: "center",
        backgroundColor: backdrop,
      }}>
      {badge === "running" && <RunningRing color={color.running} />}
      {badge === "pending"
        ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color.pending,
          alignItems: "center", justifyContent: "center", gap: 1 }}>
          <View style={{ width: 1.5, height: 4, borderRadius: 1, backgroundColor: backdrop }} />
          <View style={{ width: 1.5, height: 1.5, borderRadius: 1, backgroundColor: backdrop }} />
        </View>
        : <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color[badge] }} />}
    </View>}
  </View>;
}

function NavigationTile({ theme, label, active, width, icon, onPress, settingsLabel, onSettings, touchLayout, disabled, accessibilityLabel }: {
  theme: Theme; label: string; active: boolean; width: number | "100%"; icon(backdrop: string): ReactNode; onPress(): void;
  settingsLabel: string; onSettings(): void; touchLayout: boolean; disabled?: boolean; accessibilityLabel?: string;
}) {
  const [hovered, setHovered] = useState(false);
  const { fontFamily, fontSize, target } = useUiMetrics();
  const backgroundColor = active || hovered ? theme.colors.surface1 : "transparent";
  return <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
    style={{ width, borderRadius: 8, backgroundColor, opacity: disabled ? 0.45 : 1 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} aria-selected={active}
      disabled={disabled} onPress={onPress} style={({ pressed }) => ({
        minHeight: Math.max(target, 50), borderRadius: 8, borderWidth: 1,
        borderColor: active ? theme.colors.border : "transparent", paddingHorizontal: 4, paddingVertical: 2,
        alignItems: "center", justifyContent: "center",
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}>
      {icon(backgroundColor === "transparent" ? theme.colors.surface0 : backgroundColor)}
      <Text numberOfLines={1} style={{ alignSelf: "stretch", textAlign: "center", color: theme.colors.foreground, fontFamily,
        fontSize: Math.round(fontSize * 12 / 14),
        fontWeight: active ? "600" : "400" }}>{label}</Text>
    </Pressable>
    {!disabled && <View pointerEvents="box-none" style={{ position: "absolute", top: 0, right: 0 }}>
      <SidebarAction {...{ theme }} label={settingsLabel} icon="Settings2" onPress={onSettings}
        visible={touchLayout || hovered} />
    </View>}
  </View>;
}

function AcknowledgeBotResult({ botId, agentId, resultId, hostId, focused, call }: {
  botId: string; agentId: string; resultId: string; hostId?: string; focused: PluginComposer; call: AssistantData["call"];
}) {
  const [composer] = useComposers({ agentId });
  const viewed = composer === focused;
  useEffect(() => {
    if (viewed) void call({ op: "viewed", id: botId, agentId, resultId, hostId }).catch(() => {});
  }, [viewed, call, botId, agentId, resultId, hostId]);
  return null;
}

export function AssistantSidebar({ theme, host, layout, openScreen, reviewScopes }: PluginSidebarItemProps & {
  reviewScopes?: ReadonlyMap<string, Pick<ReviewScope, "draftIds"> & Partial<Pick<ReviewScope, "botId">>>;
}) {
  const data = useAssistantData();
  const live = useAssistantChanges();
  const hosts = useHosts();
  const { t } = data;
  const { fontFamily, fontSize, target, inset } = useUiMetrics();
  const [focusedComposer] = useComposers({ focused: true });
  const activeBotId = focusedComposer?.agent.metadata[BOT_METADATA_KEY];
  const activeHostId = focusedComposer?.agent.metadata[BOT_HOST_METADATA_KEY] ?? host.id;
  const latestOpen = useRef(0);
  const [settings, setSettings] = useState<{ id?: string; hostId?: string; title: string } | null>(null);
  const [gridWidth, setGridWidth] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const botList = useAssistantList(data, host.id, hosts);
  const hostStatuses = JSON.stringify(hosts.map(({ serverId, status }) => [serverId, status]));
  const lastHostStatuses = useRef(hostStatuses);
  const { refetch } = botList;
  useEffect(() => {
    if (hostStatuses === lastHostStatuses.current) return;
    lastHostStatuses.current = hostStatuses;
    void refetch();
  }, [hostStatuses, refetch]);
  const bots = botList.data?.bots ?? [];
  const reachable = new Set(botList.data?.reachableHostIds ?? [host.id]);
  const registered = new Set(botList.data?.registeredHostIds ?? [host.id]);
  const failedHosts = botList.data?.failedHosts ?? [];
  const settingsBot = settings?.id ? bots.find((bot) => bot.id === settings.id && bot.hostId === settings.hostId) : undefined;
  const settingsHostLabel = settingsBot && (hosts.find(({ serverId }) => serverId === settingsBot.hostId)?.label || settingsBot.hostLabel);
  const browser = globalThis as { matchMedia?: (query: string) => { matches: boolean } };
  const touchLayout = layout.platform !== "web" || browser.matchMedia?.("(hover: none) and (pointer: coarse)").matches === true;
  const columns = Math.max(1, Math.floor((gridWidth + BOT_COLUMN_GAP) / (MIN_BOT_TILE_WIDTH + BOT_COLUMN_GAP)));
  const tileWidth = gridWidth ? Math.floor((gridWidth - (columns - 1) * BOT_COLUMN_GAP) / columns) : "100%";
  const activeBot = bots.find((bot) => bot.id === activeBotId && (bot.hostId ?? host.id) === activeHostId);
  const unreadAgentId = activeBot?.unread?.agentId ?? activeBot?.agentId;
  const pendingReviewBots = new Set<string>();
  if (reviewScopes) {
    for (const [agentId, scope] of reviewScopes) {
      if (!scope.draftIds.length) continue;
      if (scope.botId) pendingReviewBots.add(scope.botId);
      const owner = bots.find((bot) => (bot.hostId ?? host.id) === host.id && bot.agentId === agentId);
      if (owner) pendingReviewBots.add(owner.id);
    }
  }
  function openAgent(ref: AgentRef) {
    openScreen({ screenId: "open-chat", params: { agentId: ref.id, serverId: ref.hostId } });
  }

  return <>
    {!settings && focusedComposer && activeBot && unreadAgentId && activeBot.unread &&
      <AcknowledgeBotResult botId={activeBot.id} agentId={unreadAgentId} resultId={activeBot.unread.id}
        hostId={activeBot.hostId} focused={focusedComposer} call={data.call} />}
    <View style={{ marginTop: 8, paddingTop: 4, paddingBottom: 8, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
      <View style={{ ...row, justifyContent: "space-between", marginHorizontal: 8,
        minHeight: Math.max(36, target), paddingLeft: 8, paddingRight: 4, marginBottom: 4 }}>
        <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontFamily, fontSize: Math.round(fontSize * 12 / 14), fontWeight: "400" }}>{t("assistants")}</Text>
        <SidebarAction {...{ theme }} label={t("add")} icon="Plus" onPress={() => setSettings({ title: t("add") })} />
      </View>
      {(botList.isError || data.error) && <View style={{ paddingHorizontal: 16, gap: 8, paddingBottom: 8, alignItems: "flex-start" }}>
        <Status {...{ theme }} text={botList.isError ? data.label(botList.error) : data.error} />
        {botList.isError && <Button {...{ theme }} quiet label={t("retry")} onPress={() => void botList.refetch()} />}
      </View>}
      {failedHosts.map((failure) => <View key={failure.id} style={{ ...wrapRow, paddingHorizontal: 16, paddingBottom: 8 }}>
        <Status theme={theme} text={`${hosts.find(({ serverId }) => serverId === failure.id)?.label || failure.label} · ${t("hostListFailed")}`} />
        <Button theme={theme} quiet label={t("retry")} disabled={botList.isFetching} onPress={() => void refetch()} />
      </View>)}
      {botList.isPending && <View accessibilityRole="progressbar" accessibilityLabel={t("loading")}
        style={{ ...row, paddingHorizontal: 16, minHeight: target }}>
        <ActivityIndicator size={14} color={theme.colors.foregroundMuted} />
        <Muted theme={theme}>{t("loading")}</Muted>
      </View>}
      <View testID="paseo-bots-grid" onLayout={({ nativeEvent }) => setGridWidth(nativeEvent.layout.width)}
        style={{ marginHorizontal: 8, flexDirection: "row", flexWrap: "wrap", columnGap: BOT_COLUMN_GAP, rowGap: 4 }}>
        {(expanded ? bots : bots.slice(0, 7)).map((bot) => {
          const appHost = hosts.find(({ serverId }) => serverId === bot.hostId);
          const failed = failedHosts.some(({ id }) => id === bot.hostId);
          const unavailable = bot.offline || (appHost && appHost.status !== "online");
          return (
          <NavigationTile key={`${bot.hostId ?? host.id}:${bot.id}`} {...{ theme }} label={bot.name} width={tileWidth}
            disabled={Boolean(unavailable)}
            accessibilityLabel={unavailable ? bot.name + " · " + t(failed ? "hostListFailed" : "offline") : undefined}
            icon={(backdrop) => <BotPortrait {...{ bot, theme, t, backdrop }} hostId={bot.hostId ?? host.id}
              pendingReview={(bot.hostId ?? host.id) === host.id && pendingReviewBots.has(bot.id)} />}
            active={bot === activeBot}
            onPress={() => {
              const request = ++latestOpen.current;
              data.setError("");
              void data.call({ op: "open", id: bot.id, hostId: bot.hostId }).then(({ agent }) => {
                if (!agent || request !== latestOpen.current) return;
                openAgent(agent);
                if (agent.id !== bot.agentId) void botList.refetch();
              }).catch((error) => {
                if (request === latestOpen.current) data.setError(data.label(error));
              });
            }}
            settingsLabel={bot.name + " · " + t("settings")}
            onSettings={() => setSettings({ id: bot.id, hostId: bot.hostId, title: t("settings") })}
            touchLayout={touchLayout} />
          );
        })}
      </View>
      {bots.length > 7 && <View style={{ marginHorizontal: 8, alignItems: "flex-start" }}>
        <Button theme={theme} quiet label={t(expanded ? "collapseBots" : "expandBots")} onPress={() => setExpanded(!expanded)} />
      </View>}
    </View>
    {settings && <Modal open title={settingsBot ? [settingsBot.name, settingsHostLabel].filter(Boolean).join(" · ") : settings.title}
      icon={settingsBot ? <Portrait bot={settingsBot} size={24} /> : undefined}
      onOpenChange={(open) => { if (!open) setSettings(null); }}>
      <Modal.Content contentContainerStyle={{ paddingHorizontal: inset, paddingVertical: 20 }}>
        <AssistantSettings key={settings.id ?? "new"} id={settings.id} live={live} theme={theme}
          hostId={settings.hostId} hosts={hosts} reachableHostIds={reachable} registeredHostIds={registered}
          currentHostId={host.id} currentHostLabel={host.label}
          onClose={() => setSettings(null)} />
      </Modal.Content>
    </Modal>}
  </>;
}

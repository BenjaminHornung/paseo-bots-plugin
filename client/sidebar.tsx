import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAgent, useComposers, type AgentRef, type PluginComposer, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import { BOT_METADATA_KEY, type Bot } from "../shared/bots";
import { useAssistantChanges, useAssistantData, useAssistantList, type AssistantData } from "./data";
import { AssistantSettings } from "./settings";
import { Button, Muted, Portrait, Status, row, useUiMetrics, type Theme } from "./ui";

const COLLAPSED_BOT_LIMIT = 7;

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

function BotPortrait({ bot, theme, t, backdrop }: {
  bot: Bot; theme: Theme; t: AssistantData["t"]; backdrop: string;
}) {
  const state = useAgent(bot.agentId ?? "", (agent) => ({
    status: agent.status, nativeAttention: !agent.background && agent.requiresAttention,
    attentionReason: agent.attentionReason,
  }));
  const running = bot.running || state?.status === "running" || state?.status === "initializing";
  const failed = bot.unread?.failed || (state?.nativeAttention && state.attentionReason === "error");
  const finished = bot.unread || (state?.nativeAttention && state.attentionReason === "finished");
  const badge = running ? "running" : failed ? "failed" : finished ? "finished" : null;
  const color = running ? theme.colors.accent : failed ? theme.colors.statusDanger : theme.colors.statusSuccess;
  return <View>
    <Portrait bot={bot} size={30} />
    {badge && <View testID={"paseo-bot-status-" + badge} accessible
      accessibilityLabel={t(running ? "botRunning" : failed ? "botFailed" : "botFinished")}
      pointerEvents="none" style={{
        position: "absolute", right: -2, bottom: -1, width: 14, height: 14, borderRadius: 7,
        alignItems: "center", justifyContent: "center",
        backgroundColor: backdrop,
      }}>
      {running && <ActivityIndicator color={color} size={12} style={{ position: "absolute" }} />}
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
    </View>}
  </View>;
}

function NavigationRow({ theme, label, active, icon, onPress, settingsLabel, onSettings, touchLayout }: {
  theme: Theme; label: string; active: boolean; icon(backdrop: string): ReactNode; onPress(): void;
  settingsLabel: string; onSettings(): void; touchLayout: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const { fontSize, target } = useUiMetrics();
  const backgroundColor = active || hovered ? theme.colors.surface1 : "transparent";
  return <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
    style={{ ...row, gap: 0, borderRadius: 9, marginHorizontal: 8, paddingRight: 4, backgroundColor }}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }}
      onPress={onPress} style={({ pressed }) => ({
        ...row, flex: 1, minWidth: 0, minHeight: Math.max(target, 40), borderRadius: 9, paddingLeft: 12, paddingRight: 8,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}>
      {icon(backgroundColor === "transparent" ? theme.colors.surface0 : backgroundColor)}
      <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.foreground, fontSize,
        fontWeight: active ? "600" : "400" }}>{label}</Text>
    </Pressable>
    <SidebarAction {...{ theme }} label={settingsLabel} icon="Settings2" onPress={onSettings}
      visible={touchLayout || hovered} />
  </View>;
}

function AcknowledgeBotResult({ botId, agentId, resultId, focused, call }: {
  botId: string; agentId: string; resultId: string; focused: PluginComposer; call: AssistantData["call"];
}) {
  const [composer] = useComposers({ agentId });
  const viewed = composer === focused;
  useEffect(() => {
    if (viewed) void call({ op: "viewed", id: botId, agentId, resultId }).catch(() => {});
  }, [viewed, call, botId, agentId, resultId]);
  return null;
}

export function AssistantSidebar({ theme, host, layout, openScreen }: PluginSidebarItemProps) {
  const data = useAssistantData();
  const live = useAssistantChanges();
  const { t } = data;
  const { fontSize, target } = useUiMetrics();
  const [focusedComposer] = useComposers({ focused: true });
  const activeBotId = focusedComposer?.agent.metadata[BOT_METADATA_KEY];
  const latestOpen = useRef(0);
  const [settings, setSettings] = useState<{ id?: string; title: string } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const botList = useAssistantList(data, host.id);
  const bots = botList.data?.bots ?? [];
  const settingsBot = settings?.id ? bots.find((bot) => bot.id === settings.id) : undefined;
  const visibleBots = expanded ? bots : bots.slice(0, COLLAPSED_BOT_LIMIT);
  const touchLayout = layout.compact || layout.platform !== "web";
  const toggleLabel = t(expanded ? "showLess" : "showMore");
  const activeBot = bots.find((bot) => bot.id === activeBotId);
  function openAgent(ref: AgentRef) {
    openScreen({ screenId: "open-chat", params: { agentId: ref.id, serverId: ref.hostId } });
  }

  return <>
    {!settings && focusedComposer && activeBot?.agentId && activeBot.unread &&
      <AcknowledgeBotResult botId={activeBot.id} agentId={activeBot.agentId} resultId={activeBot.unread.id}
        focused={focusedComposer} call={data.call} />}
    <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
      <View style={{ ...row, justifyContent: "space-between", marginHorizontal: 8,
        minHeight: Math.max(36, target), paddingLeft: 8, paddingRight: 4 }}>
        <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: Math.round(fontSize * 12 / 14), fontWeight: "400" }}>{t("assistants")}</Text>
        <SidebarAction {...{ theme }} label={t("add")} icon="Plus" onPress={() => setSettings({ title: t("add") })} />
      </View>
      <Status {...{ theme }} text={botList.isError ? data.label(botList.error) : data.error} />
      {botList.isPending && <View accessibilityRole="progressbar" accessibilityLabel={t("loading")}
        style={{ ...row, paddingHorizontal: 16, minHeight: target }}>
        <ActivityIndicator size={14} color={theme.colors.foregroundMuted} />
        <Muted theme={theme}>{t("loading")}</Muted>
      </View>}
      {botList.isError && <Button {...{ theme }} label={t("retry")} onPress={() => void botList.refetch()} />}
      {visibleBots.map((bot) => (
        <NavigationRow key={bot.id} {...{ theme }} label={bot.name}
          icon={(backdrop) => <BotPortrait {...{ bot, theme, t, backdrop }} />}
          active={bot.id === activeBotId}
          onPress={() => {
            const request = ++latestOpen.current;
            data.setError("");
            void data.call({ op: "open", id: bot.id }).then(({ agent }) => {
              if (!agent || request !== latestOpen.current) return;
              openAgent(agent);
              if (agent.id !== bot.agentId) void botList.refetch();
            }).catch((error) => {
              if (request === latestOpen.current) data.setError(data.label(error));
            });
          }}
          settingsLabel={bot.name + " · " + t("settings")}
          onSettings={() => setSettings({ id: bot.id, title: t("settings") })}
          touchLayout={touchLayout} />
      ))}
      {bots.length > COLLAPSED_BOT_LIMIT && (
        <Pressable testID="paseo-bots-toggle-list" accessibilityRole="button" accessibilityLabel={toggleLabel}
          accessibilityState={{ expanded }} aria-expanded={expanded} onPress={() => setExpanded((value) => !value)}
          style={({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) => ({
            ...row, minHeight: Math.max(target, 36), marginHorizontal: 8, paddingLeft: 12, paddingRight: 8,
            backgroundColor: pressed || hovered ? theme.colors.surface2 : "transparent", borderRadius: 9,
          })}>
          <View style={{ width: 30, alignItems: "center" }}>
            <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={14} color={theme.colors.foregroundMuted} />
          </View>
          <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize }}>{toggleLabel}</Text>
        </Pressable>
      )}
    </View>
    {settings && <Modal open title={settingsBot?.name ?? settings.title}
      icon={settingsBot ? <Portrait bot={settingsBot} size={24} /> : undefined}
      onOpenChange={(open) => { if (!open) setSettings(null); }}>
      <Modal.Content contentContainerStyle={{ padding: 16 }}>
        <AssistantSettings key={settings.id ?? "new"} id={settings.id} live={live} theme={theme} onClose={() => setSettings(null)} />
      </Modal.Content>
    </Modal>}
  </>;
}

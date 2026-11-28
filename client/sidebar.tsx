import { useState, type ReactNode } from "react";
import type { AgentRef, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { useAssistantData, useAssistantList } from "./data";
import { AssistantSettings } from "./settings";
import { Button, Muted, Portrait, Status, row, type Theme } from "./ui";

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

function NavigationRow({ theme, label, active, icon, onPress, settingsLabel, onSettings, alwaysShowSettings }: {
  theme: Theme; label: string; active: boolean; icon: ReactNode; onPress(): void;
  settingsLabel: string; onSettings(): void; alwaysShowSettings: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  return <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
    style={{ ...row, gap: 0, borderRadius: 9, paddingRight: 12, backgroundColor: active ? theme.colors.surface2 : "transparent" }}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }}
      onPress={onPress} style={({ pressed }) => ({
        ...row, flex: 1, minWidth: 0, minHeight: 44, borderRadius: 9, paddingLeft: 16, paddingRight: 8,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}>
      {icon}
      <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.foreground, fontSize: 13,
        fontWeight: active ? "600" : "400" }}>{label}</Text>
    </Pressable>
    <SidebarAction {...{ theme }} label={settingsLabel} icon="Settings2" onPress={onSettings}
      visible={alwaysShowSettings || hovered} />
  </View>;
}

export function AssistantSidebar({ theme, host, layout, openScreen, currentScreen }: PluginSidebarItemProps) {
  const data = useAssistantData();
  const { t, change, pending } = data;
  const [settings, setSettings] = useState<{ id?: string; title: string } | null>(null);
  const botList = useAssistantList(data, host.id);
  function openAgent(ref: AgentRef) {
    openScreen({ screenId: "open-chat", params: { agentId: ref.id, serverId: ref.hostId } });
  }

  return <>
    <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
      <View style={{ ...row, justifyContent: "space-between", marginHorizontal: 8,
        minHeight: 36, paddingLeft: 8, paddingRight: 4 }}>
        <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "400" }}>{t("assistants")}</Text>
        <SidebarAction {...{ theme }} label={t("add")} icon="Plus" onPress={() => setSettings({ title: t("add") })} />
      </View>
      <Status {...{ theme }} text={botList.isError ? data.label(botList.error) : data.error} />
      {botList.isPending && <Muted {...{ theme }}>{t("loading")}</Muted>}
      {botList.isError && <Button {...{ theme }} label={t("retry")} onPress={() => void botList.refetch()} />}
      {botList.data?.bots?.map((bot) => (
        <NavigationRow key={bot.id} {...{ theme }} label={bot.name} icon={<Portrait bot={bot} size={30} />}
          active={currentScreen?.params.agentId === bot.agentId}
          onPress={() => {
            if (pending) return;
            void change({ op: "open", id: bot.id }).then((result) => {
              if (result?.agent) openAgent(result.agent);
            });
          }}
          settingsLabel={bot.name + " · " + t("settings")}
          onSettings={() => setSettings({ id: bot.id, title: t("settings") })}
          alwaysShowSettings={layout.compact || layout.platform !== "web"} />
      ))}
    </View>
    {settings && <Modal open title={settings.title} onOpenChange={(open) => { if (!open) setSettings(null); }}>
      <Modal.Content contentContainerStyle={{ padding: 16 }}>
        <AssistantSettings key={settings.id ?? "new"} id={settings.id} {...{ theme }}
          onClose={() => setSettings(null)} onOpen={(ref) => {
            setSettings(null);
            openAgent(ref);
          }} />
      </Modal.Content>
    </Modal>}
  </>;
}

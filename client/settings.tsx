import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useTranslation, type PluginHostSummary } from "@getpaseo/plugin/client";
import { Pressable, View } from "react-native";
import { useAssistantData, type AssistantData } from "./data";
import { Collection } from "./collection";
import { ColorPicker } from "./color-picker";
import { messages } from "./strings";
import { ActionBar, Button, ConfirmDelete, Field, ModalLoading, ModalState, ModalText, Portrait, Status, wrapRow, useUiMetrics, type Theme } from "./ui";
import { portraitChoices, type Bot } from "../shared/bots";

const tabs = ["role", "memory", "skills", "tasks"] as const;
const colors = [
  ["mint", "#89D3AE"], ["violet", "#ABA3E3"], ["orange", "#F0AD75"], ["blue", "#80B9E8"], ["pink", "#E9A3B3"],
] as const;

export function AssistantSettings({ theme, id, live, onClose, hostId, hosts, currentHostId, currentHostLabel }: {
  theme: Theme; id?: string; live: boolean; onClose(): void;
  hostId?: string; hosts: readonly PluginHostSummary[]; currentHostId: string; currentHostLabel: string;
}) {
  const { locale } = useTranslation(messages);
  const data = useAssistantData(live);
  const { target } = useUiMetrics();
  const [tab, setTab] = useState<typeof tabs[number]>("role");
  const { t } = data;
  const details = useQuery({ queryKey: ["assistants", id, "details", hostId], enabled: Boolean(id),
    queryFn: () => data.call({ op: "get", id: id!, hostId }), retry: false });
  if (id && !details.data?.bot) {
    if (!details.isError) return <ModalLoading theme={theme} label={t("loading")} />;
    return <ModalState theme={theme} text={data.label(details.error)} icon="CircleAlert" error>
      <Button theme={theme} label={t("retry")} onPress={() => void details.refetch()} />
    </ModalState>;
  }

  return <View style={{ gap: tab === "role" ? 12 : 24 }}>
    {id && <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 4,
      borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
      {tabs.map((value) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }}
        onPress={() => { data.setError(""); setTab(value); }}
        style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => ({
          minHeight: target, minWidth: 0, flex: 1, alignItems: "center", justifyContent: "center",
          paddingHorizontal: 4, paddingVertical: 4, borderBottomWidth: 2,
          borderBottomColor: tab === value ? theme.colors.foreground : "transparent",
          backgroundColor: hovered || pressed ? theme.colors.surface1 : "transparent",
        })}>
        <ModalText theme={theme} muted={tab !== value} strong={tab === value}>{t(value)}</ModalText>
      </Pressable>)}
    </View>}
    {tab === "role" ? <ProfileEditor key={id ?? "new"} {...{ theme, data, onClose, hostId, hosts, currentHostId, currentHostLabel }} bot={details.data?.bot} />
      : id && <Collection key={tab} {...{ theme, id, data, locale, tab, details, hostId }} />}
  </View>;
}

function ProfileEditor({ theme, data, bot, hostId, hosts, currentHostId, currentHostLabel, onClose }: {
  theme: Theme; data: AssistantData; bot?: Bot; hostId?: string;
  hosts: readonly PluginHostSummary[]; currentHostId: string; currentHostLabel: string; onClose(): void;
}) {
  const [name, setName] = useState(bot?.name ?? "");
  const [role, setRole] = useState(bot?.role ?? "");
  const [portrait, setPortrait] = useState<Bot["portrait"]>(bot?.portrait ?? "bean");
  const [color, setColor] = useState(bot?.color ?? colors[0][1]);
  const [customizing, setCustomizing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedHostId, setSelectedHostId] = useState(hostId ?? currentHostId);
  const { target } = useUiMetrics();
  const { t, pending, error, change, setError } = data;
  const selectableHosts = [
    { serverId: currentHostId, label: currentHostLabel },
    ...hosts.filter((host) => host.status === "online" && host.serverId !== currentHostId)
      .map((host) => ({ serverId: host.serverId, label: host.label || host.serverId })),
  ];
  const showHostSelector = !bot && selectableHosts.length > 1;
  async function save() {
    if (!name.trim()) return setError(t("incomplete"));
    const profile = { name, role, portrait, color };
    const result = await change(bot
      ? { op: "update", id: bot.id, profile, hostId }
      : { op: "create", profile, hostId: selectedHostId });
    if (result) onClose();
  }
  if (bot && confirmDelete) return <ConfirmDelete {...{ theme, data }} title={t("removeBot")}
    onCancel={() => setConfirmDelete(false)}
    onDelete={() => void change({ op: "delete", id: bot.id, hostId }).then((result) => { if (result) onClose(); })} />;

  const column = { flexBasis: 200, flexGrow: 1, flexShrink: 1, minWidth: 0 };
  return <View style={{ gap: 12 }}>
    <View style={{ ...wrapRow, alignItems: "flex-start", gap: 12 }}>
      <View style={column}>
        <Field {...{ theme }} label={t("name")} placeholder={t("namePlaceholder")} value={name} onChangeText={setName} maxLength={80} />
      </View>
      {showHostSelector && <View style={[column, { gap: 8 }]}>
        <ModalText theme={theme} strong size="caption">{t("host")}</ModalText>
        <View style={{ ...wrapRow, gap: 4 }}>
          {selectableHosts.map((host) => {
            const selected = selectedHostId === host.serverId;
            return <Pressable key={host.serverId} accessibilityRole="button"
              accessibilityLabel={host.label} accessibilityState={{ selected }}
              onPress={() => setSelectedHostId(host.serverId)}
              style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => ({
                minHeight: target, maxWidth: "100%", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 8, borderWidth: 1,
                borderColor: selected ? theme.colors.accent : theme.colors.border,
                backgroundColor: selected ? theme.colors.surface2 : hovered || pressed ? theme.colors.surface1 : "transparent",
              })}>
              <ModalText theme={theme} strong={selected}>{host.label}</ModalText>
            </Pressable>;
          })}
        </View>
      </View>}
    </View>
    <View style={{ gap: 8 }}>
      <ModalText theme={theme} strong size="caption">{t("avatar")}</ModalText>
      <ScrollView horizontal contentContainerStyle={{ alignItems: "center", gap: 4 }}>
        {portraitChoices.map((value) => <Pressable key={value} accessibilityRole="button"
          accessibilityLabel={t(value)} aria-selected={value === portrait} onPress={() => setPortrait(value)}
          style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => ({
            width: Math.max(target, 48), height: Math.max(target, 48), alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 2,
            borderColor: value === portrait ? theme.colors.accent : "transparent",
            backgroundColor: value === portrait ? theme.colors.surface2 : hovered || pressed ? theme.colors.surface1 : "transparent",
          })}>
          <Portrait bot={{ portrait: value, color }} size={32} />
          {value === portrait && <View pointerEvents="none" aria-hidden style={{
            position: "absolute", top: 2, right: 2, width: 13, height: 13, borderRadius: 7,
            backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center",
          }}>
            <Icon name="Check" size={10} color={theme.colors.accentForeground} />
          </View>}
        </Pressable>)}
      </ScrollView>
    </View>
    <View style={{ gap: 8 }}>
      <ModalText theme={theme} strong size="caption">{t("colors")}</ModalText>
      <View style={{ ...wrapRow, gap: 4 }}>
        {colors.map(([label, value]) => {
          const selected = color.toUpperCase() === value;
          return <Pressable key={value} accessibilityRole="button" accessibilityLabel={t(label)}
            accessibilityState={{ selected }} onPress={() => { setColor(value); setCustomizing(false); }}
            style={{ width: target, height: target, alignItems: "center", justifyContent: "center",
              borderRadius: target / 2, borderWidth: 1, borderColor: selected ? theme.colors.foregroundMuted : "transparent" }}>
            <View style={{ width: 22, height: 22, backgroundColor: value, borderRadius: 11 }} />
          </Pressable>;
        })}
        <Button {...{ theme }} label={t("customColor")} icon="Palette" iconOnly onPress={() => setCustomizing(!customizing)} />
      </View>
      {customizing && <ColorPicker {...{ theme, color }} onChange={setColor}
        labels={{ field: t("colorField"), hue: t("colorHue"), hex: t("colorHex") }} />}
    </View>
    <Field {...{ theme }} label={t("instructions")} placeholder={t("instructionsPlaceholder")} value={role} onChangeText={setRole} multiline maxLength={16_000} />
    <Status {...{ theme }} text={error} />
    <ActionBar leading={bot && !bot.primary && <Button {...{ theme }} label={t("removeBot").replace(/[?？]$/, "")}
      icon="Trash2" iconOnly danger disabled={pending} onPress={() => setConfirmDelete(true)} />}>
      <Button {...{ theme }} outline label={t("cancel")} onPress={onClose} disabled={pending} />
      <Button {...{ theme }} primary label={t(bot ? "save" : "create")} onPress={() => void save()} busy={pending} />
    </ActionBar>
  </View>;
}

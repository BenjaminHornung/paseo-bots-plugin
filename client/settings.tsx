import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation, type AgentRef } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsRow } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { useAssistantData, type AssistantData } from "./data";
import { Collection } from "./collection";
import { messages } from "./strings";
import { Button, Field, Muted, Portrait, Status, row, wrapRow, type Theme } from "./ui";
import type { Bot } from "../shared/bots";

const tabs = ["role", "memory", "skills", "tasks"] as const;
const portraits = ["bean", "square", "sprout", "pebble"] as const;
const colors = [
  ["mint", "#89D3AE"], ["violet", "#ABA3E3"], ["orange", "#F0AD75"], ["blue", "#80B9E8"], ["pink", "#E9A3B3"],
] as const;

export function AssistantSettings({ theme, id, onClose, onOpen }: {
  theme: Theme; id?: string; onClose(): void; onOpen(ref: AgentRef): void;
}) {
  const { locale } = useTranslation(messages);
  const data = useAssistantData();
  const [tab, setTab] = useState<typeof tabs[number]>("role");
  const { t } = data;
  const profile = useQuery({ queryKey: ["assistants", id, "profile"], enabled: Boolean(id),
    queryFn: () => data.call({ op: "get", id: id! }), retry: false });
  if (id && !profile.data?.bot) {
    return <View style={{ gap: 12 }}>
      {profile.isError ? <Status {...{ theme }} text={data.label(profile.error)} /> : <Muted {...{ theme }}>{t("loading")}</Muted>}
      <View style={row}>
        <Button {...{ theme }} label={t("close")} onPress={onClose} />
        {profile.isError && <Button {...{ theme }} label={t("retry")} onPress={() => void profile.refetch()} />}
      </View>
    </View>;
  }
  return <View style={{ gap: 16, width: "100%", maxWidth: 660, alignSelf: "center" }}>
    {id && <>
      <View style={row}>
        <Portrait bot={profile.data!.bot!} size={42} />
        <Text style={{ color: theme.colors.foreground, fontSize: 20, fontWeight: "700", flex: 1 }}>{profile.data!.bot!.name}</Text>
      </View>
      <View style={{ ...row, padding: 4, borderRadius: 11, backgroundColor: theme.colors.surface1, gap: 3 }}>
        {tabs.map((value) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }}
          onPress={() => { data.setError(""); setTab(value); }}
          style={{ minHeight: 44, minWidth: 0, flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 8,
            backgroundColor: tab === value ? theme.colors.surface0 : "transparent" }}>
          <Text style={{ color: tab === value ? theme.colors.foreground : theme.colors.foregroundMuted,
            fontWeight: tab === value ? "700" : "500", textAlign: "center", fontSize: 13 }}>{t(value)}</Text>
        </Pressable>)}
      </View>
    </>}
    {tab === "role" ? <ProfileEditor key={id ?? "new"} {...{ theme, data, onClose, onOpen }} bot={profile.data?.bot} />
      : id && <Collection key={tab} {...{ theme, id, data, locale, tab }} />}
  </View>;
}

function ProfileEditor({ theme, data, bot, onClose, onOpen }: {
  theme: Theme; data: AssistantData; bot?: Bot; onClose(): void; onOpen(ref: AgentRef): void;
}) {
  const [name, setName] = useState(bot?.name ?? "");
  const [role, setRole] = useState(bot?.role ?? "");
  const [portrait, setPortrait] = useState<Bot["portrait"]>(bot?.portrait ?? "bean");
  const [color, setColor] = useState(bot?.color ?? colors[0][1]);
  const [customizing, setCustomizing] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "newChat" | null>(null);
  const [history, setHistory] = useState(false);
  const { t, pending, error, change, setError } = data;
  const validColor = /^#[a-f\d]{6}$/i.test(color);
  async function save() {
    if (!name.trim()) return setError(t("incomplete"));
    if (!validColor) return setError(t("invalidColor"));
    const profile = { name, role, portrait, color };
    const result = await change(bot ? { op: "update", id: bot.id, profile } : { op: "create", profile });
    if (result) onClose();
  }
  async function open(newChat?: boolean, previous?: string) {
    if (!bot) return;
    const result = await change({ op: "open", id: bot.id, newChat, history: previous });
    if (result?.agent) onOpen(result.agent);
  }

  if (confirm) return <View style={{ gap: 12 }}>
    <Text style={{ color: theme.colors.foreground, fontSize: 17, fontWeight: "600" }}>{t(confirm === "delete" ? "removeBot" : "newChatConfirm")}</Text>
    <Status {...{ theme }} text={error} />
    <View style={{ ...wrapRow, justifyContent: "flex-end" }}>
      <Button {...{ theme }} label={t("cancel")} onPress={() => setConfirm(null)} disabled={pending} />
      <Button {...{ theme }} label={t(confirm === "delete" ? "remove" : "newChat")} primary={confirm !== "delete"}
        danger={confirm === "delete"} disabled={pending} onPress={() => {
          if (confirm === "newChat") return void open(true);
          if (bot) void change({ op: "delete", id: bot.id }).then((result) => { if (result) onClose(); });
        }} />
    </View>
  </View>;

  return <View style={{ gap: 14 }}>
    <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>{t("avatar")}</Text>
    <View style={row}>{portraits.map((value) => <Pressable key={value} accessibilityRole="button"
      accessibilityLabel={t(value)} accessibilityState={{ selected: value === portrait }} onPress={() => setPortrait(value)}
      style={{ flex: 1, minHeight: 54, alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1,
        borderColor: value === portrait ? theme.colors.accent : theme.colors.border,
        backgroundColor: value === portrait ? theme.colors.surface2 : theme.colors.surface1 }}>
      <Portrait bot={{ portrait: value, color: validColor ? color : colors[0][1] }} />
    </Pressable>)}</View>
    <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>{t("colors")}</Text>
    <View style={wrapRow}>{colors.map(([label, value]) => <Pressable key={value} accessibilityRole="button"
      accessibilityLabel={t(label)} accessibilityState={{ selected: color.toUpperCase() === value }}
      onPress={() => { setColor(value); setCustomizing(false); }}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, borderWidth: 1,
        borderColor: color.toUpperCase() === value ? theme.colors.accent : "transparent" }}>
      <View style={{ width: 26, height: 26, backgroundColor: value, borderRadius: 13 }} />
    </Pressable>)}
      <Button {...{ theme }} label={t("customColor")} icon="Palette" iconOnly onPress={() => setCustomizing(!customizing)} />
    </View>
    {customizing && <Field {...{ theme }} label={t("customColor")} value={color} onChangeText={setColor} code maxLength={7} />}
    <Field {...{ theme }} label={t("name")} value={name} onChangeText={setName} maxLength={80} />
    <Field {...{ theme }} label={t("instructions")} value={role} onChangeText={setRole} multiline maxLength={16_000} />
    <Status {...{ theme }} text={error} />
    <View style={{ ...wrapRow, justifyContent: "flex-end" }}>
      <Button {...{ theme }} label={t("cancel")} onPress={onClose} disabled={pending} />
      <Button {...{ theme }} primary label={t(bot ? "save" : "create")} onPress={() => void save()} disabled={pending} />
    </View>
    {bot?.agentId && <SettingsCard>
      <SettingsRow label={t("newChat")}><Button {...{ theme }} label={t("newChat")} icon="Plus" iconOnly
        onPress={() => setConfirm("newChat")} /></SettingsRow>
      {bot.history.length > 0 && <SettingsRow label={t("history")}><Button {...{ theme }} label={t("history")}
        icon={history ? "ChevronUp" : "ChevronDown"} iconOnly onPress={() => setHistory(!history)} /></SettingsRow>}
      {history && bot.history.map((id, index) => <SettingsRow label={t("historyChat") + " " + (index + 1)} key={id}>
        <Button {...{ theme }} label={t("historyChat")} icon="ArrowUpRight" iconOnly disabled={pending}
          onPress={() => void open(false, id)} />
      </SettingsRow>)}
    </SettingsCard>}
    {bot && !bot.primary && <Button {...{ theme }} label={t("removeBot").replace(/[?？]$/, "")} icon="Trash2"
      danger onPress={() => setConfirm("delete")} />}
  </View>;
}

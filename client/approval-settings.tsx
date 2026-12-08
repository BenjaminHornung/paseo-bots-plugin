import { useSettings, useTranslation, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsRow, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { approvalSettings } from "../shared/approval-settings";
import { messages } from "./strings";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useAssistantData } from "./data";
import { MailManagement } from "./mail-settings";
import { ModalText, wrapRow, useUiMetrics, ModalLoading } from "./ui";

export function ApprovalSettings({ theme }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(approvalSettings);
  if (settings.status === "loading") return <ModalLoading theme={theme} label={t("loading")} />;

  return <SettingsSection title={t("approvals")}>
    <SettingsCard>
      {settings.status === "ready" ? <>
        <SettingsSwitch label={t("approveSkillChanges")} value={settings.values.approveSkillChanges} disabled={settings.saving}
          onValueChange={(approveSkillChanges) => { void settings.save({ ...settings.values, approveSkillChanges }, settings.revision); }} />
        <SettingsSwitch label={t("approveTaskChanges")} hint={t("approveTaskChangesHint")} value={settings.values.approveTaskChanges} disabled={settings.saving}
          onValueChange={(approveTaskChanges) => { void settings.save({ ...settings.values, approveTaskChanges }, settings.revision); }} />
        <SettingsSwitch label={t("approveMcpChanges")} hint={t("approveMcpChangesHint")} value={settings.values.approveMcpChanges} disabled={settings.saving}
          onValueChange={(approveMcpChanges) => { void settings.save({ ...settings.values, approveMcpChanges }, settings.revision); }} />
        <SettingsSwitch label={t("autoExtractMemories")} hint={t("autoExtractHint")} value={settings.values.autoExtractMemories} disabled={settings.saving}
          onValueChange={(autoExtractMemories) => { void settings.save({ ...settings.values, autoExtractMemories }, settings.revision); }} />
        <SettingsRow label={t("approvalScope")} />
        {settings.saveError && <SettingsAction label={t("failed")} actionLabel={t("retry")} onPress={settings.reload} />}
      </> : <SettingsAction label={t("failed")} actionLabel={t("retry")} onPress={settings.reload} />}
    </SettingsCard>
  </SettingsSection>;
}

export function BotPluginSettings(props: PluginSurfaceProps & { mailInitially?: boolean }) {
  const { theme, host, mailInitially } = props;
  const data = useAssistantData();
  const { t } = data;
  const { target } = useUiMetrics();
  const [mail, setMail] = useState(!!mailInitially);
  useEffect(() => { if (mailInitially) setMail(true); }, [mailInitially]);
  return <View style={{ gap: 16 }}>
    <View accessibilityRole="tablist" accessibilityLabel={t("pluginSettings")} style={wrapRow}>
      {[false, true].map((value) => <Pressable key={String(value)} accessibilityRole="tab"
        accessibilityState={{ selected: mail === value }} onPress={() => setMail(value)}
        style={{ minHeight: target, justifyContent: "center", padding: 8, borderRadius: 8, backgroundColor: mail === value ? theme.colors.surface2 : "transparent" }}>
        <ModalText theme={theme} strong={mail === value}>{t(value ? "mailManage" : "pluginBasics")}</ModalText>
      </Pressable>)}
    </View>
    <View role="tabpanel">{mail ? <MailManagement theme={theme} data={data} hostId={host.id} id="" />
      : <ApprovalSettings {...props} />}</View>
  </View>;
}

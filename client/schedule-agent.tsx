import { useState } from "react";
import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { agentChoices, modelThinking, providerLabel, useAgentOptions, useAgentProviders } from "./agent-options";
import type { TaskAgent } from "../shared/bots";
import { isUnattendedMode } from "../shared/task-permissions";
import type { AssistantData } from "./data";
import { Button, Muted, type Theme } from "./ui";

export function useScheduleAgent(initial: TaskAgent | undefined, defaults: TaskAgent | undefined, enabled: boolean,
  data: AssistantData, theme: Theme, id: string, hostId?: string) {
  const { t, pending } = data;
  const [choice, setChoice] = useState<Partial<TaskAgent>>(initial ? { ...initial, modeId: initial.modeId ?? "" } : defaults ?? {});
  const providers = useAgentProviders(data, enabled, hostId, id);
  const providerOptions = (providers.data ?? []).map((provider) => ({ value: provider, label: providerLabel(provider) }));
  const provider = choice.provider ?? providerOptions[0]?.value ?? "";
  const options = useAgentOptions(data, enabled, provider ? { provider } : undefined, hostId, id);
  const modelChoices = options.data?.models ?? [];
  const modes = options.data?.modes ?? [];
  const modeId = choice.modeId ?? "";
  const selectedMode = modes.find(({ id }) => id === modeId);
  const keepingSavedMode = initial && provider === initial.provider && choice.modeId === (initial.modeId ?? "");
  const modeOptions = agentChoices(modes);
  if (!selectedMode) {
    modeOptions.unshift({ value: modeId, label: modeId || t(keepingSavedMode ? "agentDefault" : "selectSchedulePermissions") });
  }
  const thinking = modelThinking(modelChoices, choice.model);
  const defaultOption = { value: "", label: t("agentDefault") };
  const configuration = providers.isSuccess && options.isSuccess && (selectedMode || keepingSavedMode) && providerOptions.some((item) => item.value === provider)
    ? { provider, model: choice.model || undefined, modeId: modeId || undefined,
      thinkingOptionId: choice.thinkingOptionId || undefined } : undefined;

  const fields = !enabled ? null : providers.isError || options.isError ? <View style={{ gap: 8, alignItems: "flex-start" }}>
    <Muted theme={theme}>{t("scheduleAgentUnavailable")}</Muted>
    <Button theme={theme} outline label={t("retry")} onPress={() => { void providers.refetch(); if (provider) void options.refetch(); }} />
  </View> : <View style={{ gap: 12 }}>
    <SettingsCard>
      <SettingsSelect label={t("scheduleAgent")} value={provider}
        options={provider && !providerOptions.some(({ value }) => value === provider)
          ? [{ value: provider, label: providerLabel(provider) }, ...providerOptions] : providerOptions}
        disabled={pending || !providerOptions.length} onValueChange={(provider) => setChoice({ provider })} />
      <SettingsSelect label={t("scheduleModel")} value={choice.model ?? ""} disabled={pending || !modelChoices.length}
        options={[defaultOption, ...agentChoices(modelChoices)]}
        onValueChange={(model) => setChoice((current) => ({ ...current, model, thinkingOptionId: undefined }))} />
      {thinking.length > 0 && <SettingsSelect label={t("scheduleThinking")} value={choice.thinkingOptionId ?? ""} disabled={pending}
        options={[defaultOption, ...agentChoices(thinking)]}
        onValueChange={(thinkingOptionId) => setChoice((current) => ({ ...current, thinkingOptionId }))} />}
      <SettingsSelect label={t("schedulePermissions")} value={modeId} options={modeOptions}
        hint={selectedMode?.description} disabled={pending || !modes.length}
        onValueChange={(modeId) => {
          if (modeId) setChoice((current) => ({ ...current, modeId }));
        }} />
    </SettingsCard>
    {configuration ? <Muted theme={theme}>{t(isUnattendedMode(modeId) ? "scheduleUnattended" : "schedulePermissionHint")}</Muted>
      : (options.isLoading || providers.isPending || !modes.length) && <Muted theme={theme}>
        {t(options.isLoading || providers.isPending ? "loading" : "scheduleAgentUnavailable")}
      </Muted>}
  </View>;
  return { configuration, fields, needsMode: options.isSuccess && modes.length > 0 && !selectedMode && !keepingSavedMode };
}

import { useState } from "react";
import { usePaseo } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import type { TaskAgent } from "../shared/bots";
import { unattendedMode } from "../shared/task-permissions";
import type { AssistantData } from "./data";
import { Button, Muted, type Theme } from "./ui";

export function useScheduleAgent(initial: TaskAgent | undefined, enabled: boolean, data: AssistantData, theme: Theme) {
  const paseo = usePaseo();
  const { t, pending } = data;
  const [choice, setChoice] = useState<Partial<TaskAgent>>(initial ?? {});
  const providers = useQuery({
    queryKey: ["schedule-agents"], enabled,
    queryFn: async () => {
      const { providers, error } = await paseo.providers.listAvailable();
      if (error) throw new Error(error);
      return providers.filter((item) => item.available).map(({ provider }) => ({ value: provider, label: provider }));
    },
  });
  const providerOptions = providers.data ?? [];
  const provider = choice.provider ?? providerOptions[0]?.value ?? "";
  const options = useQuery({
    queryKey: ["schedule-agent-options", provider], enabled: enabled && Boolean(provider),
    queryFn: async () => {
      const [models, modes] = await Promise.all([
        paseo.providers.listModels(provider), paseo.providers.listModes(provider),
      ]);
      if (models.error || modes.error) throw new Error(models.error ?? modes.error ?? "TASK_AGENT_UNAVAILABLE");
      return { models: models.models?.filter((item) => item.isSelectable !== false) ?? [], modes: modes.modes ?? [] };
    },
  });

  const modelChoices = options.data?.models ?? [];
  const mode = unattendedMode(options.data?.modes ?? [], choice.modeId);
  const thinking = modelChoices.find((item) => item.id === choice.model)?.thinkingOptions ?? [];
  const defaultOption = { value: "", label: t("agentDefault") };
  const configuration = providers.isSuccess && options.isSuccess && mode && providerOptions.some((item) => item.value === provider)
    ? { provider, model: choice.model || undefined, modeId: mode,
      thinkingOptionId: choice.thinkingOptionId || undefined } : undefined;

  const fields = !enabled ? null : providers.isError || options.isError ? <View style={{ gap: 8, alignItems: "flex-start" }}>
    <Muted theme={theme}>{t("scheduleAgentUnavailable")}</Muted>
    <Button theme={theme} outline label={t("retry")} onPress={() => { void providers.refetch(); if (provider) void options.refetch(); }} />
  </View> : <View style={{ gap: 12 }}>
    <SettingsCard>
      <SettingsSelect label={t("scheduleAgent")} value={provider} options={providerOptions}
        disabled={pending || !providerOptions.length} onValueChange={(provider) => setChoice({ provider })} />
      <SettingsSelect label={t("scheduleModel")} value={choice.model ?? ""} disabled={pending || !modelChoices.length}
        options={[defaultOption, ...modelChoices.map(({ id, label }) => ({ value: id, label }))]}
        onValueChange={(model) => setChoice((current) => ({ ...current, model, thinkingOptionId: undefined }))} />
      {thinking.length > 0 && <SettingsSelect label={t("scheduleThinking")} value={choice.thinkingOptionId ?? ""} disabled={pending}
        options={[defaultOption, ...thinking.map(({ id, label }) => ({ value: id, label }))]}
        onValueChange={(thinkingOptionId) => setChoice((current) => ({ ...current, thinkingOptionId }))} />}
    </SettingsCard>
    <Muted theme={theme}>{configuration ? t("scheduleUnattended") : options.isLoading || providers.isPending ? t("loading")
      : options.isSuccess && !mode ? t("scheduleUnattendedUnavailable") : t("scheduleAgentUnavailable")}</Muted>
  </View>;
  return { configuration, fields };
}

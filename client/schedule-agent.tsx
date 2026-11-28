import { useState } from "react";
import { usePaseo } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { unattendedModes, type TaskAgent } from "../shared/bots";
import type { AssistantData } from "./data";
import { Button, Muted, type Theme } from "./ui";

export function useScheduleAgent(initial: TaskAgent | undefined, enabled: boolean, data: AssistantData, theme: Theme) {
  const paseo = usePaseo();
  const { t, pending } = data;
  const [choice, setChoice] = useState<TaskAgent>(initial ? { ...initial, modeId: initial.modeId ?? "" } : { provider: "codex" });
  const providers = useQuery({
    queryKey: ["schedule-agents"], enabled,
    queryFn: async () => {
      const { providers, error } = await paseo.providers.listAvailable();
      if (error) throw new Error(error);
      return providers.filter((item) => item.available).map(({ provider }) => ({ value: provider, label: provider }));
    },
  });
  const options = useQuery({
    queryKey: ["schedule-agent-options", choice.provider], enabled,
    queryFn: async () => {
      const [models, modes] = await Promise.all([
        paseo.providers.listModels(choice.provider), paseo.providers.listModes(choice.provider),
      ]);
      if (models.error || modes.error) throw new Error(models.error ?? modes.error ?? "TASK_AGENT_UNAVAILABLE");
      return { models: models.models?.filter((item) => item.isSelectable !== false) ?? [], modes: modes.modes ?? [] };
    },
  });

  const modelChoices = options.data?.models ?? [];
  const modeChoices = options.data?.modes ?? [];
  const preferred = unattendedModes.find((id) => modeChoices.some((mode) => mode.id === id)) ?? "";
  const mode = choice.modeId ?? preferred;
  const thinking = modelChoices.find((item) => item.id === choice.model)?.thinkingOptions ?? [];
  const defaultOption = { value: "", label: t("agentDefault") };
  const providerOptions = providers.data ?? [];
  const configuration = providers.isSuccess && options.isSuccess && providerOptions.some((item) => item.value === choice.provider)
    ? { provider: choice.provider, model: choice.model || undefined, modeId: mode || undefined,
      thinkingOptionId: choice.thinkingOptionId || undefined } : undefined;

  const fields = !enabled ? null : providers.isError || options.isError ? <View style={{ gap: 8, alignItems: "flex-start" }}>
    <Muted theme={theme}>{t("scheduleAgentUnavailable")}</Muted>
    <Button theme={theme} quiet label={t("retry")} onPress={() => { void providers.refetch(); void options.refetch(); }} />
  </View> : <View style={{ gap: 12 }}>
    <SettingsCard>
      <SettingsSelect label={t("scheduleAgent")} value={choice.provider} options={providerOptions}
        disabled={pending || !providerOptions.length} onValueChange={(provider) => setChoice({ provider })} />
      <SettingsSelect label={t("scheduleModel")} value={choice.model ?? ""} disabled={pending || !modelChoices.length}
        options={[defaultOption, ...modelChoices.map(({ id, label }) => ({ value: id, label }))]}
        onValueChange={(model) => setChoice((current) => ({ ...current, model, thinkingOptionId: undefined }))} />
      {thinking.length > 0 && <SettingsSelect label={t("scheduleThinking")} value={choice.thinkingOptionId ?? ""} disabled={pending}
        options={[defaultOption, ...thinking.map(({ id, label }) => ({ value: id, label }))]}
        onValueChange={(thinkingOptionId) => setChoice((current) => ({ ...current, thinkingOptionId }))} />}
      {modeChoices.length > 0 && <SettingsSelect label={t("schedulePermissions")} value={mode} disabled={pending}
        options={[defaultOption, ...modeChoices.map(({ id, label }) => ({
          value: id, label: unattendedModes.some((candidate) => candidate === id) ? t("scheduleUnattended") : label,
        }))]} onValueChange={(modeId) => setChoice((current) => ({ ...current, modeId }))} />}
    </SettingsCard>
    {!configuration && <Muted theme={theme}>{options.isPending || providers.isPending ? t("loading") : t("scheduleAgentUnavailable")}</Muted>}
    {configuration && unattendedModes.some((id) => id === mode) && <Muted theme={theme}>{t("scheduleUnattendedHint")}</Muted>}
  </View>;
  return { configuration, fields };
}

import { useQuery } from "@tanstack/react-query";
import type { BotAgentConfig } from "../shared/bots";
import type { AssistantData } from "./data";

export function useAgentProviders(data: AssistantData, enabled: boolean, hostId?: string, id?: string) {
  return useQuery({
    queryKey: ["bot-agent-providers", hostId, id], enabled,
    queryFn: async () => (await data.call({ op: "agent-options", hostId, id })).agentOptions?.providers ?? [],
  });
}

export function useAgentOptions(data: AssistantData, enabled: boolean, config?: BotAgentConfig, hostId?: string, id?: string) {
  return useQuery({
    queryKey: ["bot-agent-options", hostId, id, config], enabled: enabled && Boolean(config),
    queryFn: async () => (await data.call({ op: "agent-options", hostId, id, config })).agentOptions,
  });
}

export function providerLabel(provider: string) {
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function agentChoices(options: readonly { id: string; label: string }[]) {
  return options.map(({ id, label }) => ({ value: id, label }));
}

export function modelThinking(models: readonly { id: string; isDefault?: boolean; thinkingOptions?: { id: string; label: string }[] }[],
  model?: string) {
  const selected = model ? models.find((item) => item.id === model) : models.find((item) => item.isDefault) ?? models[0];
  return selected?.thinkingOptions ?? [];
}

export function useEventAgentOptions(data: AssistantData, hostId: string | undefined, id: string,
  choice: Partial<BotAgentConfig>, defaults?: BotAgentConfig | null, useFirstProvider = false) {
  const { t } = data;
  const providers = useAgentProviders(data, true, hostId, id);
  const provider = choice.provider ?? (useFirstProvider ? providers.data?.[0] : undefined) ?? "";
  const options = useAgentOptions(data, !!provider, provider ? { provider } : undefined, hostId, id);
  const models = options.data?.models ?? [];
  const modes = options.data?.modes ?? [];
  const model = choice.model ?? "";
  const modeId = choice.modeId ?? "";
  const thinkingOptionId = choice.thinkingOptionId || undefined;
  const thinking = model ? modelThinking(models, model) : [];
  const providerError = !provider ? t("eventProviderRequired") : providers.isSuccess && !providers.data.includes(provider)
    ? t("eventProviderInvalid") : undefined;
  const modelError = !model ? t("eventSelectModel") : options.isSuccess && !models.some(({ id }) => id === model)
    ? t("eventModelInvalid") : undefined;
  const modeError = !modeId ? t("selectSchedulePermissions") : options.isSuccess && !modes.some(({ id }) => id === modeId)
    ? t("eventModeInvalid") : undefined;
  const thinkingError = thinkingOptionId && options.isSuccess && !thinking.some(({ id }) => id === thinkingOptionId)
    ? t("eventThinkingInvalid") : undefined;
  const missing = [providerError, modelError, modeError, thinkingError].filter(Boolean).join(" · ");
  const valid = providers.isSuccess && options.isSuccess && !missing;
  const usesDefaults = valid && defaults?.provider === provider && defaults.model === model &&
    defaults.modeId === modeId && (defaults.thinkingOptionId || undefined) === thinkingOptionId;
  return { providers, options, provider, model, modeId, thinkingOptionId, models, modes, thinking,
    providerError, modelError, modeError, thinkingError, valid, summaryError: missing || (providers.isError || options.isError ? t("scheduleAgentUnavailable") : undefined),
    summary: usesDefaults ? t("mailRunDefaults") : valid ? [model, modeId].join(" · ") : t("loading") };
}

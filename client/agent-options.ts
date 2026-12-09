import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ManualBotAgent } from "../shared/bots";
import type { AssistantData } from "./data";

export function useAgentProviders(data: AssistantData, enabled: boolean, hostId?: string, id?: string) {
  return useQuery({
    queryKey: ["bot-agent-providers", hostId, id], enabled,
    queryFn: async () => (await data.call({ op: "agent-options", hostId, id })).agentOptions,
  });
}

export function useAgentOptions(data: AssistantData, enabled: boolean, config?: ManualBotAgent, hostId?: string, id?: string) {
  return useQuery({
    queryKey: ["bot-agent-options", hostId, id, config], enabled: enabled && Boolean(config),
    queryFn: async () => (await data.call({ op: "agent-options", hostId, id, config })).agentOptions,
  });
}

export function useAgentModes(data: AssistantData, enabled: boolean, provider: string, hostId?: string, id?: string) {
  return useQuery({
    queryKey: ["bot-agent-modes", hostId, id, provider], enabled: enabled && !!provider,
    queryFn: async () => (await data.call({ op: "agent-options", hostId, id, modeProvider: provider })).agentOptions?.modes ?? [],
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

export function modelChoices(options: readonly { id: string; label: string; source?: string }[]) {
  return options.map(({ id, label, source }) => ({ value: id, label: source && source !== label ? label + " · " + source : label }));
}

export type AgentChoice = { profileId: string } | Partial<ManualBotAgent>;

export function useEventAgentChoice(initial: AgentChoice) {
  const [choice, setChoice] = useState(initial);
  const manual = useRef("profileId" in initial ? {} : initial);
  function chooseModel(reference: { profileId: string } | undefined) {
    if (!("profileId" in choice)) manual.current = choice;
    setChoice(reference ?? manual.current);
  }
  return { choice, setChoice, chooseModel };
}

export function useEventAgentOptions(data: AssistantData, hostId: string | undefined, id: string,
  choice: AgentChoice, useFirstProvider = false) {
  const { t } = data;
  const providers = useAgentProviders(data, true, hostId, id);
  const catalog = providers.data?.providers ?? [];
  const profiles = providers.data?.profiles ?? [];
  const profilesFailed = providers.isError || providers.data?.profilesUnavailable;
  const reference = "profileId" in choice ? choice : undefined;
  const profile = reference && profiles.find(({ id }) => id === reference.profileId);
  const manual = "profileId" in choice ? {} : choice;
  const provider = manual.provider ?? (useFirstProvider ? catalog[0] : undefined) ?? "";
  const options = useAgentOptions(data, !reference && !!provider, provider ? { provider } : undefined, hostId, id);
  const models = modelChoices(options.data?.models ?? []);
  const modes = useAgentModes(data, !reference, provider, hostId, id).data ?? [];
  const model = manual.model ?? "";
  const modeId = manual.modeId || undefined;
  const thinkingOptionId = manual.thinkingOptionId || undefined;
  const thinking = model ? modelThinking(options.data?.models ?? [], model) : [];
  const providerError = !provider ? t("eventProviderRequired") : providers.isSuccess && !catalog.includes(provider)
    ? t("eventProviderInvalid") : undefined;
  const modelError = !model ? t("eventSelectModel") : options.isSuccess && !models.some(({ value }) => value === model)
    ? t("eventModelInvalid") : undefined;
  const thinkingError = thinkingOptionId && options.isSuccess && !thinking.some(({ id }) => id === thinkingOptionId)
    ? t("eventThinkingInvalid") : undefined;
  const missing = [providerError, modelError, thinkingError].filter(Boolean).join(" · ");
  const agent = reference ? profile?.model ? reference : undefined
    : missing ? undefined : { provider, model, ...(modeId && { modeId }), ...(thinkingOptionId && { thinkingOptionId }) };
  const summary = reference ? profile?.name ?? reference.profileId
    : [provider && providerLabel(provider), models.find(({ value }) => value === model)?.label ?? model, modeId, thinkingOptionId]
      .filter(Boolean).join(" · ");
  const summaryError = reference ? profilesFailed ? t("botOptionsUnavailable")
    : providers.isPending ? undefined : !profile ? t("agentProfileUnavailable")
    : !profile.model ? t("eventProfileModelRequired") : undefined
    : missing || (providers.isError || options.isError ? t("scheduleAgentUnavailable") : undefined);
  return { providers, options, catalog, profiles, profilesFailed, reference, provider, model, modeId, thinkingOptionId,
    models, modes, thinking, providerError, modelError, thinkingError, agent, summary, summaryError };
}

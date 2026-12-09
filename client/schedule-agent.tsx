import { useId, useState } from "react";
import { SettingsCard, SettingsRow } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { agentChoices, modelChoices, modelThinking, providerLabel, useAgentModes, useAgentOptions, useAgentProviders } from "./agent-options";
import type { EventTask } from "../shared/event-tasks";
import type { Task, TaskAgent } from "../shared/bots";
import { isUnattendedMode } from "../shared/task-permissions";
import type { AssistantData } from "./data";
import { AgentModelSelect, Select, type SelectProps } from "./rnr/select";
import { ActionBar, Button, ErrorDescription, ModalText, Muted, Status, type Theme } from "./ui";

function ScheduleSelect({ hint, ...props }: Omit<SelectProps<string>, "expanded" | "onToggle" | "onClose" | "descriptionId"> & { hint?: string }) {
  const [expanded, setExpanded] = useState(false);
  const errorId = useId();
  return <SettingsRow label={props.label} hint={hint} error={props.error}>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Select {...props} expanded={expanded} onToggle={() => setExpanded((open) => !open)}
        onClose={() => setExpanded(false)} descriptionId={props.error ? errorId : undefined} />
      {props.error && <ErrorDescription id={errorId} text={props.error} />}
    </View>
  </SettingsRow>;
}

export function SchedulePermissionSettings({ task, agent, id, hostId, data, theme, onClose }: {
  task: Task | EventTask; agent: TaskAgent; id: string; hostId: string; data: AssistantData; theme: Theme; onClose(): void;
}) {
  const { t, pending, error, setError, change } = data;
  const [modeId, setModeId] = useState(agent.modeId ?? "");
  const options = useAgentModes(data, true, agent.provider, hostId, id);
  const modes = options.data ?? [];
  const selected = modes.find(({ id }) => id === modeId);
  return <View style={{ gap: 12 }}>
    <ModalText theme={theme} strong>{"revision" in task ? t("eventTasks") : task.name || t("scheduleResult")}</ModalText>
    <SettingsCard>
      <ScheduleSelect theme={theme} label={t("schedulePermissions")} value={modeId} choices={[{ value: "", label: t("agentModeDefault") }, ...agentChoices(modes)]}
        hint={selected?.description} disabled={pending}
        onChange={(value) => { setError(""); setModeId(value); }} />
    </SettingsCard>
    {options.isPending && <Muted theme={theme}>{t("loading")}</Muted>}
    {options.isError && <View style={{ alignItems: "flex-start", gap: 8 }}>
      <Muted theme={theme}>{t("scheduleAgentUnavailable")}</Muted>
      <Button theme={theme} label={t("retry")} onPress={() => void options.refetch()} />
    </View>}
    <Muted theme={theme}>{t("schedulePermissionsFuture")}</Muted>
    <Status theme={theme} text={error} />
    <ActionBar>
      <Button theme={theme} outline label={t("cancel")} onPress={onClose} disabled={pending} />
      <Button theme={theme} primary label={t("save")} busy={pending} disabled={modeId === (agent.modeId ?? "")}
        onPress={() => void change({ op: "tasks", id, hostId,
          change: "revision" in task ? { action: "update_event_task", id: task.id, revision: task.revision,
            task: { trigger: task.trigger, prompt: task.prompt, agent: { ...agent, model: "model" in task.agent ? task.agent.model : "", modeId: modeId || undefined } } }
            : { action: "permissions", id: task.id, provider: agent.provider, modeId: modeId || null } }).then((result) => { if (result) onClose(); })} />
    </ActionBar>
  </View>;
}

export function useScheduleAgent(initial: TaskAgent | undefined, defaults: TaskAgent | undefined, enabled: boolean,
  data: AssistantData, theme: Theme, id: string, hostId: string | undefined, requireModel: boolean) {
  const { t, pending } = data;
  const [choice, setChoice] = useState<Partial<TaskAgent>>(initial ?? defaults ?? {});
  const [profileId, setProfileId] = useState<string>();
  const providers = useAgentProviders(data, enabled, hostId, id);
  const profiles = (providers.data?.profiles ?? []).filter(({ provider }) => !!provider);
  const providerOptions = (providers.data?.providers ?? []).map((provider) => ({ value: provider, label: providerLabel(provider) }));
  const provider = choice.provider ?? (requireModel ? "" : providerOptions[0]?.value ?? "");
  const options = useAgentOptions(data, enabled, provider ? { provider } : undefined, hostId, id);
  const models = options.data?.models ?? [];
  const modes = useAgentModes(data, enabled, provider, hostId, id).data ?? [];
  const modeId = choice.modeId || undefined;
  const model = models.find(({ id, aliases }) => id === choice.model || (!!choice.model && aliases?.includes(choice.model)));
  const selectedModel = model?.id ?? choice.model;
  const thinking = modelThinking(models, selectedModel);
  const defaultOption = { value: "", label: t("agentDefault") };
  const needsListedModel = requireModel || (!!profileId && !!choice.model);
  const configuration = enabled && provider && (!needsListedModel || model)
    ? { provider, model: selectedModel || undefined, modeId, thinkingOptionId: choice.thinkingOptionId || undefined }
    : undefined;

  function prefill(reference: { profileId: string } | undefined) {
    setProfileId(reference?.profileId);
    const profile = profiles.find(({ id }) => id === reference?.profileId);
    if (profile?.provider) {
      setChoice({ provider: profile.provider, model: profile.model, thinkingOptionId: profile.thinkingOptionId,
        modeId: profile.provider === provider ? modeId : undefined });
    }
  }

  const fields = !enabled ? null : <View style={{ gap: 12 }}>
    <Muted theme={theme}>{t("scheduleProfilePrefillHint")}</Muted>
    <SettingsCard>
      <ScheduleSelect theme={theme} label={t("agentModelConfig")} value="separate" disabled={pending}
        choices={[{ value: "inherit", label: t("scheduleInheritModel"), detail: t("scheduleReferenceUnsupported"), disabled: true },
          { value: "separate", label: t("scheduleOwnModel") }]}
        onChange={() => {}} />
    </SettingsCard>
    <AgentModelSelect theme={theme}
      labels={{ field: t("scheduleAgent"), manual: t("agentManualModel"), profiles: t("agentProfileGroup") }}
      profiles={profiles} profileId={profileId} pending={pending} prefillProfiles onChange={prefill}>
      {requireModel && <Muted theme={theme}>{t("scheduleExplicitModelRequired")}</Muted>}
      <SettingsCard>
        <ScheduleSelect theme={theme} label={t("botProvider")} value={provider} choices={providerOptions}
          placeholder={t("eventProviderRequired")} displayValue={provider ? providerLabel(provider) : undefined}
          disabled={pending || !providerOptions.length} onChange={(provider) => { setProfileId(undefined); setChoice({ provider }); }} />
        <ScheduleSelect theme={theme} label={t("scheduleModel")} value={selectedModel ?? ""} disabled={pending || !models.length}
          placeholder={requireModel ? t("eventSelectModel") : undefined}
          choices={requireModel ? modelChoices(models) : [defaultOption, ...modelChoices(models)]}
          onChange={(model) => { setProfileId(undefined); setChoice((current) => ({ ...current, model, thinkingOptionId: undefined })); }} />
        {thinking.length > 0 && <ScheduleSelect theme={theme} label={t("scheduleThinking")} value={choice.thinkingOptionId ?? ""} disabled={pending}
          choices={[defaultOption, ...agentChoices(thinking)]}
          onChange={(thinkingOptionId) => { setProfileId(undefined); setChoice((current) => ({ ...current, thinkingOptionId })); }} />}
        {(modes.length > 0 || modeId) && <ScheduleSelect theme={theme} label={t("schedulePermissions")} value={modeId ?? ""}
          choices={[{ value: "", label: t("agentModeDefault") }, ...agentChoices(modes)]} disabled={pending}
          hint={modes.find(({ id }) => id === modeId)?.description}
          onChange={(modeId) => setChoice((current) => ({ ...current, modeId }))} />}
      </SettingsCard>
      <Muted theme={theme}>{t(isUnattendedMode(modeId) ? "scheduleUnattended" : "schedulePermissionHint")}</Muted>
    </AgentModelSelect>
    {(providers.isError || options.isError || providers.data?.profilesUnavailable) && <View style={{ gap: 8, alignItems: "flex-start" }}>
      <Muted theme={theme}>{t("scheduleAgentUnavailable")}</Muted>
      <Button theme={theme} outline label={t("retry")} onPress={() => { void providers.refetch(); if (provider) void options.refetch(); }} />
    </View>}
  </View>;
  return { configuration, fields };
}

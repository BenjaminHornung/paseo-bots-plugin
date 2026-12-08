import { useId, useRef, useState } from "react";
import { SettingsCard, SettingsRow } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { agentChoices, modelThinking, providerLabel, useAgentOptions, useAgentProviders } from "./agent-options";
import type { EventTask } from "../shared/event-tasks";
import type { Task, TaskAgent } from "../shared/bots";
import { isUnattendedMode } from "../shared/task-permissions";
import type { AssistantData } from "./data";
import { Select, type SelectProps } from "./rnr/select";
import { ActionBar, Button, ErrorDescription, ModalText, Muted, Status, type Theme } from "./ui";
import { focusFirstControl } from "./web";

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
  const options = useAgentOptions(data, true, { provider: agent.provider }, hostId, id);
  const modes = options.data?.modes ?? [];
  const selected = modes.find(({ id }) => id === modeId);
  return <View style={{ gap: 12 }}>
    <ModalText theme={theme} strong>{"revision" in task ? t("eventTasks") : task.name || t("scheduleResult")}</ModalText>
    <SettingsCard>
      <ScheduleSelect theme={theme} label={t("schedulePermissions")} value={modeId} choices={agentChoices(modes)}
        placeholder={t("agentDefault")} hint={selected?.description} disabled={pending || !modes.length}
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
      <Button theme={theme} primary label={t("save")} busy={pending} disabled={!selected || modeId === agent.modeId}
        onPress={() => void change({ op: "tasks", id, hostId,
          change: "revision" in task ? { action: "update_event_task", id: task.id, revision: task.revision,
            task: { trigger: task.trigger, prompt: task.prompt, agent: { ...task.agent, modeId } } }
            : { action: "permissions", id: task.id, provider: agent.provider, modeId } }).then((result) => { if (result) onClose(); })} />
    </ActionBar>
  </View>;
}

export function useScheduleAgent(initial: TaskAgent | undefined, defaults: TaskAgent | undefined, enabled: boolean,
  data: AssistantData, theme: Theme, id: string, hostId: string | undefined, attempted: boolean) {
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
  const permissions = useRef<View>(null);
  const keepingSavedMode = initial && provider === initial.provider && choice.modeId === (initial.modeId ?? "");
  const usesProviderDefault = options.isSuccess && modes.length === 0 && !modeId;
  const thinking = modelThinking(modelChoices, choice.model);
  const defaultOption = { value: "", label: t("agentDefault") };
  const configuration = providers.isSuccess && options.isSuccess && (selectedMode || keepingSavedMode || usesProviderDefault) &&
    providerOptions.some((item) => item.value === provider)
    ? { provider, model: choice.model || undefined, modeId: modeId || undefined,
      thinkingOptionId: choice.thinkingOptionId || undefined } : undefined;
  const permissionError = attempted && modes.length > 0 && !selectedMode && !keepingSavedMode;

  const fields = !enabled ? null : providers.isError || options.isError ? <View style={{ gap: 8, alignItems: "flex-start" }}>
    <Muted theme={theme}>{t("scheduleAgentUnavailable")}</Muted>
    <Button theme={theme} outline label={t("retry")} onPress={() => { void providers.refetch(); if (provider) void options.refetch(); }} />
  </View> : <View style={{ gap: 12 }}>
    <SettingsCard>
      <ScheduleSelect theme={theme} label={t("scheduleAgent")} value={provider} choices={providerOptions}
        placeholder={t("eventProviderRequired")} displayValue={provider ? providerLabel(provider) : undefined}
        disabled={pending || !providerOptions.length} onChange={(provider) => setChoice({ provider })} />
      <ScheduleSelect theme={theme} label={t("scheduleModel")} value={choice.model ?? ""} disabled={pending || !modelChoices.length}
        choices={[defaultOption, ...agentChoices(modelChoices)]}
        onChange={(model) => setChoice((current) => ({ ...current, model, thinkingOptionId: undefined }))} />
      {thinking.length > 0 && <ScheduleSelect theme={theme} label={t("scheduleThinking")} value={choice.thinkingOptionId ?? ""} disabled={pending}
        choices={[defaultOption, ...agentChoices(thinking)]}
        onChange={(thinkingOptionId) => setChoice((current) => ({ ...current, thinkingOptionId }))} />}
      <View ref={permissions}>
        <ScheduleSelect theme={theme} label={t("schedulePermissions")} value={modeId} choices={agentChoices(modes)}
          placeholder={t(keepingSavedMode || usesProviderDefault ? "agentDefault" : "selectSchedulePermissions")}
          error={permissionError ? t("selectSchedulePermissions") : undefined}
          hint={selectedMode?.description} disabled={pending || !modes.length}
          onChange={(modeId) => setChoice((current) => ({ ...current, modeId }))} />
      </View>
    </SettingsCard>
    {configuration ? <Muted theme={theme}>{t(isUnattendedMode(modeId) ? "scheduleUnattended" : "schedulePermissionHint")}</Muted>
      : (options.isLoading || providers.isPending || !modes.length) && <Muted theme={theme}>
        {t(options.isLoading || providers.isPending ? "loading" : "scheduleAgentUnavailable")}
      </Muted>}
  </View>;
  return { configuration, fields, focusPermissions: () => focusFirstControl(permissions.current) };
}

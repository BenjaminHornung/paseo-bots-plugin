import { useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { Switch, View } from "react-native";
import type { BotAgentConfig } from "../shared/bots";
import { agentChoices, modelThinking, providerLabel, useAgentOptions, useAgentProviders } from "./agent-options";
import type { AssistantData } from "./data";
import { Button, Disclosure, ErrorDescription, ModalLoading, ModalText, ReviewControlReveal, row, useUiMetrics, type Theme } from "./ui";
import type { agentConfigErrorField } from "./review-content";
import { Select, type SelectProps } from "./rnr/select";

type Choice<Value extends string = string> = { value: Value; label: string };
type SelectField<Value extends string = string> = {
  key: string; label: string; value: Value; choices: readonly Choice<Value>[]; change(value: Value): void; disabled?: boolean;
};
type ToggleField = { key: string; label: string; toggle: boolean; change(value: boolean): void };
type ControlField = SelectField | ToggleField;

export function agentConfigSummary(config: BotAgentConfig | null | undefined, hostDefault: string) {
  return config ? [providerLabel(config.provider), config.model, config.thinkingOptionId, config.modeId].filter(Boolean).join(" · ") : hostDefault;
}

export function BotAgentSettings({ theme, data, id, hostId, config, onChange, pending = data.pending, focusRequest, issue, title }: {
  theme: Theme; data: AssistantData; id?: string; hostId?: string; config?: BotAgentConfig | null;
  onChange(value: BotAgentConfig | null): void; pending?: boolean; focusRequest?: number; title?: string;
  issue?: { field: NonNullable<ReturnType<typeof agentConfigErrorField>>; text: string };
}) {
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState<string>();
  const failedControl = useRef<View>(null);
  const revealControl = useContext(ReviewControlReveal);
  const focusedRequest = useRef(0);
  const errorId = useId();
  useLayoutEffect(() => {
    if (!focusRequest) return;
    setExpanded(true);
    setOpen(undefined);
  }, [focusRequest]);
  const { t } = data;
  const { target } = useUiMetrics();
  const providers = useAgentProviders(data, expanded, hostId, id);
  const available = providers.data ?? [];
  const provider = config?.provider ?? "";
  const providerChoices = provider && !available.includes(provider) ? [provider, ...available] : available;
  const options = useAgentOptions(data, expanded, config ?? (available[0] ? { provider: available[0] } : undefined), hostId, id);
  const { models = [], modes = [], controls, options: effective } = options.data ?? {};
  const fallback = { value: "", label: t("agentDefault") };
  const disabled = !config || pending;
  const thinking = modelThinking(models, config?.model);
  const fields: ControlField[] = [
    { key: "provider", label: t("botProvider"), value: provider,
      choices: [{ value: "", label: t("hostDefault") }, ...providerChoices.map((value) => ({ value, label: providerLabel(value) }))],
      disabled: pending || !providers.isSuccess,
      change: (value: string) => onChange(value ? { provider: value } : null) },
    { key: "model", label: t("scheduleModel"), value: config?.model ?? "", choices: [fallback, ...agentChoices(models)],
      disabled: disabled || !models.length,
      change: (model: string) => config && onChange({ ...config, model: model || undefined, thinkingOptionId: undefined, options: undefined }) },
    { key: "thinking", label: t("scheduleThinking"), value: config?.thinkingOptionId ?? "", choices: [fallback, ...agentChoices(thinking)],
      disabled: disabled || !thinking.length,
      change: (thinkingOptionId: string) => config && onChange({ ...config, thinkingOptionId: thinkingOptionId || undefined }) },
    { key: "mode", label: t("schedulePermissions"), value: config?.modeId ?? "", choices: [fallback, ...agentChoices(modes)],
      disabled: disabled || !modes.length,
      change: (modeId: string) => config && onChange({ ...config, modeId: modeId || undefined }) },
  ];
  if (config) {
    for (const control of controls ?? []) {
      const value = config.options?.[control.key] ?? effective?.[control.key] ?? control.defaultValue;
      function update(option: string | boolean) {
        onChange({ ...config!, options: { ...config!.options, [control.key]: option } });
      }
      const key = "option:" + control.key;
      fields.push(control.type === "toggle" ? { key, label: control.label, toggle: value === true, change: update }
        : { key, label: control.label, value: typeof value === "string" ? value : "", choices: control.choices,
          disabled: pending || !control.choices.length, change: update });
    }
  }
  const hint = modes.find(({ id }) => id === config?.modeId)?.description;
  const failed = providers.isError || (Boolean(config) && (options.isError || (options.isSuccess && !controls)));
  const loading = providers.isPending || (Boolean(config) && options.isPending);
  const failedKey = issue?.field === "options"
    ? fields.find((field) => !("toggle" in field) && field.key.startsWith("option:"))?.key ?? "provider"
    : issue?.field;
  const failedField = fields.find((field): field is SelectField => !("toggle" in field) && field.key === failedKey);
  const canFocus = failedField && !failedField.disabled;
  useLayoutEffect(() => {
    const control = failedControl.current;
    if (!expanded || !issue || !focusRequest || focusRequest === focusedRequest.current || !control) return;
    revealControl?.(control, !!canFocus);
    if (canFocus) focusedRequest.current = focusRequest;
  }, [expanded, focusRequest, canFocus, issue?.field, issue?.text, revealControl]);
  return <Disclosure theme={theme} icon="SlidersHorizontal" title={title ?? t("botAdvanced")}
    summary={agentConfigSummary(config, t("hostDefault"))} compactSummary expanded={expanded}
    onToggle={() => { setExpanded(!expanded); setOpen(undefined); }}>
      <View style={{ gap: 10 }}>
        {Array.from({ length: Math.ceil(fields.length / 2) }, (_, index) => <View key={index}
          style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
          {fields.slice(index * 2, index * 2 + 2).map((field) => <View key={field.key} style={{ flex: 1, minWidth: 0, gap: 8 }}>
            <ModalText theme={theme} strong size="caption">{field.label}</ModalText>
            {"toggle" in field ? <View style={{ minHeight: target, justifyContent: "center", alignItems: "flex-start" }}>
              <Switch value={field.toggle} disabled={pending} onValueChange={field.change} accessibilityLabel={field.label}
                trackColor={{ false: theme.colors.surface2, true: theme.colors.accent }} />
            </View> : <AgentSelect {...{ field, theme }} expanded={open === field.key}
              controlRef={failedKey === field.key ? failedControl : undefined}
              descriptionId={failedKey === field.key ? errorId : undefined}
              error={failedKey === field.key ? issue?.text : undefined}
              onToggle={() => setOpen(open === field.key ? undefined : field.key)} onClose={() => setOpen(undefined)} />}
          </View>)}
          {fields.length % 2 === 1 && index * 2 + 1 === fields.length && <View style={{ flex: 1 }} />}
        </View>)}
      </View>
      {loading && <ModalLoading theme={theme} label={t("loading")} />}
      {failed && <View style={{ ...row, flexWrap: "wrap" }}>
        <ModalText theme={theme} muted size="caption">{t("botOptionsUnavailable")}</ModalText>
        <Button theme={theme} label={t("retry")} outline onPress={() => {
          void providers.refetch();
          if (config) void options.refetch();
        }} />
      </View>}
      {hint && <ModalText theme={theme} muted size="caption">{hint}</ModalText>}
      <ModalText theme={theme} muted size="caption">{t("botScheduleDefaults")}</ModalText>
      {issue && <ErrorDescription id={errorId} text={issue.text} />}
  </Disclosure>;
}

export function AgentSelect<Value extends string>({ field, ...props }:
  Omit<SelectProps<Value>, "label" | "value" | "choices" | "disabled" | "onChange"> & { field: SelectField<Value> }) {
  return <Select {...props} label={field.label} value={field.value} choices={field.choices}
    disabled={field.disabled} onChange={field.change} />;
}

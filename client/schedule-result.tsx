import { MailRow, mailDeliveryLabel } from "./mail-settings";
import { useQuery } from "@tanstack/react-query";
import { useHosts, usePaseo, useRpc, useTranslation, type PluginClientContext, type PluginTimelineItemProps, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import * as pluginUi from "@getpaseo/plugin/client/ui";
import { Markdown, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useRef, useState, type ComponentType } from "react";
import { Linking, View } from "react-native";
import type { z } from "zod";
import { isQuietTriageResult, type scheduledResult } from "../shared/bots";
import { triageReport, triageReportLinks } from "../shared/triage-report";
import { useAssistantData } from "./data";
import { EventTaskEditor, useEventTasks } from "./event-tasks";
import { SchedulePermissionSettings } from "./schedule-agent";
import { messages } from "./strings";
import { Card } from "./rnr/card";
import { Button, CardTitle, Message, ModalLoading, ModalDismiss, ModalText, UiMetrics, useUiMetrics, wrapRow } from "./ui";

type Props = PluginTimelineItemProps<z.infer<typeof scheduledResult>> & {
  openScreen: PluginClientContext["openScreen"];
  workspaceLayout?: PluginClientContext["workspaceLayout"];
};

export function ScheduledResult(props: Props) {
  const { item: { data }, theme, layout } = props;
  const { t } = useTranslation(messages);
  if (isQuietTriageResult(data.scheduleId, data.state, data.text)) return null;
  return <UiMetrics compact={layout.compact || layout.platform !== "web"}>
    {data.state === "completed" && data.hubUrl && !data.eventTaskId ? <Card style={{ gap: 8, paddingVertical: 8 }}>
      <CardTitle theme={theme} icon="CircleCheck" tone={theme.colors.statusSuccess}>{data.name || t("scheduleResult")}</CardTitle>
      {data.text && <Markdown>{data.text}</Markdown>}
      <HubActivity theme={theme} url={data.hubUrl} label={t("hubRunLink")} />
    </Card> : <ScheduleNotice {...props} />}
  </UiMetrics>;
}

function ScheduleNotice({ item: { data }, agentId, theme, layout, host, openScreen, workspaceLayout }: Props) {
  const { t, locale } = useTranslation(messages);
  const { inset } = useUiMetrics();
  const paseo = usePaseo();
  const hostId = host.id;
  const connected = useHosts().some(({ serverId, status }) => serverId === hostId && status === "online");
  const assistant = useAssistantData();
  const [width, setWidth] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const childDismiss = useRef<(() => void) | null>(null);
  const { botId, scheduleId, eventTaskId, runAgentId, startedAt, permissionStopped } = data;
  const snapshot = useQuery({
    queryKey: ["mail-snapshot", hostId, botId, data.mailSnapshotId], retry: false, gcTime: 0,
    enabled: connected && mailOpen && !!botId && !!data.mailSnapshotId,
    queryFn: async () => (await assistant.call({ op: "mail", id: botId!, hostId,
      change: { action: "snapshot", runId: data.mailSnapshotId! } })).mail?.snapshot ?? null,
  });
  const needsMailStatus = (statuses?: string[]) => statuses?.some((status) => status === "awaiting_confirmation" || status === "queued");
  const delivery = useQuery({
    queryKey: ["mail-run-status", hostId, botId, runAgentId], retry: false,
    enabled: connected && !!botId && !!runAgentId && needsMailStatus(data.mailSendStatuses) === true,
    queryFn: async () => (await assistant.call({ op: "mail", id: botId!, hostId, change: { action: "run_status", agentId: runAgentId! } })).mail?.statuses ?? [],
    refetchInterval: (query) => !query.state.data?.length || needsMailStatus(query.state.data) ? 2000 : false,
  });
  const sendStatuses = delivery.data?.length ? delivery.data : data.mailSendStatuses;
  const noSubmission = data.mailForwardExpected && !sendStatuses?.length;
  const permission = data.state === "permission";
  const repairEvent = Boolean(eventTaskId && !permission && !runAgentId);
  const completed = data.state === "completed";
  const eventTestID = eventTaskId ? "bot-event-run-receipt" : undefined;
  const color = completed ? theme.colors.statusSuccess
    : permission ? theme.colors.statusWarning : theme.colors.statusDanger;
  const wide = width >= 440;
  const runs = useQuery({
    queryKey: ["schedule-run-agent", hostId, runAgentId], enabled: connected && !permission && Boolean(runAgentId), retry: false,
    queryFn: async () => (await paseo.agents.ref(runAgentId!).refresh())?.agent ?? null,
  });
  const tasks = useQuery({
    queryKey: ["assistants", botId, "tasks", hostId], enabled: connected && permission && Boolean(botId && scheduleId), retry: false,
    queryFn: () => assistant.call({ op: "tasks", id: botId!, hostId, change: { action: "list" } }),
  });
  const findTask = (entries = tasks.data?.tasks) => entries?.find((task) => task.id === scheduleId && task.status !== "completed");
  const eventTasks = useEventTasks({ data: assistant, id: botId ?? "", hostId }, connected && (permission || repairEvent) && Boolean(botId && eventTaskId));
  const task = eventTaskId ? eventTasks.data?.find(({ id }) => id === eventTaskId) : tasks.isSuccess ? findTask() : undefined;
  const time = startedAt && new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(startedAt));
  const action = connected && (permission || repairEvent ? botId && task?.agent : runAgentId && runs.isSuccess && runs.data);
  const detail = data.text.trim();
  const diagnostic = detail === "MCP_PROVIDER_UNSUPPORTED" ? t("mcpUnsupported")
    : detail === "MCP_RUN_FAILED" ? t("mcpRunFailed") : detail;
  const reason = data.eventConfigUnavailable ? t("eventConfigUnavailable")
    : completed ? "" : diagnostic || (permission && !(eventTaskId && permissionStopped) ? t("schedulePermissionAction") : "");
  const triage = scheduleId && completed ? triageReportLinks(data.text) : undefined;
  const markdown = completed ? (triage?.text ?? data.text).trim() : "";
  const leadingDivider = /^(?:[ \t]*\r?\n)*---[ \t]*\r?\n[ \t]*\r?\n(?=[\s\S]*\S)/.exec(markdown);
  const body = leadingDivider ? markdown.slice(leadingDivider[0].length) : markdown;
  const state = completed ? "scheduleRunSucceeded"
    : permission ? (permissionStopped ? "scheduleRunPermission" : "schedulePermissionRequested") : "scheduleRunFailed";

  async function open() {
    if ((permission || repairEvent) && eventTaskId) {
      const result = await eventTasks.refetch();
      if (result.data?.some(({ id }) => id === eventTaskId)) {
        assistant.setError("");
        setSettingsOpen(true);
      }
    } else if (permission) {
      const result = await tasks.refetch();
      if (result.isSuccess && findTask(result.data?.tasks)?.agent) {
        assistant.setError("");
        setSettingsOpen(true);
      }
    } else if (runAgentId) {
      const result = await runs.refetch();
      if (result.isSuccess && result.data) openScreen({ screenId: "open-chat", params: { agentId: runAgentId, serverId: hostId } });
    }
  }

  const button = action && <Button theme={theme}
    label={t(permission ? "viewSchedulePermissions" : repairEvent ? "eventViewTask" : "viewScheduleRun")}
    icon={permission || repairEvent ? "Settings2" : "ArrowUpRight"} disabled={tasks.isFetching || runs.isFetching || eventTasks.isFetching}
    onPress={() => void open()} />;
  const openMail = connected && data.mailSnapshotId && <Button theme={theme} label={t("mailViewOriginal")} onPress={() => setMailOpen(true)} />;
  const card = {
    borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface0, padding: wide ? 16 : 12,
  };
  return <>
    <Card testID={eventTestID} accessibilityLiveRegion={eventTaskId ? "polite" : undefined}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={card}>
      <View style={{ ...wrapRow, columnGap: 12, rowGap: 4 }}>
        <View testID={eventTestID && eventTestID + "-title"}
          style={{ ...wrapRow, minWidth: 0, maxWidth: "100%", columnGap: 12, rowGap: 4 }}>
          <View style={{ minWidth: 0, flexShrink: 1 }}>
            <CardTitle theme={theme} icon={completed ? "CircleCheck" : permission ? "CircleAlert" : "CircleX"} tone={color}>
              {data.name || t(eventTaskId ? "eventTaskResult" : "scheduleResult")}
            </CardTitle>
          </View>
          <ModalText theme={theme} strong color={color}>{t(state)}</ModalText>
        </View>
        {time && <View style={{ marginStart: "auto" }}><ModalText theme={theme} muted size="caption">{time}</ModalText></View>}
      </View>
      {(markdown || reason || permissionStopped || action || openMail || sendStatuses?.length || noSubmission) && <View style={{ marginTop: 12, gap: 12, flexDirection: wide ? "row" : "column" }}>
        {leadingDivider && <View role="separator"
          style={{ position: "absolute", top: 0, start: 0, end: 0, borderTopWidth: 1, borderTopColor: theme.colors.border }} />}
        {(markdown || reason || permissionStopped || sendStatuses?.length || noSubmission) && <View testID={eventTestID && eventTestID + "-body"}
          style={{ gap: 4, minWidth: 0, ...(wide && { flex: 1 }),
            ...(leadingDivider && { paddingTop: 1 + (layout.compact ? 12 : 16) }) }}>
          {body ? <Markdown>{body}</Markdown> : reason ? <ModalText theme={theme}>{reason}</ModalText> : null}
          {sendStatuses?.map((status, index) => <ModalText key={index} theme={theme} muted>{t(mailDeliveryLabel[status])}</ModalText>)}
          {noSubmission && <ModalText theme={theme} muted>{t("mailNotSubmitted")}</ModalText>}
          {permissionStopped && <ModalText theme={theme} muted size="caption">{t("schedulePermissionsFuture")}</ModalText>}
        </View>}
        {(button || openMail) && <View testID={eventTestID && eventTestID + "-action"}
          style={{ ...wrapRow, gap: 8, maxWidth: "100%", alignSelf: "flex-end", marginStart: "auto" }}>{openMail}{button}</View>}
      </View>}
      {triage?.links.length ? <TriageReportActions {...{ agentId, theme, host, openScreen, workspaceLayout }} links={triage.links} /> : null}
      {data.hubUrl && <HubActivity theme={theme} url={data.hubUrl} label={t("hubRunLink")} />}
    </Card>
    {mailOpen && <Modal open title={t("mailViewOriginal")} onOpenChange={setMailOpen}>
      <Modal.Content contentContainerStyle={{ paddingHorizontal: inset, paddingVertical: 20 }}>
        {snapshot.isPending ? <ModalLoading theme={theme} label={t("loading")} />
          : snapshot.isError || !snapshot.data ? <Message theme={theme} text={snapshot.isError ? assistant.label(snapshot.error) : t("mailContentUnavailable")} />
          : <View style={{ gap: 8 }}>
            <MailRow theme={theme} label={t("mailFrom")}>{snapshot.data.from}</MailRow>
            <MailRow theme={theme} label={t("mailSubject")}>{snapshot.data.subject || t("mailNoSubject")}</MailRow>
            {snapshot.data.receivedAt && <ModalText theme={theme} muted>{new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" })
              .format(new Date(snapshot.data.receivedAt))}</ModalText>}
            <ModalText theme={theme}>{snapshot.data.bodyText}</ModalText>
            {snapshot.data.truncated && <ModalText theme={theme} muted>{t("mailUnknownMatch")}</ModalText>}
          </View>}
      </Modal.Content>
    </Modal>}
    {settingsOpen && connected && botId && task?.agent && <Modal open title={t(repairEvent ? "eventViewTask" : "schedulePermissions")}
      onOpenChange={(visible) => {
        if (visible) return;
        if (childDismiss.current) childDismiss.current();
        else setSettingsOpen(false);
      }}>
      <Modal.Content contentContainerStyle={{ paddingHorizontal: inset, paddingVertical: 20 }}>
        <ModalDismiss.Provider value={childDismiss}>
          {repairEvent && "revision" in task
            ? <EventTaskEditor {...{ task, hostId, theme }} data={assistant} id={botId}
              onClose={() => setSettingsOpen(false)} onConnect={() => setSettingsOpen(false)} />
            : <SchedulePermissionSettings {...{ task, hostId, theme }} agent={task.agent} data={assistant} id={botId}
              onClose={() => setSettingsOpen(false)} />}
        </ModalDismiss.Provider>
      </Modal.Content>
    </Modal>}
  </>;
}

function TriageReportActions({ links, agentId, theme, host, openScreen, workspaceLayout }: Pick<Props, "agentId" | "theme" | "host" | "openScreen" | "workspaceLayout"> & {
  links: ReturnType<typeof triageReportLinks>["links"];
}) {
  const { t } = useTranslation(messages);
  const { inset } = useUiMetrics();
  const paseo = usePaseo();
  const [selected, setSelected] = useState<(typeof links)[number]>();
  const readReport = useRpc(triageReport);
  const report = useTriageReport(host.id, selected);

  async function openInExplorer(target: { panelId: string; params: Record<string, string> }) {
    if (!workspaceLayout) return false;
    try {
      const agent = paseo.agents.ref(agentId);
      const workspaceId = agent.workspaceId ?? (await agent.refresh())?.agent.workspaceId;
      if (!workspaceId) return false;
      const layout = workspaceLayout(workspaceId);
      const placement = { type: "explorer" } as const;
      const opened = layout.open(target, { placement });
      if (!layout.get().panes.some((pane) => pane.kind === "explorer" && pane.id === opened.paneId)) {
        layout.move(opened.tabId, placement);
      }
      layout.explorer.show();
      return true;
    } catch {
      return false;
    }
  }

  async function openReport(link: (typeof links)[number]) {
    if (workspaceLayout) {
      const { day, file, agentId } = link;
      const saved = await readReport({ day, file, agentId }).catch(() => null);
      if (saved && await openInExplorer({ panelId: "paseo/file", params: { path: saved.path } })) return;
      if (await openInExplorer({ panelId: "triage-report", params: { day, file, agentId } })) return;
    }
    setSelected(link);
  }

  async function openAnalysis(link: (typeof links)[number]) {
    if (!AgentChat || !await openInExplorer({ panelId: "triage-analysis", params: { agentId: link.agentId } })) {
      openScreen({ screenId: "open-chat", params: { agentId: link.agentId, serverId: host.id } });
    }
  }
  return <>
    <View style={{ marginTop: 10, gap: 6 }}>
      {links.map((link) => <View key={link.day + "/" + link.file} style={{ ...wrapRow, gap: 6 }}>
        <ModalText theme={theme}>{link.label}</ModalText>
        <Button theme={theme} label={t("triageViewReport")} icon="FileText" onPress={() => void openReport(link)} />
        <Button theme={theme} label={t("triageOpenAnalysis")} icon="ArrowUpRight"
          onPress={() => void openAnalysis(link)} />
      </View>)}
    </View>
    {selected && <Modal open title={report.data?.title || t("triageViewReport")} onOpenChange={(open) => {
      if (!open) setSelected(undefined);
    }}>
      <Modal.Content contentContainerStyle={{ paddingHorizontal: inset, paddingVertical: 20 }}>
        <TriageReportBody {...{ theme, report }} />
      </Modal.Content>
    </Modal>}
  </>;
}

type TriageReportParams = Pick<ReturnType<typeof triageReportLinks>["links"][number], "day" | "file" | "agentId">;

function useTriageReport(hostId: string, selected?: TriageReportParams) {
  const read = useRpc(triageReport);
  return useQuery({
    queryKey: ["triage-report", hostId, selected?.day, selected?.file, selected?.agentId],
    retry: false, gcTime: 0,
    queryFn: selected ? () => read({ day: selected.day, file: selected.file, agentId: selected.agentId }) : undefined,
    enabled: !!selected,
  });
}

function TriageReportBody({ theme, report }: { theme: Props["theme"]; report: ReturnType<typeof useTriageReport> }) {
  const { t } = useTranslation(messages);
  if (report.isPending) return <ModalLoading theme={theme} label={t("loading")} />;
  if (!report.data) return <Message theme={theme} text={t("triageReportUnavailable")} />;
  return <Markdown>{report.data.text}</Markdown>;
}

export function TriageReportPanel({ params, host, theme }: PluginWorkspacePanelProps) {
  const parsed = triageReport.input.safeParse(params);
  const report = useTriageReport(host.id, parsed.data);
  if (!parsed.success) return null;
  return <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
    <TriageReportBody {...{ theme, report }} />
  </ScrollView>;
}

const { AgentChat } = pluginUi as typeof pluginUi & {
  AgentChat?: ComponentType<{ agentId: string; hostId: string }>;
};

export function TriageAnalysisPanel({ params, host }: PluginWorkspacePanelProps) {
  const parsed = triageReport.input.pick({ agentId: true }).safeParse(params);
  if (!AgentChat || !parsed.success) return null;
  return <View style={{ flex: 1, minHeight: 0 }}>
    <AgentChat key={parsed.data.agentId} agentId={parsed.data.agentId} hostId={host.id} />
  </View>;
}

function HubActivity({ theme, url, label }: { theme: Props["theme"]; url: string; label: string }) {
  return <View style={{ alignSelf: "flex-start" }}>
    <Button theme={theme} quiet label={label} icon="ExternalLink"
      onPress={() => void Linking.openURL(url).catch(() => undefined)} />
  </View>;
}

import { MAIL_CARD_KIND, mailCard } from "./shared/mail";
import { setMailSettingsNavigation } from "./client/mail-settings";
import { MailCard } from "./client/mail-card";
import { mailConnectionTimeline } from "./client/mail-timeline";
import { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { type PluginClientContext, type PluginScreenProps, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { AssistantSidebar } from "./client/sidebar";
import { connectAssistantHost } from "./client/data";
import { messages } from "./client/strings";
import { UiMetrics } from "./client/ui";
import { installReviews } from "./client/reviews";
import { resumeMailEventEditor } from "./client/event-tasks";
import { BotPluginSettings } from "./client/approval-settings";
import { REVIEW_KIND, reviewRow, scheduledResult, SCHEDULE_RESULT_KIND } from "./shared/bots";
import { ScheduledResult, TriageAnalysisPanel, TriageReportPanel } from "./client/schedule-result";
import { triageReport } from "./shared/triage-report";
import { BOT_DELEGATION_ATTACHMENT, botDelegationSearch, DELEGATION_STARTED_KIND, delegationStarted } from "./shared/delegation";
import { CompactDelegationComposer, DelegationComposerItem, DelegationStarted } from "./client/delegation";
import { delegationTimeline } from "./client/delegation-timeline";
import { registerBotShortcuts } from "./client/bot-shortcuts";

function OpenChat({ navigation, params }: PluginScreenProps) {
  // Paseo 0.17 exposes native Agent navigation to screens, but not to sidebar items.
  const { agentId, serverId } = params;
  useEffect(() => {
    if (navigation && agentId && serverId) navigation.openAgent({ agentId, serverId });
  }, [navigation, agentId, serverId]);
  return null;
}

export default function contribute(client: PluginClientContext) {
  const { cache, disconnect } = connectAssistantHost(client);
  const reviews = installReviews(client, cache);
  const removeShortcuts = registerBotShortcuts(client);
  function Sidebar(props: PluginSidebarItemProps) {
    const compact = props.layout.compact || props.layout.platform !== "web";
    const reviewScopes = reviews.useScopes() ?? undefined;
    return <QueryClientProvider client={cache}>
      <UiMetrics compact={compact}>{compact && <CompactDelegationComposer />}<AssistantSidebar key={props.host.id} {...props}
        reviewScopes={reviewScopes} shortcutsEnabled={Boolean(removeShortcuts)} /></UiMetrics>
    </QueryClientProvider>;
  }

  const removeSidebar = client.addSidebarHeaderItem({ id: "assistants", title: messages.message("assistants"), Component: Sidebar });
  let mailRequested = false;
  let disposed = false;
  let removeSettingsNavigation: (() => void) | undefined;
  if (typeof client.openSettings === "function") {
    void client.paseo.hosts.list().then(({ self }) => {
      if (disposed) return;
      removeSettingsNavigation = setMailSettingsNavigation(self.serverId, () => {
        mailRequested = true;
        client.openSettings("approvals");
      });
    }).catch(() => undefined);
  }
  function Settings(props: import("@getpaseo/plugin/client").PluginSurfaceProps) {
    const initial = mailRequested;
    useEffect(() => {
      mailRequested = false;
      return () => { if (initial) resumeMailEventEditor(props.host.id); };
    }, [props.host.id]);
    return <QueryClientProvider client={cache}>
      <UiMetrics compact={props.layout.compact || props.layout.platform !== "web"}>
        <BotPluginSettings {...props} mailInitially={initial} />
      </UiMetrics>
    </QueryClientProvider>;
  }
  const removeSettings = client.addSettingsScreen({
    id: "approvals", title: messages.message("pluginSettings"), icon: "ClipboardCheck", Component: Settings,
  });
  const removeNavigation = client.addScreen({ id: "open-chat", title: messages.message("assistants"), Component: OpenChat });
  const triageReportPanel = {
    id: "triage-report", title: messages.message("triageViewReport"), icon: "FileText",
    locations: ["explorer"] as const, params: triageReport.input,
    Component: (props: import("@getpaseo/plugin/client").PluginWorkspacePanelProps) =>
      <QueryClientProvider client={cache}><TriageReportPanel {...props} /></QueryClientProvider>,
  };
  const triageAnalysisPanel = {
    id: "triage-analysis", title: messages.message("triageOpenAnalysis"), icon: "MessagesSquare",
    locations: ["explorer"] as const, params: triageReport.input.pick({ agentId: true }),
    Component: TriageAnalysisPanel,
  };
  const removeTriageReport = client.addWorkspacePanel(triageReportPanel);
  const removeTriageAnalysis = client.addWorkspacePanel(triageAnalysisPanel);
  const removeResult = client.addTimelineRenderer({
    kind: SCHEDULE_RESULT_KIND, version: 1, schema: scheduledResult,
    Component: (props) => <QueryClientProvider client={cache}><ScheduledResult {...props} openScreen={client.openScreen} workspaceLayout={client.workspaceLayout} /></QueryClientProvider>,
  });
  const removeMail = client.addTimelineRenderer({
    kind: MAIL_CARD_KIND, version: 1, schema: mailCard,
    Component: (props) => <QueryClientProvider client={cache}><MailCard {...props} /></QueryClientProvider>,
  });
  const removeReview = client.addTimelineRenderer({
    kind: REVIEW_KIND, version: 1, schema: reviewRow, Component: reviews.Timeline,
  });
  const removeDelegationSource = client.addAttachmentSource?.({
    id: BOT_DELEGATION_ATTACHMENT, title: messages.message("delegationSourceTitle"), icon: "Bot",
    pickerTitle: messages.message("delegationAdd"), searchPlaceholder: messages.message("delegationSearch"),
    search: botDelegationSearch,
  });
  const removeDelegation = client.addComposerItem?.({ id: "bot-delegation", Component: DelegationComposerItem });
  const removeDelegationStarted = client.addTimelineRenderer({
    kind: DELEGATION_STARTED_KIND, version: 1, schema: delegationStarted,
    Component: (props) => <DelegationStarted {...props} openRun={(agentId) => {
      client.openScreen({ screenId: "open-chat", params: { agentId, serverId: props.host.id } });
    }} />,
  });
  const removeDelegationTimeline = client.addTimelineTransformer?.(delegationTimeline);
  const removeMailTimeline = client.addTimelineTransformer?.(mailConnectionTimeline);
  return () => { disposed = true; removeSettingsNavigation?.(); removeShortcuts?.(); removeMailTimeline?.(); removeDelegationTimeline?.(); removeDelegationStarted(); removeDelegation?.(); removeDelegationSource?.(); reviews.dispose(); removeReview(); removeMail(); removeSidebar(); removeSettings(); removeNavigation(); removeResult(); removeTriageReport(); removeTriageAnalysis(); disconnect(); };
}

import { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { useTranslation, type PluginTimelineItemProps, type PluginClientContext, type PluginScreenProps, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { AssistantSidebar } from "./client/sidebar";
import { connectAssistantHost } from "./client/data";
import { messages } from "./client/strings";
import { ModalText, UiMetrics } from "./client/ui";
import { installReviews } from "./client/reviews";
import { ApprovalSettings } from "./client/approval-settings";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { z } from "zod";
import { REVIEW_KIND, reviewRow, scheduledResult, SCHEDULE_RESULT_KIND } from "./shared/bots";

function ScheduledResult({ item: { data }, theme, layout }: PluginTimelineItemProps<z.infer<typeof scheduledResult>>) {
  const { t } = useTranslation(messages);
  return <UiMetrics compact={layout.compact || layout.platform !== "web"}><View style={{ gap: 8, paddingVertical: 8 }}>
    <ModalText theme={theme} strong>{data.name || t("scheduleResult")}</ModalText>
    {data.state !== "completed" && <ModalText theme={theme}>{t(data.state === "permission" ? "scheduleResultPermission" : "scheduleResultFailed")}</ModalText>}
    {data.text && <Markdown>{data.text}</Markdown>}
  </View></UiMetrics>;
}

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
  const reviews = installReviews(client);
  function Sidebar(props: PluginSidebarItemProps) {
    const compact = props.layout.compact || props.layout.platform !== "web";
    const reviewScopes = reviews.useScopes() ?? undefined;
    return <QueryClientProvider client={cache}>
      <UiMetrics compact={compact}><AssistantSidebar key={props.host.id} {...props} reviewScopes={reviewScopes} /></UiMetrics>
    </QueryClientProvider>;
  }

  const removeSidebar = client.addSidebarHeaderItem({ id: "assistants", title: messages.message("assistants"), Component: Sidebar });
  const removeSettings = client.addSettingsScreen({
    id: "approvals", title: messages.message("approvals"), icon: "ClipboardCheck", Component: ApprovalSettings,
  });
  const removeNavigation = client.addScreen({ id: "open-chat", title: messages.message("assistants"), Component: OpenChat });
  const removeResult = client.addTimelineRenderer({
    kind: SCHEDULE_RESULT_KIND, version: 1, schema: scheduledResult, Component: ScheduledResult,
  });
  const removeReview = client.addTimelineRenderer({
    kind: REVIEW_KIND, version: 1, schema: reviewRow, Component: reviews.Timeline,
  });
  return () => { reviews.dispose(); removeReview(); removeSidebar(); removeSettings(); removeNavigation(); removeResult(); disconnect(); };
}

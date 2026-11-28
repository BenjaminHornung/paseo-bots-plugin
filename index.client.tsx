import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTranslation, type PluginTimelineItemProps, type PluginClientContext, type PluginScreenProps, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { AssistantSidebar } from "./client/sidebar";
import { messages } from "./client/strings";
import { ModalText, UiMetrics } from "./client/ui";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { z } from "zod";
import { scheduledResult, SCHEDULE_RESULT_KIND } from "./shared/bots";

function ScheduledResult({ item: { data }, theme }: PluginTimelineItemProps<z.infer<typeof scheduledResult>>) {
  const { t } = useTranslation(messages);
  return <View style={{ gap: 4, paddingVertical: 4 }}>
    <ModalText theme={theme} muted>{data.name || t("scheduleResult")}</ModalText>
    {data.state !== "completed" && <ModalText theme={theme}>{t(data.state === "permission" ? "scheduleResultPermission" : "scheduleResultFailed")}</ModalText>}
    {data.text && <Markdown>{data.text}</Markdown>}
  </View>;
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
  const queryClient = new QueryClient();
  function Sidebar(props: PluginSidebarItemProps) {
    const compact = props.layout.compact || props.layout.platform !== "web";
    return <QueryClientProvider client={queryClient}>
      <UiMetrics compact={compact}><AssistantSidebar key={props.host.id} {...props} /></UiMetrics>
    </QueryClientProvider>;
  }

  const removeSidebar = client.addSidebarHeaderItem({ id: "assistants", title: messages.message("assistants"), Component: Sidebar });
  const removeNavigation = client.addScreen({ id: "open-chat", title: messages.message("assistants"), Component: OpenChat });
  const removeResult = client.addTimelineRenderer({
    kind: SCHEDULE_RESULT_KIND, version: 1, schema: scheduledResult, Component: ScheduledResult,
  });
  return () => { removeSidebar(); removeNavigation(); removeResult(); queryClient.clear(); };
}

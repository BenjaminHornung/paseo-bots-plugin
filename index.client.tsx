import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRpc, type PluginClientContext, type PluginScreenProps, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { AssistantSidebar } from "./client/sidebar";
import { messages } from "./client/strings";
import { UiMetrics } from "./client/ui";
import { assistantRpc } from "./shared/bots";

function OpenChat({ navigation, params }: PluginScreenProps) {
  // Paseo 0.17 exposes native Agent navigation to screens, but not to sidebar items.
  const invoke = useRpc(assistantRpc);
  const { agentId, serverId, botId, resultId } = params;
  useEffect(() => {
    if (!navigation || !agentId || !serverId) return;
    navigation.openAgent({ agentId, serverId });
    if (botId && resultId) {
      void invoke({ op: "viewed", id: botId, agentId, resultId }).catch(() => {});
    }
  }, [navigation, agentId, serverId, botId, resultId, invoke]);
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
  return () => { removeSidebar(); removeNavigation(); queryClient.clear(); };
}

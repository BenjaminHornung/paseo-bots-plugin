import { useLayoutEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { AssistantSidebar } from "./client/sidebar";
import { messages } from "./client/strings";

function OpenChat({ navigation, params }: PluginScreenProps) {
  // Paseo 0.17 exposes native Agent navigation to screens, but not to sidebar items.
  useLayoutEffect(() => {
    if (params.agentId && params.serverId) {
      navigation?.openAgent({ agentId: params.agentId, serverId: params.serverId });
    }
  }, [navigation, params.agentId, params.serverId]);
  return null;
}

export default function contribute(client: PluginClientContext) {
  const queryClient = new QueryClient();
  function Sidebar(props: PluginSidebarItemProps) {
    return <QueryClientProvider client={queryClient}><AssistantSidebar key={props.host.id} {...props} /></QueryClientProvider>;
  }

  const removeSidebar = client.addSidebarHeaderItem({ id: "assistants", title: messages.message("assistants"), Component: Sidebar });
  const removeNavigation = client.addScreen({ id: "open-chat", title: messages.message("assistants"), Component: OpenChat });
  return () => { removeSidebar(); removeNavigation(); queryClient.clear(); };
}
